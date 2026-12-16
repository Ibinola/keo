// Prompt 11 recovery: read-only reconciliation of the passkey run whose four sponsored factory
// transactions were recorded "uncertain" because of the hash-conversion bug (submission.mjs).
// No key is loaded, nothing is signed or submitted: only RPC getTransaction, Horizon reads,
// view simulations and enforce-mode simulations. The original run file is never modified; this
// writes its own evidence file (kind "passkeyrecovery") that references it by name and SHA-256.
// Usage: node p11-recover.mjs <original passkey evidence file>
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename } from 'node:path';
import {
  rpc,
  xdr,
  Address,
  Asset,
  TransactionBuilder,
  Operation,
  Account,
  BASE_FEE,
  StrKey,
  scValToNative,
} from '@stellar/stellar-sdk';
import * as P from './factory-policy.mjs';
import { simulateCall, wasmHashOf, server, RPC_URL } from './factory-sponsor.mjs';
import { txHashHex, HASH_RE } from './submission.mjs';
import { termsHash, canonicalTerms } from './terms.mjs';
import { authOf } from './p11.mjs';
import {
  createRunWriter,
  uniqueRunId,
  sourceProvenance,
} from '../../contracts/testnet/evidence-files.mjs';

const ROOT = new URL('../../', import.meta.url).pathname;
const HORIZON = 'https://horizon-testnet.stellar.org';
const EXPLORER = 'https://stellar.expert/explorer/testnet';
const L = P.FACTORY_LIMITS;
const NULL = StrKey.encodeEd25519PublicKey(Buffer.alloc(32));
const file = process.argv[2];
if (!file) throw new Error('usage: node p11-recover.mjs <passkey evidence file>');
const rawOriginal = readFileSync(file);
const orig = JSON.parse(rawOriginal);
const SPONSOR = orig.sponsor.address;
const sponsorRef = { publicKey: () => SPONSOR }; // simulation source only; no secret
const json = (v) =>
  JSON.stringify(
    v,
    function (k, x) {
      const raw = this[k];
      return raw instanceof Uint8Array
        ? Buffer.from(raw).toString('hex')
        : typeof x === 'bigint'
          ? String(x)
          : x;
    },
    2,
  );

const offerOf = (o) => ({
  organizer: o.organizer,
  recipient: o.recipient,
  token: o.token,
  deadline: BigInt(o.deadline),
  terms_hash: Buffer.from(o.terms_hash, 'hex'),
  salt: Buffer.from(o.salt, 'hex'),
  expires_at: BigInt(o.expires_at),
});
const offers = Object.fromEntries(
  Object.entries(orig.offers).map(([k, v]) => [k, offerOf(v.offer)]),
);

const writer = createRunWriter(
  `${ROOT}contracts/testnet/evidence`,
  'passkeyrecovery',
  uniqueRunId(),
  json,
);
const ev = {
  kind: 'passkeyrecovery',
  title: 'Prompt 11 recovery: read-only confirmation of the passkey run’s uncertain transactions',
  date: new Date().toISOString(),
  network: L.network,
  rpc: RPC_URL,
  source: sourceProvenance(ROOT),
  supersedes: [
    'passkeyrecovery-20261216T111341Z-94be51.json',
    'passkeyrecovery-20261216T111421Z-298186.json',
  ],
  supersededBecause:
    'Both earlier files ran the same reconciliation, but their authorization check wrongly expected a 65-byte signer key (the OZ WebAuthn key data is the 65-byte P-256 key plus the credential ID), so four checks failed falsely. The second was written by an operator sequencing error. Both are kept unchanged.',
  original: {
    file: `contracts/testnet/evidence/${basename(file)}`,
    sha256: createHash('sha256').update(rawOriginal).digest('hex'),
    runId: orig.runId,
    status: orig.status,
    note: 'Left exactly as the harness wrote it (status running, four outcomes uncertain).',
  },
  rootCause:
    "SDK 17 Transaction.hash() returns a Uint8Array; Uint8Array.prototype.toString ignores 'hex' and gives comma-separated decimals. The sponsor stored and polled that string; getTransaction errors were swallowed, so all four successful transactions timed out as uncertain after 60 s. Nothing was resubmitted and no second signature was requested. Fixed in experiments/e4/submission.mjs (explicit conversion, 64-hex validation, RPC hash cross-check, counted poll errors, reconcile-by-hash before any resend).",
  method:
    'Read-only: RPC getTransaction and Horizon per hash; envelope hash recomputed; envelope authorization decoded; factory, pot and token views; enforce-mode simulations of replayed signed entries. No key loaded, nothing submitted.',
  txs: [],
  checks: [],
  pots: [],
};
const save = () => writer.write(ev);
const check = (name, ok, detail, method) => {
  ev.checks.push({ name, ok: Boolean(ok), method, detail: detail ?? null });
  console.log(ok ? 'PASS' : 'FAIL', name, detail ? `— ${String(detail).slice(0, 140)}` : '');
  save();
  return ok;
};

