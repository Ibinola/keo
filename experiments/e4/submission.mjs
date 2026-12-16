// Sponsor transaction submission and confirmation (Prompt 11 fix). The RPC client is injected so
// the rules are tested offline (test/submission.test.mjs).
//
// Root cause of the Prompt 11 "uncertain" results: SDK 17's Transaction.hash() returns a
// Uint8Array, and Uint8Array.prototype.toString ignores 'hex', giving "192,175,…". Polling that
// string never found the (successful) transactions, and getTransaction errors were swallowed.
// Now: the hash is converted explicitly and validated, the RPC's own hash must match it, polling
// errors are counted and reported, and an uncertain request is reconciled by its hash first. The
// identical envelope is resent only while its time bound is open; nothing is ever signed again.
//
// Prompt 12 fix: a request that was uncertain and is later confirmed used to keep its stale
// "not confirmed after N polls" error next to status 'success'. applyResult now moves the earlier
// error into errorHistory and clears the active one.
//
// LIMITATION: records live in the caller's memory (the experimental sponsor's request store). A
// restart loses them, so this harness must never be used for product traffic. The product store is
// durable and keyed by request and idempotency ids (packages/db `transaction_requests`, D25/D35).
import { TransactionBuilder, scValToNative } from '@stellar/stellar-sdk';

export const HASH_RE = /^[0-9a-f]{64}$/;

/** Transaction hash as 64 lowercase hex characters, whatever byte type the SDK returns. */
export function txHashHex(tx) {
  const raw = tx.hash();
  const h = Buffer.from(raw).toString('hex'); // copies a Uint8Array or Buffer alike
  if (!HASH_RE.test(h)) throw new Error(`invalid transaction hash ${String(h).slice(0, 80)}`);
  return h;
}

const short = (e) =>
  String(e?.message ?? e)
    .split('\n')[0]
    .slice(0, 200);

// Keep every earlier error in errorHistory; `error` is only ever the active one.
function archiveError(rec) {
  if (rec.error) (rec.errorHistory ??= []).push(rec.error);
  rec.error = null;
}

function applyResult(rec, r) {
  rec.ledger = r.ledger;
  if (r.status === 'SUCCESS') {
    archiveError(rec); // a confirmed success has no active error (Prompt 12 fix)
    rec.status = 'success';
    let v = r.returnValue ? scValToNative(r.returnValue) : null;
    if (v instanceof Uint8Array) v = Buffer.from(v).toString('hex');
    rec.value = v;
    rec.feeCharged = String(r.resultXdr.feeCharged);
  } else {
    archiveError(rec);
    rec.status = 'failed';
    rec.error = `transaction ${r.status}`;
  }
  return rec;
}

export function createSubmitter({
  server,
  network,
  polls = 40,
  pollMs = 1500,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
}) {
  async function poll(rec) {
    let errors = 0;
    let lastError = null;
    for (let i = 0; i < polls; i++) {
      await sleep(pollMs);
      let r;
      try {
        r = await server.getTransaction(rec.hash);
      } catch (e) {
        errors += 1;
        lastError = short(e);
        continue;
      }
      if (r.status === 'NOT_FOUND') continue;
      return applyResult(rec, r);
    }
    rec.status = 'uncertain';
    rec.error = `not confirmed after ${polls} polls${errors ? `; ${errors} RPC errors, last: ${lastError}` : ''}`;
    return rec;
  }

  async function transmit(rec) {
    const tx = TransactionBuilder.fromXDR(rec.envelope, network);
    if (txHashHex(tx) !== rec.hash) throw new Error('stored hash does not match the envelope');
    rec.sends = (rec.sends ?? 0) + 1;
    let sent;
    try {
      sent = await server.sendTransaction(tx);
    } catch (e) {
      rec.status = 'uncertain';
      rec.error = `send: ${short(e)}`;
      return rec;
    }
    if (sent.hash && sent.hash !== rec.hash) {
      rec.status = 'uncertain';
      rec.error = `RPC hash ${sent.hash} differs from ${rec.hash}`;
      return rec;
    }
    if (sent.status === 'ERROR') {
      rec.status = 'failed'; // rejected before inclusion
      rec.error = `send error ${sent.errorResult?.result?.type ?? ''}`.trim();
      return rec;
    }
    if (sent.status === 'TRY_AGAIN_LATER') {
      rec.status = 'uncertain';
      rec.error = 'RPC asked to try again later';
      return rec;
    }
    return poll(rec); // PENDING or DUPLICATE
  }

  /** First and only submission of a signed request. A second call is refused. */
  async function send(rec) {
    if (rec.status !== 'submitting' || rec.sends) throw new Error('duplicate submission refused');
    if (!HASH_RE.test(rec.hash ?? '')) throw new Error('refusing to send without a valid hash');
    return transmit(rec);
  }

  /**
   * Reconcile an uncertain request: getTransaction by hash first. Found: final. Not found after
   * the envelope's max time: expired, never included (only then may the user sign anew). Not
   * found within it: resend the identical envelope (same hash, same sequence number).
   */
  async function resolve(rec) {
    if (rec.status !== 'uncertain') return rec;
    const r = await server.getTransaction(rec.hash);
    if (r.status !== 'NOT_FOUND') return applyResult(rec, r);
    if (Number(r.latestLedgerCloseTime) > rec.maxTime) {
      rec.status = 'expired';
      rec.error = 'not included before its time bound';
      return rec;
    }
    return transmit(rec);
  }

  return { send, resolve };
}
