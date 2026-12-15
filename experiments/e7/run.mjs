// E7 testnet run: deploy the recipient-only pot with real ed25519 co-signatures, then exercise D04.
// KEOTEST pots (A, B) use a fresh self-issued asset; pot C uses Circle testnet USDC with a 0.05 deposit
// from the treasury that the recipient returns. Rejections are simulations only: nothing is submitted
// to obtain a failure. Usage: node run.mjs   (needs `npm run build` and, for pot C, identity keo-e1)
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import {
  rpc,
  Keypair,
  Networks,
  TransactionBuilder,
  Operation,
  Asset,
  Address,
  Contract,
  BASE_FEE,
  nativeToScVal,
  scValToNative,
  authorizeEntry,
  encodeMuxedContractAddress,
} from '@stellar/stellar-sdk';

const server = new rpc.Server('https://soroban-testnet.stellar.org');
const PASS = Networks.TESTNET;
const WASM = readFileSync(
  new URL('./pot/target/wasm32v1-none/release/e7_pot.wasm', import.meta.url),
);
const CLI = new URL('../../.tools/bin/stellar', import.meta.url).pathname;
const USDC = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA';
const USDC_ASSET = new Asset('USDC', 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = [];
const hex = (_, x) =>
  typeof x === 'bigint' ? String(x) : x instanceof Uint8Array ? Buffer.from(x).toString('hex') : x;
const note = (k, v) => {
  log.push({ k, v });
  console.log(k, typeof v === 'string' ? v : JSON.stringify(v, hex));
};
const addr = (a) => Address.fromString(a).toScVal();
const i128 = (n) => nativeToScVal(BigInt(n), { type: 'i128' });

async function friendbot(kp) {
  for (let i = 0; i < 5; i++) {
    if ((await fetch(`https://friendbot.stellar.org/?addr=${kp.publicKey()}`)).ok) return;
    await sleep(2000);
  }
  throw new Error('Friendbot failed');
}

async function build(kp, op) {
  const acct = await server.getAccount(kp.publicKey());
  return new TransactionBuilder(acct, { fee: BASE_FEE, networkPassphrase: PASS })
    .addOperation(op)
    .setTimeout(120)
    .build();
}
async function submit(t, kp) {
  t.sign(kp);
  const sent = await server.sendTransaction(t);
  if (sent.status === 'ERROR') throw new Error(`send error ${sent.errorResult?.toXDR('base64')}`);
  for (let i = 0; i < 40; i++) {
    const r = await server.getTransaction(sent.hash);
    if (r.status === 'SUCCESS')
      return {
        hash: sent.hash,
        ledger: r.ledger,
        value: r.returnValue && scValToNative(r.returnValue),
      };
    if (r.status === 'FAILED') throw new Error(`tx failed on chain ${sent.hash}`);
    await sleep(1500);
  }
  throw new Error('timeout');
}
const classic = async (kp, op) => submit(await build(kp, op), kp);
const soroban = async (kp, op) => submit(await server.prepareTransaction(await build(kp, op)), kp);
// Simulation only. Returns { ok, value } or { ok: false, error }.
async function simulate(kp, op) {
  const sim = await server.simulateTransaction(await build(kp, op));
  if (rpc.Api.isSimulationError(sim))
    return { ok: false, error: sim.error.split('\n')[0].slice(0, 160) };
  return { ok: true, value: scValToNative(sim.result.retval) };
}
const view = async (kp, id, fn, ...a) =>
  (await simulate(kp, new Contract(id).call(fn, ...a))).value;
const tokBal = (kp, token, who) => view(kp, token, 'balance', addr(who));

// Co-signed deployment: organizer is the source; the recipient signs its auth entry with its own key.
function deployOp(org, ctorArgs, salt, auth = []) {
  return Operation.createCustomContract({
    address: new Address(org.publicKey()),
    wasmHash: createHash('sha256').update(WASM).digest(),
    salt,
    constructorArgs: ctorArgs,
    auth,
  });
}
async function deployPot(label, org, rec, token, deadline, stranger) {
  const terms = createHash('sha256').update(`keo-e7 ${label} terms v1`).digest(); // off-chain terms digest
  const args = (d) => [
    addr(org.publicKey()),
    addr(rec.publicKey()),
    addr(token),
    nativeToScVal(BigInt(d), { type: 'u64' }),
    nativeToScVal(terms),
  ];
  const salt = randomBytes(32);
  // Plain recording mode refuses: the constructor's require_auth is not the transaction's root invocation.
  const rec0 = await server.simulateTransaction(
    await build(org, deployOp(org, args(deadline), salt)),
    undefined,
    'record_allow_nonroot',
  );
  if (rpc.Api.isSimulationError(rec0)) throw new Error(rec0.error);
  const entries = rec0.result.auth; // recorded: organizer (source account) + recipient (address)
  const until = (await server.getLatestLedger()).sequence + 200;
  const isRec = (e) =>
    e.credentials.type !== 'sorobanCredentialsSourceAccount' &&
    Address.fromScAddress(e.credentials.value.address).toString() === rec.publicKey();
  const others = entries.filter((e) => !isRec(e));
  const recEntry = entries.find(isRec);
  const signed = await authorizeEntry(recEntry, rec, until, PASS);
  note(`${label} recipient auth root`, recEntry.rootInvocation.function.type);
  // Rejections (simulation, enforcing mode, nothing submitted)
  const tryAuth = async (auth, d = deadline) => {
    const s = await server.simulateTransaction(
      await build(org, deployOp(org, args(d), salt, auth)),
      undefined,
      'enforce',
    );
    return rpc.Api.isSimulationError(s)
      ? { ok: false, error: s.error.split('\n')[0].slice(0, 140) }
      : { ok: true };
  };
  if (stranger) {
    note(`${label} create without recipient signature (simulation)`, await tryAuth(others));
    note(
      `${label} create with stranger's signature in recipient's entry (simulation)`,
      await tryAuth([...others, await authorizeEntry(recEntry, stranger, until, PASS)]),
    );
    note(
      `${label} create with recipient's signature but other deadline (simulation)`,
      await tryAuth([...others, signed], deadline + 1),
    );
  }
  const op = deployOp(org, args(deadline), salt, [...others, signed]);
  const sim = await server.simulateTransaction(await build(org, op), undefined, 'enforce');
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  const t = rpc.assembleTransaction(await build(org, op), sim).build();
  const r = await submit(t, org);
  const pot = r.value; // scValToNative decodes the returned contract address
  note(`${label} deployed`, {
    pot,
    hash: r.hash,
    ledger: r.ledger,
    organizer: org.publicKey(),
    recipient: rec.publicKey(),
    token,
    deadline,
  });
  return pot;
}

const release = (kp, pot) => new Contract(pot).call('release', addr(kp.publicKey()));
const nowSec = () => Math.floor(Date.now() / 1000);

// ---- accounts and KEOTEST asset
const [issuer, org, rec, stranger, m1, m2] = Array.from({ length: 6 }, () => Keypair.random());
await Promise.all([issuer, org, rec, stranger, m1, m2].map(friendbot));
const KEO = new Asset('KEOTEST', issuer.publicKey());
const keo = KEO.contractId(PASS);
for (const kp of [rec, m1, m2]) await classic(kp, Operation.changeTrust({ asset: KEO }));
await classic(rec, Operation.changeTrust({ asset: USDC_ASSET }));
for (const kp of [m1, m2])
  await classic(
    issuer,
    Operation.payment({ destination: kp.publicKey(), asset: KEO, amount: '100' }),
  );
note(
  'KEOTEST SAC',
  (await soroban(issuer, Operation.createStellarAssetContract({ asset: KEO }))).hash,
);
note('KEOTEST identity', {
  asset: `KEOTEST:${issuer.publicKey()}`,
  contract: keo,
  decimals: await view(m1, keo, 'decimals'),
  symbol: await view(m1, keo, 'symbol'),
});
note('accounts', {
  organizer: org.publicKey(),
  recipient: rec.publicKey(),
  stranger: stranger.publicKey(),
  m1: m1.publicKey(),
  m2: m2.publicKey(),
});

const pay = async (kp, token, to, units) =>
  (
    await soroban(
      kp,
      new Contract(token).call('transfer', addr(kp.publicKey()), addr(to), i128(units)),
    )
  ).hash;

note('pot wasm', {
  sha256: createHash('sha256').update(WASM).digest('hex'),
  upload: (await soroban(org, Operation.uploadContractWasm({ wasm: WASM }))).hash,
});

// ---- Pot A: co-signing checks, early organizer release, late payment, public release
const A = await deployPot('pot A', org, rec, keo, nowSec() + 900, stranger);
const aStart = (await server.getLatestLedger()).sequence;
note('pot A config', await view(org, A, 'config'));
note('pot A pays', [
  await pay(m1, keo, encodeMuxedContractAddress(A, '1'), 50_000_000n),
  await pay(m1, keo, encodeMuxedContractAddress(A, '1'), 25_000_000n),
  await pay(m2, keo, encodeMuxedContractAddress(A, '2'), 15_000_000n),
  await pay(m2, keo, A, 2_500_000n),
]);
note('pot A stranger early release (simulation)', await simulate(stranger, release(stranger, A)));
note('pot A recipient early release (simulation)', await simulate(rec, release(rec, A)));
const a0 = { pot: await view(org, A, 'balance'), rec: await tokBal(org, keo, rec.publicKey()) };
const r1 = await soroban(org, release(org, A));
const a1 = {
  pot: await view(org, A, 'balance'),
  rec: await tokBal(org, keo, rec.publicKey()),
  state: await view(org, A, 'state'),
};
note('pot A organizer release', { hash: r1.hash, returned: r1.value, before: a0, after: a1 });
const late = await pay(m1, keo, encodeMuxedContractAddress(A, '1'), 6_250_000n);
const r2 = await soroban(stranger, release(stranger, A));
note('pot A late payment then stranger release (before deadline)', {
  pay: late,
  hash: r2.hash,
  returned: r2.value,
  rec: await tokBal(org, keo, rec.publicKey()),
  state: await view(org, A, 'state'),
});
note(
  'pot A repeat release, no new funds (simulation)',
  await simulate(stranger, release(stranger, A)),
);

// ---- Pot B: empty organizer release does not unlock; public after deadline
const B = await deployPot('pot B', org, rec, keo, nowSec() + 75);
const z = await soroban(org, release(org, B));
note('pot B organizer empty release', {
  hash: z.hash,
  returned: z.value,
  state: await view(org, B, 'state'),
  is_public: await view(org, B, 'is_public'),
});
await pay(m2, keo, encodeMuxedContractAddress(B, '1'), 12_345_678n);
note(
  'pot B stranger release before deadline after empty release (simulation)',
  await simulate(stranger, release(stranger, B)),
);
while (!(await view(org, B, 'is_public'))) await sleep(5000);
const b0 = await tokBal(org, keo, rec.publicKey());
const rb = await soroban(stranger, release(stranger, B));
note('pot B stranger release after deadline', {
  hash: rb.hash,
  returned: rb.value,
  recBefore: b0,
  recAfter: await tokBal(org, keo, rec.publicKey()),
  pot: await view(org, B, 'balance'),
});

// ---- E3 attribution on pot A (reuses the E3 classifier)
const { accumulate, summarize } = await import('../e3/lib.mjs');
await sleep(3000);
const evs = (
  await server.getEvents({
    startLedger: aStart,
    filters: [{ type: 'contract', contractIds: [keo] }],
    limit: 200,
  })
).events.map((e) => {
  const kind = (v) => v?.constructor?.name; // same normalisation as experiments/e3/parse-events.mjs
  const [name, from, to, asset] = e.topic.map((t) => scValToNative(t));
  let amount,
    muxed = null;
  if (kind(e.value) === 'ScValI128') amount = scValToNative(e.value);
  else if (kind(e.value) === 'ScValMap')
    for (const { key, val } of e.value.value) {
      const k = scValToNative(key);
      if (k === 'amount') amount = scValToNative(val);
      if (k === 'to_muxed_id') muxed = { type: kind(val), value: String(scValToNative(val)) };
    }
  return {
    id: e.id,
    contractId: String(e.contractId),
    name,
    from,
    to,
    asset,
    amount: String(amount),
    muxed,
  };
});
note(
  'pot A E3 summary (all KEOTEST transfer events since pot A deployment)',
  summarize(
    accumulate(evs, new Set(['1', '2']), {
      token: keo,
      asset: `KEOTEST:${issuer.publicKey()}`,
      pot: A,
    }),
  ),
);

// ---- Pot C: Circle testnet USDC, 0.05 deposit from the treasury, returned by the recipient afterwards
const treasury = execFileSync(CLI, ['keys', 'address', 'keo-e1']).toString().trim();
const C = await deployPot('pot C', org, rec, USDC, nowSec() + 900);
const t0 = await tokBal(org, USDC, treasury);
const dep = spawnSync(
  CLI,
  [
    'contract',
    'invoke',
    '--id',
    USDC,
    '--source',
    'keo-e1',
    '--network',
    'testnet',
    '--',
    'transfer',
    '--from',
    treasury,
    '--to',
    encodeMuxedContractAddress(C, '1'),
    '--amount',
    '500000',
  ],
  { encoding: 'utf8' },
);
if (dep.status !== 0) throw new Error(dep.stderr);
note(
  'pot C USDC deposit 0.05 to W(member 1)',
  (dep.stderr + dep.stdout).match(/[0-9a-f]{64}/)?.[0],
);
const c0 = { pot: await view(org, C, 'balance'), rec: await tokBal(org, USDC, rec.publicKey()) };
note('pot C stranger early release (simulation)', await simulate(stranger, release(stranger, C)));
const rc = await soroban(org, release(org, C));
note('pot C organizer release', {
  hash: rc.hash,
  returned: rc.value,
  before: c0,
  after: { pot: await view(org, C, 'balance'), rec: await tokBal(org, USDC, rec.publicKey()) },
});
const back = await classic(
  rec,
  Operation.payment({ destination: treasury, asset: USDC_ASSET, amount: '0.05' }),
);
note('pot C recipient returns 0.05 USDC to treasury', {
  hash: back.hash,
  treasuryBefore: t0,
  treasuryAfter: await tokBal(org, USDC, treasury),
});

writeFileSync(
  new URL(`./evidence-${new Date().toLocaleDateString('en-CA')}.json`, import.meta.url),
  JSON.stringify(log, hex, 2),
);
console.log('\nDONE');
