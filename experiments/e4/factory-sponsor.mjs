// Prompt 11: restricted sponsor for factory.accept, factory.revoke and factory.create, signed by
// passkey smart accounts. Extends the E5 sponsor narrowly; Testnet only; the sponsor key stays in
// .local/ (git-ignored) and is a different identity from the treasury (keo-e1).
//
// Two steps, both built by the sponsor:
//   prepare: the client names an operation and an offer id the sponsor already holds. The sponsor
//            builds factory.<op>(offer), simulates it (recording), checks the single expected
//            authorization entry, sets its signature expiry and hands out only that entry.
//   submit:  the client returns that entry with the wallet's signature. The sponsor checks it is
//            the same entry, re-simulates in enforce mode (the smart account's __check_auth runs),
//            applies the operation's fee cap, signs, stores the envelope, submits and polls.
// A request is used once. An uncertain outcome is resolved only by getTransaction or by
// resubmitting the identical envelope until its time bound passes, never by signing again.
import { appendFileSync, mkdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import {
  rpc,
  xdr,
  hash,
  Address,
  TransactionBuilder,
  Operation,
  BASE_FEE,
  scValToNative,
} from '@stellar/stellar-sdk';
import * as P from './factory-policy.mjs';

export const RPC_URL = 'https://soroban-testnet.stellar.org';
export const server = new rpc.Server(RPC_URL);
const LOCAL = new URL('./.local/', import.meta.url);
const TX_TIMEOUT = 60; // seconds: the envelope's max time
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const short = (e) =>
  String(e?.message ?? e)
    .split('\n')[0]
    .slice(0, 300);
export const contractError = (s) => /Error\(Contract, #\d+\)/.exec(String(s))?.[0] ?? null;

/** Latest ledger sequence and its close time (the clock the factory compares offers to). */
export async function ledgerNow() {
  const t = await server.getTransaction('0'.repeat(64));
  return { sequence: t.latestLedger, closeTime: Number(t.latestLedgerCloseTime) };
}
export async function wasmHashOf(contractId) {
  const w = await server.getContractWasmByContractId(contractId);
  return Buffer.from(hash(Buffer.from(w))).toString('hex');
}

async function buildTx(kp, op) {
  const src = await server.getAccount(kp.publicKey());
  return new TransactionBuilder(src, { fee: BASE_FEE, networkPassphrase: P.FACTORY_LIMITS.network })
    .addOperation(op)
    .setTimeout(TX_TIMEOUT)
    .build();
}

/** Read-only simulation of factory.<op>(offer), optionally with explicit auth entries (enforce). */
export async function simulateCall(kp, fn, offer, auth) {
  const call = new xdr.InvokeContractArgs({
    contractAddress: new Address(P.FACTORY_LIMITS.factory).toScAddress(),
    functionName: fn,
    args: [P.offerScVal(offer)],
  });
  const tx = await buildTx(
    kp,
    Operation.invokeHostFunction({ func: P.hostFunction(call), auth: auth ?? [] }),
  );
  const sim = await server.simulateTransaction(tx, undefined, auth ? 'enforce' : undefined);
  if (rpc.Api.isSimulationError(sim))
    return { ok: false, error: contractError(sim.error) ?? short(sim.error) };
  return {
    ok: true,
    value: sim.result?.retval ? scValToNative(sim.result.retval) : undefined,
    auth: sim.result?.auth ?? [],
    minResourceFee: sim.minResourceFee,
  };
}

export function createFactorySponsor(kp, { limits = P.FACTORY_LIMITS } = {}) {
  mkdirSync(LOCAL, { recursive: true });
  const offers = new Map(); // offer id -> offer (sponsor-held; clients name only the id)
  const requests = new Map(); // request id -> record
  const accountCode = new Map();
  const log = (rec) =>
    appendFileSync(
      new URL('factory-log.jsonl', LOCAL),
      JSON.stringify({ at: new Date().toISOString(), ...rec }) + '\n',
    );

  // Abuse controls as in E5: per-IP rate, per-signer daily count, global daily budget.
  const windows = { ip: new Map(), signer: new Map(), global: [] };
  const allow = (map, key, max, ms) => {
    const list = (map.get(key) ?? []).filter((t) => Date.now() - t < ms);
    if (list.length >= max) return false;
    list.push(Date.now());
    map.set(key, list);
    return true;
  };
  const limited = (ip, signer) => {
    if (!allow(windows.ip, ip, 10, 60_000)) return 'rate limited';
    if (!allow(windows.signer, signer, 10, 86_400_000)) return 'daily account limit';
    windows.global = windows.global.filter((t) => Date.now() - t < 86_400_000);
    if (windows.global.length >= 50) return 'daily sponsor budget used';
    windows.global.push(Date.now());
    return null;
  };

  async function requireApprovedAccount(address) {
    if (!accountCode.has(address)) accountCode.set(address, await wasmHashOf(address));
    if (accountCode.get(address) !== limits.accountWasmHash)
      throw new P.Rejected(`${address} is not an approved smart account`);
  }

  function registerOffer(id, offer, now) {
    if (offers.has(id)) throw new Error(`offer ${id} exists`);
    P.checkOffer(offer, now, limits);
    offers.set(id, offer);
  }

  async function prepare({ op, offerId }) {
    try {
      if (!Object.hasOwn(limits.ops, op)) throw new P.Rejected(`operation ${op} is not sponsored`);
      const offer = offers.get(offerId);
      if (!offer) throw new P.Rejected('unknown offer');
      const now = await ledgerNow();
      P.checkOffer(offer, now.closeTime, limits);
      await requireApprovedAccount(offer.organizer);
      await requireApprovedAccount(offer.recipient);
      const call = P.factoryCall(op, offer, limits);
      const sim = await simulateCall(kp, op, offer);
      if (!sim.ok) throw new P.Rejected(`simulation failed: ${sim.error}`);
      const { entry, signer, nonce, expiration } = P.checkRecordedAuth(
        op,
        offer,
        call,
        sim.auth,
        now.sequence,
        limits,
      );
      const id = randomBytes(16).toString('hex');
      const rec = {
        id,
        op,
        offerId,
        signer,
        nonce,
        expiration,
        call: call.toXDR('base64'),
        entry: entry.toXDR('base64'),
        status: 'prepared',
        preparedAtLedger: now.sequence,
      };
      requests.set(id, rec);
      log({ event: 'prepared', id, op, offerId, signer, expiration });
      return { ok: true, requestId: id, op, signer, expiration, entry: rec.entry };
    } catch (e) {
      if (!(e instanceof P.Rejected)) throw e;
      log({ event: 'refused', op, offerId, reason: e.message });
      return { ok: false, errorCode: 'POLICY_REJECTED', error: e.message };
    }
  }

  // Envelope submission with D25-style durability: the signed envelope and hash are recorded
  // before sending, so a timeout is resolved by getTransaction, not by signing a new transaction.
  async function sendAndPoll(rec) {
    const tx = TransactionBuilder.fromXDR(rec.envelope, limits.network);
    let sent;
    try {
      sent = await server.sendTransaction(tx);
    } catch (e) {
      rec.status = 'uncertain';
      rec.error = short(e);
      return rec;
    }
    if (sent.status === 'ERROR') {
      rec.status = 'failed';
      rec.error = `send error ${sent.errorResult?.result?.type ?? ''}`.trim();
      return rec;
    }
    for (let i = 0; i < 40; i++) {
      await sleep(1500);
      const r = await server.getTransaction(rec.hash).catch(() => null);
      if (!r || r.status === 'NOT_FOUND') continue;
      if (r.status === 'SUCCESS') {
        rec.status = 'success';
        rec.ledger = r.ledger;
        rec.value = r.returnValue ? scValToNative(r.returnValue) : null;
        if (Buffer.isBuffer(rec.value) || rec.value instanceof Uint8Array)
          rec.value = Buffer.from(rec.value).toString('hex');
        rec.feeCharged = String(r.resultXdr.feeCharged);
      } else {
        rec.status = 'failed';
        rec.ledger = r.ledger;
        rec.error = `transaction ${r.status}`;
      }
      return rec;
    }
    rec.status = 'uncertain';
    rec.error = 'not confirmed within 60 s';
    return rec;
  }

  async function submit({ requestId, signedEntry }, ip = 'local') {
    const rec = requests.get(requestId);
    if (!rec) return { ok: false, errorCode: 'POLICY_REJECTED', error: 'unknown request' };
    if (rec.status !== 'prepared')
      return { ok: rec.status === 'success', replay: true, ...publicOutcome(rec) };
    const why = limited(ip, rec.signer);
    if (why) return { ok: false, errorCode: 'RATE_LIMITED', error: why };
    rec.status = 'checking'; // single use from here on
    try {
      const now = await ledgerNow();
      const signed = P.checkSignedEntry(rec.entry, signedEntry, now.sequence);
      const call = xdr.InvokeContractArgs.fromXDR(rec.call, 'base64');
      const tx = await buildTx(
        kp,
        Operation.invokeHostFunction({ func: P.hostFunction(call), auth: [signed] }),
      );
      const sim = await server.simulateTransaction(tx, undefined, 'enforce');
      if (rpc.Api.isSimulationError(sim))
        throw new P.Rejected(
          `enforce simulation failed: ${contractError(sim.error) ?? short(sim.error)}`,
        );
      const assembled = rpc.assembleTransaction(tx, sim).build();
      const opAuth = assembled.operations[0].auth ?? [];
      if (opAuth.length !== 1 || opAuth[0].toXDR('base64') !== signed.toXDR('base64'))
        throw new P.Rejected('simulation changed authorization');
      P.checkFee(rec.op, assembled.fee, limits);
      assembled.sign(kp);
      Object.assign(rec, {
        status: 'submitting',
        signedEntry: signed.toXDR('base64'),
        envelope: assembled.toXDR(),
        hash: assembled.hash().toString('hex'),
        maxTime: Number(assembled.timeBounds.maxTime),
        maxFee: assembled.fee,
        minResourceFee: String(sim.minResourceFee),
        instructions: Number(sim.transactionData.build().resources?.instructions ?? 0) || null,
      });
      log({ event: 'submitting', id: rec.id, op: rec.op, hash: rec.hash, maxFee: rec.maxFee });
    } catch (e) {
      if (!(e instanceof P.Rejected)) {
        rec.status = 'prepared'; // infrastructure error before anything was sent: retry allowed
        throw e;
      }
      rec.status = 'refused';
      rec.error = e.message;
      log({ event: 'refused', id: rec.id, op: rec.op, reason: e.message });
      return { ok: false, errorCode: 'POLICY_REJECTED', error: e.message };
    }
    await sendAndPoll(rec);
    log({ event: rec.status, id: rec.id, op: rec.op, hash: rec.hash, ledger: rec.ledger });
    return { ok: rec.status === 'success', ...publicOutcome(rec) };
  }

  /** Resolve an uncertain request: confirm by hash, or resend the identical envelope in time. */
  async function resolve(requestId) {
    const rec = requests.get(requestId);
    if (!rec || rec.status !== 'uncertain') return rec ? publicOutcome(rec) : null;
    const r = await server.getTransaction(rec.hash);
    if (r.status !== 'NOT_FOUND') {
      rec.status = r.status === 'SUCCESS' ? 'success' : 'failed';
      rec.ledger = r.ledger;
      if (r.status === 'SUCCESS') rec.feeCharged = String(r.resultXdr.feeCharged);
    } else if (Number(r.latestLedgerCloseTime) > rec.maxTime) {
      rec.status = 'expired'; // provably never included; a fresh signature is needed
    } else await sendAndPoll(rec);
    log({ event: `resolved-${rec.status}`, id: rec.id, hash: rec.hash });
    return publicOutcome(rec);
  }

  function abandon(requestId, reason) {
    const rec = requests.get(requestId);
    if (!rec || rec.status !== 'prepared') return false;
    rec.status = 'abandoned';
    rec.error = String(reason).slice(0, 200);
    log({ event: 'abandoned', id: rec.id, op: rec.op, reason: rec.error });
    return true;
  }

  const publicOutcome = (rec) => ({
    requestId: rec.id,
    op: rec.op,
    offerId: rec.offerId,
    signer: rec.signer,
    status: rec.status,
    hash: rec.hash ?? null,
    ledger: rec.ledger ?? null,
    feeCharged: rec.feeCharged ?? null,
    maxFee: rec.maxFee ?? null,
    minResourceFee: rec.minResourceFee ?? null,
    instructions: rec.instructions ?? null,
    value: rec.value ?? null,
    error: rec.error ?? null,
  });

  return {
    registerOffer,
    prepare,
    submit,
    resolve,
    abandon,
    request: (id) => requests.get(id),
    offer: (id) => offers.get(id),
  };
}
