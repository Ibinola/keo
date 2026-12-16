// Shared helpers for the Prompt 09B Testnet deployment and acceptance runs. No secrets are printed
// or written: keys stay in the Stellar CLI's config directory (outside the repository) and only
// public keys, contract IDs and transaction data reach the evidence files.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRunWriter, uniqueRunId, sourceProvenance } from './evidence-files.mjs';
import {
  rpc,
  contract,
  Keypair,
  Networks,
  TransactionBuilder,
  Operation,
  Address,
  BASE_FEE,
  scValToNative,
  authorizeEntry,
} from '@stellar/stellar-sdk';

export const RPC_URL = 'https://soroban-testnet.stellar.org';
export const PASS = Networks.TESTNET;
export const server = new rpc.Server(RPC_URL);
export const USDC = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA';
export const USDC_ISSUER = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
export const USDC_ASSET = `USDC:${USDC_ISSUER}`;
export const EXPLORER = 'https://stellar.expert/explorer/testnet';
const root = new URL('../../', import.meta.url).pathname;
export const CLI = `${root}.tools/bin/stellar`;
const RELEASE = `${root}contracts/target/wasm32v1-none/release`;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const sha256 = (b) => createHash('sha256').update(b).digest('hex');
const hexBytes = (v) => (v instanceof Uint8Array ? Buffer.from(v).toString('hex') : v);
// Bytes (Buffer or Uint8Array) as hex, bigint as string. Reads the raw value, before Buffer.toJSON.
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

// ---- Release wasm: refuse anything that does not match contracts/release.sha256 (D29).
export function releaseWasm() {
  const out = {};
  for (const line of readFileSync(`${root}contracts/release.sha256`, 'utf8').trim().split('\n')) {
    const [expected, file] = line.split(/\s+/);
    const bytes = readFileSync(`${RELEASE}/${file}`);
    const actual = sha256(bytes);
    if (actual !== expected) throw new Error(`${file}: ${actual} != release.sha256 ${expected}`);
    out[file.replace(/^keo_|\.wasm$/g, '')] = { bytes, hash: actual, size: bytes.length };
  }
  return out;
}
export const specs = async () => ({
  factory: await contract.Spec.fromWasm(readFileSync(`${RELEASE}/keo_factory.wasm`)),
  pot: await contract.Spec.fromWasm(readFileSync(`${RELEASE}/keo_pot.wasm`)),
});

