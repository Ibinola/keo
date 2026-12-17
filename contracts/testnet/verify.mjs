// Read-only verification of the recorded Keo Testnet deployment (Prompt 10).
// No wallet, no keys, no signing, no Friendbot, nothing submitted: only RPC simulations of view
// functions, RPC ledger-entry and transaction reads, and public Horizon reads.
// Usage (repository root): npm run verify:deployment [-- --json] [-- --deployment <id>]
// Sources: KEO_RPC_URL (default SDF testnet RPC) and KEO_HORIZON_URL (default SDF testnet Horizon).
// Exit code: 0 all checks verified or allowed changes; 1 any failure; 2 some evidence unavailable.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import {
  rpc,
  xdr,
  Account,
  Address,
  Asset,
  Operation,
  TransactionBuilder,
  BASE_FEE,
  StrKey,
  scValToNative,
  nativeToScVal,
} from '@stellar/stellar-sdk';
import * as V from './verify-lib.mjs';

const RPC_URL = process.env.KEO_RPC_URL ?? 'https://soroban-testnet.stellar.org';
const HORIZON_URL = (process.env.KEO_HORIZON_URL ?? 'https://horizon-testnet.stellar.org').replace(
  /\/$/,
  '',
);
// Simulation source only: the all-zero key, never a real account and never signs.
const NULL_ACCOUNT = StrKey.encodeEd25519PublicKey(Buffer.alloc(32));
const args = process.argv.slice(2);
const asJson = args.includes('--json');
const wantId = args.includes('--deployment') ? args[args.indexOf('--deployment') + 1] : null;

const here = (p) => new URL(p, import.meta.url);
const read = (p) => readFileSync(here(p));
const sha256 = (b) => createHash('sha256').update(b).digest('hex');
const results = [];
const add = (r) => results.push(r);
const errText = (e) =>
  String(e?.message ?? e)
    .split('\n')[0]
    .slice(0, 160);

// ---- Manifest and evidence (offline)
const manifest = JSON.parse(read('./deployments.json'));
const entry = wantId
  ? manifest.deployments.find((d) => d.id === wantId)
  : manifest.deployments.findLast((d) => d.status === 'active');
if (!entry) throw new Error(`no deployment ${wantId ?? 'with status active'} in deployments.json`);
for (const [name, { file, sha256: want }] of Object.entries(entry.evidence)) {
  const got = sha256(read(`./${file}`));
  add(
    V.result(
      'evidence',
      `${file} unchanged since recorded`,
      got === want ? V.VERIFIED : V.FAILED,
      got === want ? `sha256 ${got.slice(0, 16)}…` : `sha256 ${got} != manifest ${want} (${name})`,
    ),
  );
}
const { files, superseded } = V.loadEvidence(entry, (f) => JSON.parse(read(`./${f}`)));
for (const name of superseded)
  add(
    V.result(
      'evidence',
      `${entry.evidence[name].file} superseded`,
      V.INFO,
      entry.evidence[name].note ?? 'kept unchanged; not used as expectations',
    ),
  );
const X = V.expectations(entry, files);

const releaseNow = Object.fromEntries(
  read('../release.sha256')
    .toString()
    .trim()
    .split('\n')
    .map((l) => l.split(/\s+/))
    .map(([h, f]) => [f.replace(/^keo_|\.wasm$/g, ''), h]),
);
const sameRelease = releaseNow.factory === X.release.factory && releaseNow.pot === X.release.pot;
add(
  V.result(
    'provenance',
    'current contracts/release.sha256 vs deployed release',
    V.INFO,
    sameRelease
      ? 'identical hashes: the published checksum manifest matches the deployed release. This compares checksums only, not an independent rebuild (npm run test:contracts rebuilds and compares)'
      : 'different: the published checksum manifest is not what this deployment runs',
  ),
);

