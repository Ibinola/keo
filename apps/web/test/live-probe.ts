// Read-only Testnet probe of the Prompt 16 indexer (no keys, no signing, no funds). Opens an
// ephemeral in-memory database, indexes the approved factory from its deployment ledger and the
// Prompt 15 and Prompt 16 pots from their creation ledgers. For each pot it reports money received,
// money released and what remains, using the production accounting (payouts are never added to
// payments in), and compares the remainder with the live balance.
// Run: TSX_TSCONFIG_PATH=apps/web/test/tsconfig.json node --import tsx apps/web/test/live-probe.ts
import { Keypair } from '@stellar/stellar-sdk';
import { computeAccounting } from '@keo/shared';
import { getStream, loadPotFlows, migrate, openPglite } from '@keo/db';
import { CHAIN } from '../src/server/chain/policy';
import { DEFAULT_RPC } from '../src/server/chain/config';
import { createRpc } from '../src/server/chain/rpc';
import type { ChainDeps } from '../src/server/chain/sponsor';
import {
  FACTORY_STREAM,
  ensureFactoryStream,
  ensurePotStream,
  factoryFilters,
  potFilters,
  potStream,
  syncStream,
} from '../src/server/chain/indexer';
import { tokenBalance } from '../src/server/chain/grants';

// Prompt 15 (no payments) and Prompt 16 (P16-fixed: 1.00 held; P16-minimum: 2.50 in, 2.50 out).
const POTS = [
  'CB5MGZGTBJYYXZJ3J5ZEHGFJPNXMK4WLRO342LO6EH2FB7ZWVSWSI6G5',
  'CB6MALST664OOX6KGCDBJW5XQCNBS562ZU7FU2PX3LS5J7H4ZEVXUT5S',
  'CA5TTNYIQRQNIKYK4LEEJC3DEN3JFNY6J3KNEAAE5VIRHDE7N7QXUA3F',
  'CBKMQIDTNP5XB2QAHEDDNV5OKUADT6Z2V3BSXSDHVCQN7TJ7FUH7DN6P',
];

/** Received, released and remaining for one pot, from its indexed events (production rules). */
export function potTotals(
  flows: Awaited<ReturnType<typeof loadPotFlows>>,
  pot: string,
  constants: typeof CHAIN,
) {
  const [code, issuer] = constants.tokenAsset.split(':');
  const acc = computeAccounting({
    // Terms only label the figures here: no member list is known, so every member-addressed
    // payment is reported by member number under "unattributed" instead of being guessed.
    terms: {
      type: 'flexible',
      asset: {
        key: `testnet:${code}:${issuer}:${constants.token}`,
        network: 'testnet',
        code: code!,
        issuer: issuer!,
        contractId: constants.token,
        decimals: 7,
      },
      amountBase: null,
      goalBase: null,
      expectedMembers: 0,
    },
    pot,
    members: [],
    transfers: flows.transfers,
    releases: flows.releases,
  });
  return {
    payments: acc.transactionCount,
    payouts: flows.releases.length,
    receivedBase: acc.collectedBase.toString(),
    releasedBase: acc.releasedBase.toString(),
    remainingBase: acc.heldBase.toString(),
    inconsistent: acc.inconsistent,
    byMember: Object.fromEntries(
      acc.unknownMembers.map((m) => [m.memberNumber, m.totalBase.toString()]),
    ),
    unassignedBase: acc.unassigned.totalBase.toString(),
  };
}

async function drain(
  deps: ChainDeps,
  stream: string,
  filters: ReturnType<typeof potFilters>,
  pot?: string,
) {
  const k = deps.config.constants;
  let pages = 0;
  for (let i = 0; i < 200; i++) {
    const p = await syncStream(deps, stream, filters, {
      pot,
      factory: k.factory,
      token: k.token,
      asset: k.tokenAsset,
    });
    pages += p.pages;
    if (p.outcome !== 'more') return { ...p, pages };
  }
  throw new Error('too many passes');
}

async function main() {
  const db = await openPglite();
  await migrate(db);
  const rpc = createRpc(DEFAULT_RPC, CHAIN.network);
  const deps: ChainDeps = {
    db,
    rpc,
    // A throwaway key: the probe never builds, signs or sends a transaction.
    config: {
      constants: CHAIN,
      rpcUrl: DEFAULT_RPC,
      sponsor: Keypair.random(),
      treasury: null,
      envelopeKey: Buffer.alloc(32),
      sponsorship: true,
      grants: true,
    },
    now: () => Math.floor(Date.now() / 1000),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  };
  const net = await rpc.network();
  console.log(
    JSON.stringify({
      network: net.passphrase,
      latestLedger: net.latestLedger,
      oldestLedger: net.oldestLedger,
    }),
  );
  const t0 = Date.now();
  await ensureFactoryStream(deps, CHAIN.factoryLedger);
  const f = await drain(deps, FACTORY_STREAM, factoryFilters(CHAIN.factory));
  const fs = (await getStream(db, 'testnet', FACTORY_STREAM))!;
  const created = await db.query<{ pot_address: string; ledger: string; tx_hash: string }>(
    'select pot_address, ledger::text, tx_hash from factory_pots order by ledger',
  );
  console.log(
    JSON.stringify({
      factory: {
        outcome: f.outcome,
        pages: f.pages,
        startLedger: fs.startLedger,
        coveredLedger: fs.coveredLedger,
        gapBeforeLedger: fs.gapBeforeLedger,
        cursorDiffersFromEventId: fs.rpcCursor !== null && fs.rpcCursor !== fs.lastEventId,
      },
      potsCreated: created.length,
      ms: Date.now() - t0,
    }),
  );
  for (const pot of POTS) {
    const row = created.find((c) => c.pot_address === pot);
    if (!row) {
      console.log(JSON.stringify({ pot, found: false }));
      continue;
    }
    const t1 = Date.now();
    await ensurePotStream(deps, pot, Number(row.ledger));
    const p = await drain(deps, potStream(pot), potFilters(pot), pot);
    const s = (await getStream(db, 'testnet', potStream(pot)))!;
    const totals = potTotals(await loadPotFlows(db, 'testnet', pot), pot, CHAIN);
    const balance = await tokenBalance(deps, pot);
    console.log(
      JSON.stringify({
        pot,
        createdLedger: Number(row.ledger),
        createdTx: row.tx_hash,
        outcome: p.outcome,
        pages: p.pages,
        coveredLedger: s.coveredLedger,
        gap: s.gapBeforeLedger,
        ...totals,
        liveBalance: balance.toString(),
        // Compared only once the index covers the head; later activity can still differ.
        remainingEqualsLive: totals.remainingBase === balance.toString(),
        ms: Date.now() - t1,
      }),
    );
  }
  await db.close?.();
}

// Run only as a script; tests import potTotals.
if (process.argv[1]?.endsWith('live-probe.ts'))
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
