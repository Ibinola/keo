// Read-only Testnet probe of the Prompt 16 indexer (no keys, no signing, no funds). Opens an
// ephemeral in-memory database, indexes the approved factory from its deployment ledger and the
// two Prompt 15 pots from their creation ledgers, then compares indexed USDC with live balances.
// Run: TSX_TSCONFIG_PATH=apps/web/test/tsconfig.json node --import tsx apps/web/test/live-probe.ts
import { Keypair } from '@stellar/stellar-sdk';
import { getStream, migrate, openPglite } from '@keo/db';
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

const POTS = [
  'CB5MGZGTBJYYXZJ3J5ZEHGFJPNXMK4WLRO342LO6EH2FB7ZWVSWSI6G5',
  'CB6MALST664OOX6KGCDBJW5XQCNBS562ZU7FU2PX3LS5J7H4ZEVXUT5S',
];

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
    const ev = await db.query<{ n: string; total: string | null }>(
      `select count(*)::text n, sum(amount)::text total from chain_events where pot_address = $1`,
      [pot],
    );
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
        indexedEvents: ev[0]!.n,
        indexedAmount: ev[0]!.total ?? '0',
        liveBalance: balance.toString(),
        ms: Date.now() - t1,
      }),
    );
  }
  await db.close?.();
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