async function view(contract, fn, args = []) {
  const tx = new TransactionBuilder(new Account(NULL, '0'), {
    fee: BASE_FEE,
    networkPassphrase: L.network,
  })
    .addOperation(Operation.invokeContractFunction({ contract, function: fn, args }))
    .setTimeout(60)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`${fn}: ${sim.error.split('\n')[0]}`);
  return scValToNative(sim.result.retval);
}
const balance = async (token, id) =>
  String(await view(token, 'balance', [new Address(id).toScVal()]));
const NATIVE = Asset.native().contractId(L.network);

// ---- 1. The four uncertain submissions, as originally recorded
const submits = orig.requests.filter((r) => r.event === 'submit');
const labels = {
  'accept main': 'Nafiu accepts main (passkey, sponsor-paid)',
  'create main': 'Dorcas creates main (passkey, sponsor-paid)',
  'accept revocable': 'Nafiu accepts revocable (passkey, sponsor-paid)',
  'revoke revocable': 'Nafiu revokes revocable (passkey, sponsor-paid)',
};
check(
  'original run recorded exactly four submissions, all uncertain',
  submits.length === 4 && submits.every((r) => r.status === 'uncertain'),
  submits.map((r) => `${r.op} ${r.offerId}: ${r.status}`).join('; '),
  'original evidence file',
);
const signedEntries = {};
for (const r of submits) {
  const hash = Buffer.from(r.hash.split(',').map(Number)).toString('hex');
  const key = `${r.op} ${r.offerId}`;
  const rp = await server.getTransaction(hash);
  const hz = await (await fetch(`${HORIZON}/transactions/${hash}`)).json();
  const env = TransactionBuilder.fromXDR(hz.envelope_xdr, L.network);
  const auth = authOf(hz.envelope_xdr);
  const signer = P.expectedSigner(r.op, offers[r.offerId]);
  let value = rp.returnValue ? scValToNative(rp.returnValue) : null;
  if (value instanceof Uint8Array) value = Buffer.from(value).toString('hex');
  signedEntries[key] = xdr.TransactionEnvelope.fromXDR(
    hz.envelope_xdr,
    'base64',
  ).v1.tx.operations[0].body.invokeHostFunctionOp.auth[0];
  const rec = {
    label: labels[key],
    op: r.op,
    offer: r.offerId,
    hash,
    ledger: hz.ledger,
    feeCharged: String(hz.fee_charged),
    maxFee: r.maxFee,
    minResourceFee: r.minResourceFee,
    instructions: r.instructions,
    feeAccount: hz.fee_account,
    source: hz.source_account,
    auth,
    value,
    originalStatus: r.status,
    originalRecordedHash: r.hash,
    originalRequestId: r.requestId,
    link: `${EXPLORER}/tx/${hash}`,
  };
  ev.txs.push(rec);
  check(`${key}: recorded bytes decode to a 64-hex hash`, HASH_RE.test(hash), hash, 'decode');
  check(
    `${key}: confirmed SUCCESS by RPC and Horizon at the same ledger and fee`,
    rp.status === 'SUCCESS' &&
      hz.successful === true &&
      rp.ledger === hz.ledger &&
      String(rp.resultXdr.feeCharged) === String(hz.fee_charged),
    `ledger ${hz.ledger}, fee ${hz.fee_charged} stroops`,
    'RPC getTransaction and Horizon',
  );
  check(
    `${key}: envelope hashes to the recorded hash`,
    txHashHex(env) === hash,
    null,
    'recomputed',
  );
  check(
    `${key}: sponsor is source and fee payer; fee within the ${r.op} cap`,
    hz.source_account === SPONSOR &&
      hz.fee_account === SPONSOR &&
      Number(hz.max_fee) <= L.ops[r.op].maxFee,
    `max fee ${hz.max_fee}, cap ${L.ops[r.op].maxFee}`,
    'Horizon transaction',
  );
  check(
    `${key}: one address-credential entry from the ${L.ops[r.op].signer}, factory.${r.op}, one WebAuthn signer whose credential is that role's registered passkey`,
    auth.length === 1 &&
      auth[0].address === signer &&
      auth[0].fn === r.op &&
      auth[0].signers.length === 1 &&
      auth[0].signers[0].kind === 'External' &&
      auth[0].signers[0].verifier === 'CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F' &&
      auth[0].signers[0].p256Uncompressed === true &&
      auth[0].signers[0].publicKeyBytes > 65 &&
      auth[0].signers[0].credentialSha ===
        orig.accounts.find((a) => a.address === signer).credentialSha,
    JSON.stringify(auth[0]),
    'transaction envelope',
  );
}