// ---- Network helpers
async function getJson(url, init) {
  let last;
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) });
      if (r.status === 404) return { notFound: true };
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e) {
      last = e;
    }
  }
  throw last;
}
async function rpcCall(method, params) {
  const body = await getJson(RPC_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  if (body.error) throw new Error(`${method}: ${JSON.stringify(body.error)}`);
  return body.result;
}
const server = new rpc.Server(RPC_URL);
const PASS = X.network;

async function view(contractId, fn, fnArgs = []) {
  const tx = new TransactionBuilder(new Account(NULL_ACCOUNT, '0'), {
    fee: BASE_FEE,
    networkPassphrase: PASS,
  })
    .addOperation(
      Operation.invokeContractFunction({ contract: contractId, function: fn, args: fnArgs }),
    )
    .setTimeout(60)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  if (rpc.Api.isSimulationRestore(sim)) throw new Error('archived: restore needed');
  return scValToNative(sim.result.retval);
}
// Runs a check; a network or archival error makes it unavailable, never verified.
async function attempt(group, name, fn) {
  try {
    add(await fn());
  } catch (e) {
    add(V.result(group, name, V.UNAVAILABLE, errText(e)));
  }
}
const check = (group, name, ok, detail) =>
  V.result(group, name, ok ? V.VERIFIED : V.FAILED, detail);

const instanceKey = (id) =>
  xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(id).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
const codeKey = (hex) =>
  xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(hex, 'hex') }));
const registryKey = (factory, pot) =>
  xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(factory).toScAddress(),
      key: xdr.ScVal.scvVec([nativeToScVal('Pot', { type: 'symbol' }), new Address(pot).toScVal()]),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
async function entries(keys) {
  const r = await server.getLedgerEntries(...keys.map(([, k]) => k));
  const byKey = new Map(r.entries.map((e) => [e.key.toXDR('base64'), e]));
  return {
    latest: r.latestLedger,
    get: (name) => byKey.get(keys.find(([n]) => n === name)[1].toXDR('base64')),
  };
}
// SDK 17 ledger entries serialise to the JSON XDR form: executable is { wasm: hex } or a name.
const executableOf = (e) => {
  const ex = JSON.parse(JSON.stringify(e.val)).contract_data.val.contract_instance.executable;
  return ex?.wasm ? { kind: 'wasm', hash: ex.wasm } : { kind: String(ex) };
};

// ---- 1. Network identity
await attempt('network', 'RPC network passphrase', async () => {
  const n = await rpcCall('getNetwork', {});
  return check('network', 'RPC network passphrase', n.passphrase === PASS, n.passphrase);
});
let horizonElder = null;
await attempt('network', 'Horizon network passphrase', async () => {
  const root = await getJson(`${HORIZON_URL}/`);
  horizonElder = root.history_elder_ledger;
  return check(
    'network',
    'Horizon network passphrase',
    root.network_passphrase === PASS,
    `${root.network_passphrase}; history from ledger ${root.history_elder_ledger}`,
  );
});

