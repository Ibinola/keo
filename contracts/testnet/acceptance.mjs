// Prompt 09B Phase 3: architecture acceptance tests on Stellar Testnet against the deployed factory,
// with ordinary (G) accounts and Circle testnet USDC. Successes are submitted transactions read back
// through RPC; expected failures are simulations only (nothing is submitted to obtain a failure).
// Accounts: CLI identities keo09b-* (created and Friendbot-funded once, keys outside the repo) and
// keo-e1 as USDC treasury. Every USDC unit used is returned to the treasury at the end.
// Usage (from contracts/): node testnet/acceptance.mjs [--deployment <evidence file>]
// Writes evidence/acceptance-<run id>.json with this run's transactions only (never overwrites).
import { createHash, randomBytes } from 'node:crypto';
import {
  Operation,
  Address,
  Asset,
  nativeToScVal,
  scValToNative as E3scv,
  encodeMuxedContractAddress,
} from '@stellar/stellar-sdk';
import * as E3 from '../../experiments/e3/lib.mjs';
import {
  PASS,
  USDC,
  USDC_ASSET,
  EXPLORER,
  server,
  network,
  releaseWasm,
  specs,
  identity,
  view,
  simulate,
  submit,
  recordAuth,
  sign,
  instanceOf,
  ledgerTime,
  latest,
  sleep,
  evidenceRun,
  readEvidence,
  print,
} from './lib.mjs';

const argv = process.argv.slice(2);
const depFile = argv.includes('--deployment')
  ? argv[argv.indexOf('--deployment') + 1]
  : 'contracts/testnet/evidence/deployment.json';
const dep = readEvidence(depFile);
const run = evidenceRun('acceptance');
const FACTORY = dep.factory;
const wasm = releaseWasm();
const { factory: fspec, pot: pspec } = await specs();
if ((await network()).passphrase !== PASS) throw new Error('wrong network');