// ---- 2. Resulting state (views)
const main = offers.main;
const rev = offers.revocable;
const createTx = ev.txs.find((t) => t.op === 'create');
const pot = createTx.value;
const o = orig.offers.main;
check(
  'main: acceptance consumed (is_accepted false)',
  (await view(L.factory, 'is_accepted', [P.offerScVal(main)])) === false,
  null,
  'is_accepted view',
);
check(
  'main: pot = create return value = predicted address',
  pot === o.predictedPot,
  pot,
  'return value and pot_address',
);
check(
  'main: pot registered',
  (await view(L.factory, 'is_pot', [new Address(pot).toScVal()])) === true,
  pot,
  'is_pot view',
);
const record = await view(L.factory, 'pot', [new Address(pot).toScVal()]);
const hex = (b) => Buffer.from(b).toString('hex');
check(
  'main: registry record = offer (organizer Dorcas, recipient Nafiu, USDC, deadline, terms hash, salt, ledger)',
  record.organizer === main.organizer &&
    record.recipient === main.recipient &&
    record.token === main.token &&
    BigInt(record.deadline) === main.deadline &&
    hex(record.terms_hash) === hex(main.terms_hash) &&
    hex(record.salt) === hex(main.salt) &&
    Number(record.created_ledger) === createTx.ledger,
  json(record).replace(/\s+/g, ' '),
  'pot view',
);
const cfg = await view(pot, 'config');
check(
  'main: pot configuration = record + factory, 7 decimals',
  cfg.factory === L.factory &&
    cfg.organizer === main.organizer &&
    cfg.recipient === main.recipient &&
    cfg.token === main.token &&
    BigInt(cfg.deadline) === main.deadline &&
    hex(cfg.terms_hash) === hex(main.terms_hash) &&
    Number(cfg.decimals) === 7,
  null,
  'pot config view',
);
const pinned = hex(await view(L.factory, 'pot_wasm_hash'));
const potWasm = await wasmHashOf(pot);
check('main: pot runs the pinned pot wasm', potWasm === pinned, potWasm, 'RPC code read');
check(
  'main: terms_hash recomputes from the published canonical terms (D24 v1)',
  termsHash(o.terms).toString('hex') === hex(main.terms_hash) &&
    canonicalTerms(o.terms) === o.canonicalTerms,
  hex(main.terms_hash),
  'sha256 of canonical JSON',
);
check(
  'main: Minimum ₦2,000 at ₦1,600/USDC = 12,500,000 base units',
  o.terms.type === 'minimum' && o.terms.amount_base === '12500000',
  null,
  'terms document',
);
check(
  'revocable: acceptance gone after revoke (F7: confirmed on-chain and by view)',
  (await view(L.factory, 'is_accepted', [P.offerScVal(rev)])) === false,
  null,
  'is_accepted view',
);