// ---- 2. Executables, configuration, token, registry, storage lifetime
const wallets = files.app?.wallets ?? [];
const potsKeys = X.pots.flatMap((p) => [
  [`instance ${p.label}`, instanceKey(p.address)],
  [`registry ${p.label}`, registryKey(X.factory, p.address)],
]);
let led;
await attempt('contracts', 'ledger entries', async () => {
  led = await entries([
    ['factory instance', instanceKey(X.factory)],
    ['factory code', codeKey(X.release.factory)],
    ['pot code', codeKey(X.release.pot)],
    ['token instance', instanceKey(X.token.contract)],
    ...potsKeys,
    ...wallets.map((w) => [w.address, instanceKey(w.address)]),
  ]);
  const f = led.get('factory instance');
  if (!f)
    return V.result(
      'contracts',
      'factory executable hash',
      V.UNAVAILABLE,
      'instance not in live state (archived or absent)',
    );
  const ex = executableOf(f);
  return check(
    'contracts',
    'factory executable hash',
    ex.hash === X.release.factory,
    `${X.factory.slice(0, 8)}… runs ${ex.hash ?? ex.kind}`,
  );
});
if (led) {
  for (const w of wallets) {
    await attempt('contracts', w.role + ' wallet', async () => {
      const e = led.get(w.address);
      if (!e) return V.result('contracts', w.role + ' wallet', V.UNAVAILABLE, 'archived or absent');
      const rule = await view(w.address, 'get_context_rule', [xdr.ScVal.scvU32(0)]);
      const [kind, verifier, key] = rule.signers[0] ?? [];
      const matches =
        executableOf(e).hash === files.app.accountWasmHash &&
        rule.signers.length === 1 &&
        kind === w.signer.kind &&
        verifier === w.signer.verifier &&
        key?.length > 65 &&
        sha256(Buffer.from(key).subarray(65).toString('base64url')).slice(0, 16) ===
          w.signer.credentialSha;
      return check('contracts', w.role + ' wallet code and default passkey', matches, w.address);
    });
  }
  for (const p of X.pots) {
    const e = led.get(`instance ${p.label}`);
    add(
      e
        ? check(
            'contracts',
            `pot ${p.label} executable = pinned pot hash`,
            executableOf(e).hash === X.release.pot,
            `${p.address.slice(0, 8)}… runs ${executableOf(e).hash ?? executableOf(e).kind}`,
          )
        : V.result('contracts', `pot ${p.label} executable`, V.UNAVAILABLE, 'archived or absent'),
    );
  }
  const t = led.get('token instance');
  add(
    t
      ? check(
          'token',
          'approved token is a Stellar Asset Contract',
          executableOf(t).kind === 'stellar_asset',
          executableOf(t).kind,
        )
      : V.result('token', 'approved token executable', V.UNAVAILABLE, 'archived or absent'),
  );
  for (const name of [
    'factory instance',
    'factory code',
    'pot code',
    ...potsKeys.map(([n]) => n),
  ]) {
    const e = led.get(name);
    const life = V.ttl(e?.liveUntilLedgerSeq, led.latest);
    add(
      V.result(
        'storage',
        `${name} lifetime`,
        V.INFO,
        life.level === 'missing'
          ? 'not in live state (archived or absent)'
          : `live until ledger ${e.liveUntilLedgerSeq}, about ${life.days} days${life.level === 'ok' ? '' : ` (${life.level.toUpperCase()}: extend or restore)`}`,
      ),
    );
  }
}
await attempt('contracts', 'factory pinned pot wasm hash', async () => {
  const h = Buffer.from(await view(X.factory, 'pot_wasm_hash')).toString('hex');
  return check('contracts', 'factory pinned pot wasm hash', h === X.release.pot, h);
});
await attempt('contracts', 'factory allowlist', async () => {
  const t = await view(X.factory, 'allowed_tokens');
  return check(
    'contracts',
    'factory allowlist = Circle testnet USDC only',
    JSON.stringify(t) === JSON.stringify([X.token.contract]),
    t.join(', '),
  );
});
add(
  check(
    'token',
    'token contract derived from USDC:issuer',
    new Asset('USDC', X.token.issuer).contractId(PASS) === X.token.contract,
    `USDC:${X.token.issuer.slice(0, 8)}… -> ${X.token.contract.slice(0, 8)}…`,
  ),
);
await attempt('token', 'token decimals and symbol', async () => {
  const [d, s] = [await view(X.token.contract, 'decimals'), await view(X.token.contract, 'symbol')];
  return check(
    'token',
    'token decimals and symbol',
    d === X.token.decimals && s === X.token.symbol,
    `${d}, ${s}`,
  );
});
await attempt('registry', 'non-pot is not registered', async () =>
  check(
    'registry',
    'the token contract is not a registered pot',
    (await view(X.factory, 'is_pot', [new Address(X.token.contract).toScVal()])) === false,
    'is_pot(token) = false',
  ),
);
for (const p of X.pots) {
  const a = new Address(p.address).toScVal();
  await attempt('registry', `pot ${p.label} registered`, async () =>
    check(
      'registry',
      `pot ${p.label} registered`,
      (await view(X.factory, 'is_pot', [a])) === true,
      p.address,
    ),
  );
  await attempt('registry', `pot ${p.label} registry record`, async () => {
    const diff = V.diffFields(p.record, await view(X.factory, 'pot', [a]));
    return check(
      'registry',
      `pot ${p.label} registry record = accepted offer`,
      !diff.length,
      diff.length
        ? `differs: ${diff}`
        : 'organizer, recipient, token, deadline, terms hash, salt, ledger',
    );
  });
  add(
    check(
      'registry',
      `pot ${p.label} settlement token = approved asset`,
      p.token === X.token.contract,
      `${p.token.slice(0, 8)}…; recipient ${p.recipient.slice(0, 8)}…, organizer ${p.organizer.slice(0, 8)}…`,
    ),
  );
  await attempt('registry', `pot ${p.label} configuration`, async () => {
    const { created_ledger: _c, salt: _s, ...rest } = p.record;
    const want = { ...rest, factory: X.factory, decimals: X.token.decimals };
    const diff = V.diffFields(want, await view(p.address, 'config'));
    return check(
      'registry',
      `pot ${p.label} config = record + factory`,
      !diff.length,
      diff.length ? `differs: ${diff}` : 'recipient, token, deadline, terms hash fixed',
    );
  });
  // ---- Live values: may legitimately change after the run
  await attempt('live', `pot ${p.label} state and balance`, async () => {
    const st = await view(p.address, 'state');
    const bal = await view(p.address, 'balance');
    return V.checkLiveState(p.label, p.end, { ...st, balance: bal });
  });
}