const ev = {
  date: new Date().toISOString(),
  source: run.source,
  deployment: depFile,
  factory: FACTORY,
  release: dep.release,
  txs: [],
  checks: [],
};
// Only this run's transactions are recorded. An interrupted run keeps its own file (status
// "running"); link it in deployments.json instead of copying its transactions here.
const save = () => run.write(ev);
const tx = async (label, src, op, opts) => {
  const r = await submit(label, src, op, opts);
  ev.txs.push(r);
  print(
    `T ${label}`,
    `${r.hash} ledger ${r.ledger} fee ${r.feeCharged}${r.value !== undefined ? ` -> ${typeof r.value === 'object' ? JSON.stringify(r.value, (_, x) => (typeof x === 'bigint' ? String(x) : x)) : r.value}` : ''}`,
  );
  save();
  return r;
};
// Expected failure, by simulation. `want` is a substring of the host error (e.g. 'Error(Contract, #10)').
const reject = async (name, test, src, op, want, mode) => {
  const r = await simulate(src, op, mode);
  const pass = !r.ok && (want instanceof RegExp ? want.test(r.error) : r.error.includes(want));
  ev.checks.push({
    name,
    test,
    kind: 'simulated rejection',
    expected: String(want),
    pass,
    error: r.ok ? 'succeeded' : r.error,
  });
  print(`${pass ? 'PASS' : 'FAIL'} S ${name}`, r.ok ? 'unexpectedly succeeded' : r.error);
  save();
  if (!pass) throw new Error(`check failed: ${name}`);
};
const check = (name, test, pass, detail) => {
  ev.checks.push({ name, test, kind: 'on-chain read-back', pass, detail });
  print(`${pass ? 'PASS' : 'FAIL'} R ${name}`, detail ?? '');
  save();
  if (!pass) throw new Error(`check failed: ${name}`);
};
const AUTH = /Error\((Auth|Crypto)/; // signature or authorization failure in the host
const j = (v) =>
  JSON.stringify(v, (_, x) =>
    typeof x === 'bigint'
      ? String(x)
      : x instanceof Uint8Array
        ? Buffer.from(x).toString('hex')
        : x,
  );

// ---- Accounts
const treasury = identity('keo-e1');
const [org, rec, stranger, m1, m2] = [
  'organizer',
  'recipient',
  'stranger',
  'member1',
  'member2',
].map((n) => identity(`keo09b-${n}`, { create: true }));
ev.accounts = Object.fromEntries(
  Object.entries({
    treasury,
    organizer: org,
    recipient: rec,
    stranger,
    member1: m1,
    member2: m2,
  }).map(([k, v]) => [k, v.publicKey()]),
);
print('accounts', ev.accounts);
const usdcAsset = new Asset('USDC', USDC_ASSET.split(':')[1]);
const xlmSac = Asset.native().contractId(PASS); // a real token contract that is not allowlisted
const horizon = async (g) => {
  const a = await (await fetch(`https://horizon-testnet.stellar.org/accounts/${g}`)).json();
  const usdc = a.balances.find(
    (b) => b.asset_code === 'USDC' && b.asset_issuer === usdcAsset.issuer,
  );
  return { xlm: a.balances.find((b) => b.asset_type === 'native').balance, usdcTrustline: !!usdc };
};
const call = (contract, fn, args, auth) =>
  Operation.invokeContractFunction({ contract, function: fn, args, auth });
// SAC balance; a G account without a USDC trustline reports Error(Contract, #13) and holds 0.
const usdcBal = async (who) => {
  const r = await simulate(treasury, call(USDC, 'balance', [new Address(who).toScVal()]));
  if (!r.ok && r.error.includes('Error(Contract, #13)')) return 0n;
  if (!r.ok) throw new Error(`balance ${who}: ${r.error}`);
  return BigInt(r.value);
};
const balances = async () => {
  const out = {};
  for (const [k, g] of Object.entries(ev.accounts))
    out[k] = { ...(await horizon(g)), usdc: String(await usdcBal(g)) };
  return out;
};
for (const kp of [rec, m1, m2])
  if (!(await horizon(kp.publicKey())).usdcTrustline)
    await tx(
      `USDC trustline ${kp.publicKey().slice(0, 6)}`,
      kp,
      Operation.changeTrust({ asset: usdcAsset }),
      { classic: true },
    );
ev.balancesBefore = await balances();
print('balances before', ev.balancesBefore);

// ---- Helpers
const fop = (fn, offer, auth) => call(FACTORY, fn, fspec.funcArgsToScVals(fn, { offer }), auth);
const release = (pot, caller, auth) => call(pot, 'release', [new Address(caller).toScVal()], auth);
const pay = (kp, pot, id, units) =>
  tx(
    `member pays ${units} to ${pot.slice(0, 6)} #${id}`,
    kp,
    call(USDC, 'transfer', [
      new Address(kp.publicKey()).toScVal(),
      new Address(encodeMuxedContractAddress(pot, String(id))).toScVal(),
      nativeToScVal(units, { type: 'i128' }),
    ]),
  );
const terms = (label) => createHash('sha256').update(`keo 09B testnet ${label} terms v1`).digest();
const offer = (label, now, o = {}) => ({
  organizer: org.publicKey(),
  recipient: rec.publicKey(),
  token: USDC,
  deadline: BigInt(now + 3 * 86400),
  terms_hash: terms(label),
  salt: randomBytes(32),
  expires_at: BigInt(now + 86400),
  ...o,
});
// Recipient signs its own address-credential entry; the treasury account pays and submits.
const signedAccept = async (o, until) =>
  sign((await recordAuth(treasury, fop('accept', o), o.recipient)).entry, rec, until);

// ---- Fund members from the treasury: 0.25 and 0.15 USDC
await tx(
  'treasury funds member1',
  treasury,
  Operation.payment({ destination: m1.publicKey(), asset: usdcAsset, amount: '0.25' }),
  { classic: true },
);
await tx(
  'treasury funds member2',
  treasury,
  Operation.payment({ destination: m2.publicKey(), asset: usdcAsset, amount: '0.15' }),
  { classic: true },
);

// ======== Pot A: acceptance, altered terms, creation, registry, contributions, release rules
let { closeTime: now } = await ledgerTime();
const A0 = offer('A', now);
ev.offerA = A0;
await reject('create before any acceptance', 1, org, fop('create', A0), 'Error(Contract, #10)');
let until = (await latest()).sequence + 60;
{
  const { entry } = await recordAuth(treasury, fop('accept', A0), rec.publicKey());
  await reject(
    'accept with the stranger signing the recipient entry',
    1,
    treasury,
    fop('accept', A0, [await sign(entry, stranger, until)]),
    AUTH,
    'enforce',
  );
}
const acceptA = await signedAccept(A0, until);
await tx(
  'recipient accepts offer A (signed entry, treasury submits)',
  treasury,
  fop('accept', A0, [acceptA]),
  { enforce: true },
);
check(
  'offer A accepted',
  1,
  (await view(
    org,
    FACTORY,
    'is_accepted',
    fspec.funcArgsToScVals('is_accepted', { offer: A0 }),
  )) === true,
);
// 1: creation needs the organizer's own signature
{
  const { entry } = await recordAuth(stranger, fop('create', A0), org.publicKey());
  await reject(
    'create submitted by a stranger without the organizer signature',
    1,
    stranger,
    fop('create', A0, []),
    AUTH,
    'enforce',
  );
  await reject(
    'create with the stranger signing the organizer entry',
    1,
    stranger,
    fop('create', A0, [await sign(entry, stranger, until)]),
    AUTH,
    'enforce',
  );
}
// 2: acceptance of A cannot create an altered offer
const alt = {
  deadline: { deadline: A0.deadline + 1n },
  token: { token: xlmSac },
  terms_hash: { terms_hash: terms('A altered') },
  salt: { salt: randomBytes(32) },
  expires_at: { expires_at: A0.expires_at - 1n },
  recipient: { recipient: stranger.publicKey() },
};
for (const [field, o] of Object.entries(alt))
  await reject(
    `create with altered ${field}`,
    2,
    org,
    fop('create', { ...A0, ...o }),
    field === 'token' ? 'Error(Contract, #2)' : 'Error(Contract, #10)',
  );
await reject(
  'create with altered organizer (stranger as organizer)',
  2,
  stranger,
  fop('create', { ...A0, organizer: stranger.publicKey() }),
  'Error(Contract, #10)',
);

const predicted = await view(org, FACTORY, 'pot_address', [
  new Address(org.publicKey()).toScVal(),
  nativeToScVal(A0.salt),
]);
const created = await tx('organizer creates pot A', org, fop('create', A0));
const A = created.value;
ev.potA = A;
check('pot A address equals pot_address(organizer, salt)', 1, A === predicted, A);
// 9: replay and duplicate deployment
await reject(
  'create pot A again (consumed acceptance)',
  9,
  org,
  fop('create', A0),
  'Error(Contract, #8)',
);
await reject(
  'recipient accepts offer A again (duplicate deployment)',
  9,
  rec,
  fop('accept', A0),
  'Error(Contract, #8)',
);
await reject(
  'replay the recipient signed accept entry',
  9,
  treasury,
  fop('accept', A0, [acceptA]),
  AUTH,
  'enforce',
);

// Registry, executable and configuration (verification rules in contracts/factory/README.md)
{
  const recd = await view(org, FACTORY, 'pot', [new Address(A).toScVal()]);
  const cfg = await view(org, A, 'config');
  const inst = await instanceOf(A);
  const finst = await instanceOf(FACTORY);
  check('network passphrase', 'verify', (await network()).passphrase === PASS);
  check(
    'factory executable hash',
    'verify',
    finst.wasmHash === dep.release.factory,
    finst.wasmHash,
  );
  check(
    'factory.is_pot(A)',
    'verify',
    (await view(org, FACTORY, 'is_pot', [new Address(A).toScVal()])) === true,
  );
  const same = (r) =>
    r.organizer === A0.organizer &&
    r.recipient === A0.recipient &&
    r.token === USDC &&
    BigInt(r.deadline) === A0.deadline &&
    Buffer.from(r.terms_hash).equals(A0.terms_hash);
  check(
    'registry record matches offer A',
    'verify',
    same(recd) && Buffer.from(recd.salt).equals(A0.salt),
    j(recd),
  );
  check(
    'pot A executable is the pinned pot wasm',
    'verify',
    inst.wasmHash === dep.release.pot,
    inst.wasmHash,
  );
  check(
    'pot A config matches the record and names the factory',
    'verify',
    same(cfg) && cfg.factory === FACTORY && cfg.decimals === 7,
    j(cfg),
  );
  check('approved asset is Circle testnet USDC', 'verify', cfg.token === USDC);
  check(
    'unrelated address is not a registered pot',
    'verify',
    (await view(org, FACTORY, 'is_pot', [new Address(USDC).toScVal()])) === false,
  );
  ev.potARecord = recd;
  ev.potATtl = {
    instanceLiveUntil: inst.liveUntil,
    factoryInstanceLiveUntil: finst.liveUntil,
    atLedger: (await latest()).sequence,
  };
}

// Contributions through member W addresses (2 contributors, 3 payments)
await pay(m1, A, 1, 1_500_000n);
await pay(m2, A, 2, 1_000_000n);
await pay(m1, A, 1, 500_000n);
check('pot A balance 0.30 USDC', 6, (await usdcBal(A)) === 3_000_000n);
// 5: unauthorized early release
await reject(
  'stranger releases pot A before the deadline',
  5,
  stranger,
  release(A, stranger.publicKey()),
  'Error(Contract, #1)',
);
{
  const { entry } = await recordAuth(stranger, release(A, org.publicKey()), org.publicKey());
  await reject(
    'stranger names the organizer without its signature',
    5,
    stranger,
    release(A, org.publicKey(), []),
    AUTH,
    'enforce',
  );
  await reject(
    'stranger signs the organizer entry for release',
    5,
    stranger,
    release(A, org.publicKey(), [await sign(entry, stranger, (await latest()).sequence + 60)]),
    AUTH,
    'enforce',
  );
}
const recBefore = await usdcBal(rec.publicKey());
const r1 = await tx(
  'organizer releases pot A before the deadline',
  org,
  release(A, org.publicKey()),
);
check(
  'release paid 0.30 USDC to the fixed recipient',
  6,
  BigInt(r1.value) === 3_000_000n &&
    (await usdcBal(rec.publicKey())) - recBefore === 3_000_000n &&
    (await usdcBal(A)) === 0n,
);
// 7: empty release changes nothing; late funds are public
const st1 = await view(org, A, 'state');
const r2 = await tx('stranger releases empty pot A', stranger, release(A, stranger.publicKey()));
const st2 = await view(org, A, 'state');
check(
  'empty release returned 0 and changed no state',
  7,
  BigInt(r2.value) === 0n && j(st1) === j(st2),
  j(st2),
);
await pay(m2, A, 2, 500_000n);
const r3 = await tx(
  'stranger releases late payment from pot A',
  stranger,
  release(A, stranger.publicKey()),
);
const stA = await view(org, A, 'state');
check(
  'late payment released publicly',
  7,
  BigInt(r3.value) === 500_000n && BigInt(stA.released) === 3_500_000n && stA.payouts === 2,
  j(stA),
);

// ======== Revoked and expired acceptances (C, D, E)
now = (await ledgerTime()).closeTime;
const C0 = offer('C', now);
await tx('recipient accepts offer C', rec, fop('accept', C0));
await tx('recipient revokes offer C', rec, fop('revoke', C0));
await reject(
  'create from a revoked acceptance',
  'revoke',
  org,
  fop('create', C0),
  'Error(Contract, #10)',
);
const D0 = offer('D', now, { expires_at: BigInt(now + 40) });
await tx('recipient accepts offer D (expires in 40 s)', rec, fop('accept', D0));
const E0 = offer('E', now);
const eUntil = (await latest()).sequence + 1;
const eSigned = await signedAccept(E0, eUntil);

// ======== Pot B: short deadline, public release after it
now = (await ledgerTime()).closeTime;
const B0 = offer('B', now, { deadline: BigInt(now + 120) });
ev.offerB = B0;
await tx('recipient accepts offer B (source-account signature)', rec, fop('accept', B0));
const B = (await tx('organizer creates pot B (deadline in about 120 s)', org, fop('create', B0)))
  .value;
ev.potB = B;
check(
  'pot B registered with the pinned wasm',
  'verify',
  (await view(org, FACTORY, 'is_pot', [new Address(B).toScVal()])) &&
    (await instanceOf(B)).wasmHash === dep.release.pot,
);
const rb0 = await tx('organizer releases empty pot B', org, release(B, org.publicKey()));
check(
  'zero-balance release unlocks nothing',
  7,
  BigInt(rb0.value) === 0n &&
    (await view(org, B, 'is_public')) === false &&
    (await view(org, B, 'state')).payouts === 0,
);
await reject(
  'stranger releases pot B after the empty release',
  7,
  stranger,
  release(B, stranger.publicKey()),
  'Error(Contract, #1)',
);
await pay(m1, B, 1, 500_000n);
const tB = await ledgerTime();
await reject(
  `stranger releases pot B before the deadline (ledger time ${tB.closeTime} < ${B0.deadline})`,
  7,
  stranger,
  release(B, stranger.publicKey()),
  'Error(Contract, #1)',
);

// Expired offer D and expired signature E (both waited out above)
while ((await ledgerTime()).closeTime <= Number(D0.expires_at)) await sleep(5000);
await reject(
  'create from an expired acceptance (offer D)',
  'expiry',
  org,
  fop('create', D0),
  'Error(Contract, #3)',
);
while ((await latest()).sequence <= eUntil) await sleep(3000);
await reject(
  'accept with a signature past its expiration ledger (offer E)',
  'expiry',
  treasury,
  fop('accept', E0, [eSigned]),
  AUTH,
  'enforce',
);

while ((await ledgerTime()).closeTime < Number(B0.deadline) + 5) await sleep(5000);
const rb = await tx(
  'stranger releases pot B after the deadline',
  stranger,
  release(B, stranger.publicKey()),
);
const stB = await view(org, B, 'state');
check(
  'deadline release by a stranger paid the recipient',
  7,
  BigInt(rb.value) === 500_000n && BigInt(stB.released) === 500_000n && stB.payouts === 1,
  `deadline ${B0.deadline}, release ledger ${rb.ledger} closed ${rb.closedAt}`,
);

// ======== Reconciliation with E3 accounting (events from RPC only)
const normalise = (e) => {
  const [name, from, to, asset] = e.topic.map((t) => E3scv(t));
  let amount,
    muxed = null;
  const kind = (v) => v?.constructor?.name;
  if (kind(e.value) === 'ScValI128') amount = E3scv(e.value);
  else
    for (const { key, val } of e.value.value) {
      if (E3scv(key) === 'amount') amount = E3scv(val);
      if (E3scv(key) === 'to_muxed_id') muxed = { type: kind(val), value: String(E3scv(val)) };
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
    txHash: e.txHash,
  };
};
const eventsTo = async (pot) => {
  const topics = [
    ['transfer', '*', pot, '*'].map((t, i) =>
      t === '*'
        ? '*'
        : (i === 0 ? nativeToScVal(t, { type: 'symbol' }) : new Address(t).toScVal()).toXDR(
            'base64',
          ),
    ),
  ];
  const r = await server.getEvents({
    startLedger: dep.transactions.at(-1).ledger,
    filters: [{ type: 'contract', topics }],
    limit: 100,
  });
  return r.events.map(normalise);
};
const known = new Set(['1', '2']);
const recon = {};
for (const [label, pot, state] of [
  ['A', A, stA],
  ['B', B, stB],
]) {
  const evs = await eventsTo(pot);
  const sum = E3.summarize(
    E3.accumulate([...evs, ...evs], known, { token: USDC, asset: USDC_ASSET, pot }),
  );
  recon[label] = {
    pot,
    events: evs.length,
    summary: sum,
    released: String(state.released),
    payouts: state.payouts,
    balance: String(await usdcBal(pot)),
  };
  check(
    `pot ${label}: payments in = released, balance 0 (replay-safe)`,
    'reconcile',
    sum.settlement.total === String(state.released) && (await usdcBal(pot)) === 0n,
    j(sum.settlement),
  );
}
check(
  'pot A: 2 contributors, 4 payments, member totals',
  'reconcile',
  recon.A.summary.settlement.payments === 4 &&
    Object.keys(recon.A.summary.settlement.members).length === 2 &&
    recon.A.summary.settlement.members['1'].total === '2000000' &&
    recon.A.summary.settlement.members['2'].total === '1500000',
);
ev.reconciliation = recon;

// Return every USDC unit to the treasury
const back = await usdcBal(rec.publicKey());
check(
  'recipient received exactly 0.40 USDC',
  'reconcile',
  back - BigInt(ev.balancesBefore.recipient.usdc) === 4_000_000n,
  String(back),
);
await tx(
  'recipient returns 0.40 USDC to the treasury',
  rec,
  Operation.payment({ destination: treasury.publicKey(), asset: usdcAsset, amount: '0.4' }),
  { classic: true },
);
ev.balancesAfter = await balances();
check(
  'treasury USDC unchanged after the return',
  'reconcile',
  ev.balancesAfter.treasury.usdc === ev.balancesBefore.treasury.usdc,
  ev.balancesAfter.treasury.usdc,
);
// Fees of this run only.
ev.feesTotalStroops = String(ev.txs.reduce((a, t) => a + BigInt(t.feeCharged), 0n));
ev.summary = {
  transactions: ev.txs.length,
  checks: ev.checks.length,
  failed: ev.checks.filter((c) => !c.pass).length,
};
print('summary', ev.summary);
run.complete(ev);
print('evidence', run.path);
print('explorer', `${EXPLORER}/contract/${FACTORY}`);