// ---- 3. Negative checks against the resulting state (simulation only)
async function refused(name, fn, offer, auth, want) {
  const r = await simulateCall(sponsorRef, fn, offer, auth);
  return check(
    name,
    !r.ok && (!want || r.error === want),
    r.ok ? 'unexpectedly succeeded' : r.error,
    auth ? 'enforce-mode simulation' : 'read-only simulation',
  );
}
await refused(
  'duplicate creation of main refused (SaltUsed)',
  'create',
  main,
  undefined,
  'Error(Contract, #8)',
);
await refused(
  'create from the revoked offer refused (NotAccepted)',
  'create',
  rev,
  undefined,
  'Error(Contract, #10)',
);
await refused("replaying Dorcas's consumed create signature refused", 'create', main, [
  signedEntries['create main'],
]);
await refused("replaying Nafiu's consumed main acceptance signature refused", 'accept', main, [
  signedEntries['accept main'],
]);
await refused(
  "replaying Nafiu's revocable acceptance signature cannot undo the revocation",
  'accept',
  rev,
  [signedEntries['accept revocable']],
);

// ---- 4. Fees and balances
const before = orig.balances['before accept main'];
const fees = ev.txs.reduce((s, t) => s + BigInt(t.feeCharged), 0n);
const hz = await (await fetch(`${HORIZON}/accounts/${SPONSOR}`)).json();
const sponsorNow = hz.balances.find((b) => b.asset_type === 'native').balance;
const units = (s) => BigInt(s.replace('.', ''));
const sponsorOps = await (
  await fetch(`${HORIZON}/accounts/${SPONSOR}/transactions?order=desc&limit=10`)
).json();
const since = sponsorOps._embedded.records
  .filter((t) => t.ledger >= ev.txs[0].ledger)
  .map((t) => t.hash);
check(
  'sponsor paid exactly the four fees since the first factory transaction',
  units(before.sponsorXlm) - fees === units(sponsorNow) &&
    since.length === 4 &&
    since.every((h) => ev.txs.some((t) => t.hash === h)),
  `${before.sponsorXlm} - ${fees} stroops = ${sponsorNow}`,
  'Horizon balance and history',
);
ev.balances = { sponsorBefore: before.sponsorXlm, sponsorNow };
for (const a of orig.accounts) {
  const now = { xlm: await balance(NATIVE, a.address), usdc: await balance(L.token, a.address) };
  ev.balances[a.role] = now;
  check(
    `${a.name} paid nothing: 0 XLM and 0 USDC before and after`,
    now.xlm === '0' && now.usdc === '0' && before[`${a.role}Xlm`] === '0',
    JSON.stringify(now),
    'token balance views',
  );
}
check(
  'Dorcas and Nafiu are distinct accounts with distinct credentials',
  orig.accounts[0].address !== orig.accounts[1].address &&
    orig.accounts[0].credentialSha !== orig.accounts[1].credentialSha,
  orig.accounts.map((a) => `${a.name} ${a.address}`).join(', '),
  'original evidence',
);

ev.pots.push({ label: 'P11', address: pot, offer: main, createdLedger: createTx.ledger });
ev.feesTotalStroops = String(fees);
ev.summary = {
  checks: ev.checks.length,
  passed: ev.checks.filter((c) => c.ok).length,
  failed: ev.checks.filter((c) => !c.ok).map((c) => c.name),
  transactions: ev.txs.length,
};
writer.complete(ev);
console.log(JSON.stringify(ev.summary), writer.file);