// ---- 3. Recorded transactions (RPC and Horizon)
const allTxs = X.runs.flatMap((r) => r.txs);
const ops = new Map();
const envelopes = new Map();
// Smart-account authorization entries of an envelope, in the shape the evidence records.
function decodeAuth(envelopeB64) {
  const env = xdr.TransactionEnvelope.fromXDR(envelopeB64, 'base64');
  return env.v1.tx.operations[0].body.invokeHostFunctionOp.auth.map((a) => {
    const c = a.credentials.address ?? a.credentials.addressV2;
    const field = (k) => (c?.signature.map ?? []).find((m) => m.key.sym?.toString() === k)?.val;
    return {
      address: c ? Address.fromScAddress(c.address).toString() : null,
      fn: a.rootInvocation.function.contractFn?.functionName?.toString() ?? null,
      signers: (field('signers')?.map ?? []).map((m) => {
        const key = m.key.vec?.[2]?.bytes?.value;
        return {
          kind: m.key.vec?.[0]?.sym?.toString() ?? m.key.type,
          verifier: m.key.vec?.[1] ? Address.fromScVal(m.key.vec[1]).toString() : null,
          credentialSha: key
            ? sha256(Buffer.from(Buffer.from(key).subarray(65)).toString('base64url')).slice(0, 16)
            : null,
        };
      }),
    };
  });
}
async function txSources(t) {
  let r = null;
  let h = null;
  try {
    const x = await rpcCall('getTransaction', { hash: t.hash, xdrFormat: 'json' });
    r =
      x.status === 'NOT_FOUND'
        ? { status: x.status, oldestLedger: x.oldestLedger }
        : { status: x.status, ledger: x.ledger, feeCharged: x.resultJson?.fee_charged };
  } catch (e) {
    r = { error: errText(e) };
  }
  try {
    const x = await getJson(`${HORIZON_URL}/transactions/${t.hash}`);
    h = x.notFound
      ? { found: false, elderLedger: horizonElder }
      : { found: true, successful: x.successful, ledger: x.ledger, feeCharged: x.fee_charged };
    if (!x.notFound) {
      envelopes.set(t.hash, { envelope: x.envelope_xdr, feeAccount: x.fee_account });
      const o = await getJson(`${HORIZON_URL}/transactions/${t.hash}/operations?limit=200`);
      ops.set(t.hash, o._embedded.records);
    }
  } catch (e) {
    h = { error: errText(e) };
  }
  return V.checkTransaction(t, r, h);
}
for (let i = 0; i < allTxs.length; i += 4)
  results.push(...(await Promise.all(allTxs.slice(i, i + 4).map(txSources))));
for (const t of allTxs.filter((x) => Array.isArray(x.auth))) {
  const e = envelopes.get(t.hash);
  add(V.checkAuthorization(t, e && { feeAccount: e.feeAccount, auth: decodeAuth(e.envelope) }));
}