// ---- Identities in the Stellar CLI config (outside the repo). Created and Friendbot-funded once.
export function identity(name, { create = false } = {}) {
  const run = (args) =>
    execFileSync(CLI, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  try {
    run(['keys', 'address', name]);
  } catch {
    if (!create) throw new Error(`identity ${name} missing`);
    run(['keys', 'generate', name, '--network', 'testnet', '--fund']);
  }
  return Keypair.fromSecret(run(['keys', 'show', name]));
}

// ---- Raw RPC with JSON XDR, for independent read-back of transactions and ledger entries.
export async function rpcCall(method, params) {
  const r = await fetch(RPC_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const body = await r.json();
  if (body.error) throw new Error(`${method}: ${JSON.stringify(body.error)}`);
  return body.result;
}
export const network = () => rpcCall('getNetwork', {});
export const latest = () => rpcCall('getLatestLedger', {});
// Ledger close time of the latest ledger, in seconds: the clock the contracts compare deadlines to.
export async function ledgerTime() {
  const t = await rpcCall('getTransaction', { hash: '0'.repeat(64) });
  return { sequence: t.latestLedger, closeTime: Number(t.latestLedgerCloseTime) };
}

// Contract instance entry: executable wasm hash and live-until ledger.
export async function instanceOf(contractId) {
  const key = execFileSync(CLI, ['xdr', 'encode', '--type', 'LedgerKey'], {
    input: JSON.stringify({
      contract_data: {
        contract: contractId,
        key: 'ledger_key_contract_instance',
        durability: 'persistent',
      },
    }),
    encoding: 'utf8',
  }).trim();
  const r = await rpcCall('getLedgerEntries', { keys: [key], xdrFormat: 'json' });
  const e = r.entries?.[0];
  if (!e) return null;
  const exec = e.dataJson.contract_data.val.contract_instance.executable;
  return { wasmHash: exec.wasm ?? null, executable: exec, liveUntil: e.liveUntilLedgerSeq };
}
export async function codeEntry(hash) {
  const key = execFileSync(CLI, ['xdr', 'encode', '--type', 'LedgerKey'], {
    input: JSON.stringify({ contract_code: { hash } }),
    encoding: 'utf8',
  }).trim();
  const r = await rpcCall('getLedgerEntries', { keys: [key], xdrFormat: 'json' });
  const e = r.entries?.[0];
  return e ? { liveUntil: e.liveUntilLedgerSeq, lastModified: e.lastModifiedLedgerSeq } : null;
}

// ---- Transactions
async function build(src, op, timeout = 120) {
  const acct = await server.getAccount(src.publicKey());
  return new TransactionBuilder(acct, { fee: BASE_FEE, networkPassphrase: PASS })
    .addOperation(op)
    .setTimeout(timeout)
    .build();
}
const firstLine = (s) => String(s).split('\n')[0].slice(0, 220);

// Simulation only, nothing is submitted. Auth mode 'enforce' when explicit entries are attached.
export async function simulate(src, op, mode) {
  const sim = await server.simulateTransaction(await build(src, op), undefined, mode);
  if (rpc.Api.isSimulationError(sim)) return { ok: false, error: firstLine(sim.error) };
  return {
    ok: true,
    value: sim.result?.retval ? scValToNative(sim.result.retval) : undefined,
    auth: sim.result?.auth ?? [],
    minResourceFee: sim.minResourceFee,
  };
}
export const view = async (src, id, fn, args = []) => {
  const r = await simulate(
    src,
    Operation.invokeContractFunction({ contract: id, function: fn, args }),
  );
  if (!r.ok) throw new Error(`view ${fn}: ${r.error}`);
  return r.value;
};

// Prepare (simulate), sign by the source, submit, wait, and read the result back as JSON XDR.
// Classic operations (trustlines, payments) skip simulation.
export async function submit(label, src, op, { enforce = false, classic = false } = {}) {
  const raw = await build(src, op);
  let sim = { minResourceFee: 0 };
  let tx = raw;
  if (!classic) {
    sim = await server.simulateTransaction(raw, undefined, enforce ? 'enforce' : undefined);
    if (rpc.Api.isSimulationError(sim))
      throw new Error(`${label}: simulation failed: ${sim.error}`);
    tx = rpc.assembleTransaction(raw, sim).build();
  }
  tx.sign(src);
  const sent = await server.sendTransaction(tx);
  if (sent.status === 'ERROR')
    throw new Error(`${label}: send error ${JSON.stringify(sent.errorResult)}`);
  for (let i = 0; i < 60; i++) {
    await sleep(1500);
    const r = await rpcCall('getTransaction', { hash: sent.hash, xdrFormat: 'json' });
    if (r.status === 'NOT_FOUND') continue;
    if (r.status !== 'SUCCESS') throw new Error(`${label}: ${r.status} ${sent.hash}`);
    const res = r.envelopeJson.tx.tx.ext?.v1?.resources ?? {};
    const sdk = classic ? {} : await server.getTransaction(sent.hash);
    return {
      label,
      hash: sent.hash,
      ledger: r.ledger,
      closedAt: new Date(Number(r.createdAt) * 1000).toISOString(),
      source: src.publicKey(),
      feeCharged: String(r.resultJson.fee_charged),
      resourceFee: String(r.envelopeJson.tx.tx.ext?.v1?.resource_fee ?? 0),
      minResourceFee: String(sim.minResourceFee),
      instructions: res.instructions,
      diskReadBytes: res.disk_read_bytes,
      writeBytes: res.write_bytes,
      value: hexBytes(sdk.returnValue ? scValToNative(sdk.returnValue) : undefined),
      link: `${EXPLORER}/tx/${sent.hash}`,
    };
  }
  throw new Error(`${label}: timeout ${sent.hash}`);
}

// Address-credential authorization: `submitter` pays and submits; `signer` signs its own entry over
// the exact invocation. Returns the recorded entry for `signerAddress` and the others.
export async function recordAuth(submitter, op, signerAddress) {
  const r = await simulate(submitter, op);
  if (!r.ok) throw new Error(`record: ${r.error}`);
  const isSigner = (e) =>
    e.credentials.type !== 'sorobanCredentialsSourceAccount' &&
    Address.fromScAddress(e.credentials.value.address).toString() === signerAddress;
  return { entry: r.auth.find(isSigner), others: r.auth.filter((e) => !isSigner(e)) };
}
export const sign = (entry, kp, untilLedger) => authorizeEntry(entry, kp, untilLedger, PASS);

// ---- Evidence (Prompt 10): one file per run, never overwritten; see evidence-files.mjs.
const EVIDENCE = new URL('./evidence/', import.meta.url).pathname;
export const evidenceRun = (kind) => {
  const w = createRunWriter(EVIDENCE, kind, uniqueRunId(), json);
  return {
    ...w,
    source: sourceProvenance(root),
    path: `contracts/testnet/evidence/${w.file.split('/').pop()}`,
  };
};
export const readEvidence = (file) =>
  JSON.parse(readFileSync(new URL(file, new URL('../../', import.meta.url)), 'utf8'));
export const print = (k, v) => console.log(k, typeof v === 'string' ? v : json(v));