// ---- 4. Payment reconciliation from the recorded acceptance transactions (Horizon)
const accTxs = X.runs.filter((r) => r.source !== 'deployment').flatMap((r) => r.txs);
const missing = accTxs.filter((t) => !ops.has(t.hash));
const transfers = accTxs.flatMap((t) =>
  (ops.get(t.hash) ?? []).flatMap((o) => V.horizonTransfers(o.id, o.asset_balance_changes)),
);
for (const p of X.pots) {
  const name = `pot ${p.label} payments in = payouts to the recipient`;
  if (missing.length) {
    add(
      V.result(
        'reconciliation',
        name,
        V.UNAVAILABLE,
        `${missing.length} recorded transactions unreadable on Horizon`,
      ),
    );
    continue;
  }
  const known = new Set(Object.keys(p.end.summary.settlement.members));
  const rc = V.reconcilePot(transfers, {
    pot: p.address,
    recipient: p.recipient,
    token: p.token,
    asset: `${X.token.symbol}:${X.token.issuer}`,
    known,
  });
  const sameMembers =
    JSON.stringify(V.plain(rc.summary.settlement)) ===
    JSON.stringify(V.plain(p.end.summary.settlement));
  add(
    check(
      'reconciliation',
      name,
      sameMembers &&
        rc.paidOut === p.end.released &&
        rc.payouts === p.end.payouts &&
        rc.toOthers === 0 &&
        rc.summary.settlement.total === rc.paidOut,
      `in ${rc.summary.settlement.total} over ${rc.summary.settlement.payments} payments (${Object.entries(
        rc.summary.settlement.members,
      )
        .map(([m, v]) => `#${m}: ${v.payments}, ${v.total}`)
        .join('; ')}); out ${rc.paidOut} in ${rc.payouts} payouts, ${rc.toOthers} to anyone else`,
    ),
  );
}

// ---- 5. Fees per run (recorded values, each transaction's fee is checked above)
const fees = V.feeTotals(X.runs);
for (const r of fees.runs)
  add(
    V.result(
      'fees',
      `${r.id} (${r.status})`,
      V.INFO,
      `${r.count} transactions, ${V.formatUnits(r.stroops)} XLM`,
    ),
  );
add(
  V.result(
    'fees',
    'all recorded runs combined',
    V.INFO,
    `${fees.combined.count} transactions, ${V.formatUnits(fees.combined.stroops)} XLM`,
  ),
);
for (const [name, f] of Object.entries(files)) {
  const complete = fees.runs.filter(
    (r) => r.status === 'complete' && X.runs.find((x) => x.id === r.id).source === name,
  );
  if (complete.length !== 1 || f.feesTotalStroops == null) continue;
  add(
    check(
      'fees',
      `${entry.evidence[name].file.split('/').pop()} feesTotalStroops covers its complete run only`,
      BigInt(f.feesTotalStroops) === complete[0].stroops,
      `${V.formatUnits(BigInt(f.feesTotalStroops))} XLM`,
    ),
  );
}

// ---- Report
const commit = (() => {
  try {
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    const dirty =
      execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim() !== '';
    return `${head}${dirty ? ' (uncommitted changes)' : ''}`;
  } catch {
    return 'unknown';
  }
})();
const latest = await rpcCall('getLatestLedger', {}).catch(() => null);
const { counts, exitCode } = V.summarize(results);
const meta = {
  deployment: entry.id,
  sourceCommit: entry.sourceCommit,
  verifierCommit: commit,
  checkedAt: new Date().toISOString(),
  latestLedger: latest?.sequence ?? null,
  rpc: RPC_URL,
  horizon: HORIZON_URL,
};
if (asJson) console.log(JSON.stringify({ meta, counts, results }, null, 2));
else {
  console.log(`Keo deployment ${entry.id}, factory ${X.factory}`);
  console.log(
    `Source ${entry.sourceCommit.slice(0, 7)}; verifier ${commit}; ledger ${meta.latestLedger}; ${meta.checkedAt}`,
  );
  for (const r of results)
    console.log(
      `${r.status.toUpperCase().padEnd(11)} ${r.group.padEnd(14)} ${r.name}${r.detail ? ` — ${r.detail}` : ''}`,
    );
  console.log(
    `\n${counts.verified} verified, ${counts.changed} changed (allowed), ${counts.failed} failed, ${counts.unavailable} unavailable, ${counts.info} info`,
  );
  if (exitCode === 2) console.log('Some evidence is unavailable: those checks are not passes.');
}
process.exitCode = exitCode;
