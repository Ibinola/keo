// Durable transaction request state machine (D25, D35), pure. Persistence lives in @keo/db.
// Rules: a timeout or unavailable RPC history is never proof of failure; an uncertain request is
// reconciled by its existing hash before any replacement is allowed; the identical envelope is
// resent only inside its time bound; nothing is signed twice for one request.
import { KeoError } from './errors';

export const TX_STATUSES = [
  'prepared',
  'awaiting_authorization',
  'submitting',
  'submitted',
  'uncertain',
  'confirmed',
  'failed',
  'expired',
  'cancelled',
] as const;
export type TxStatus = (typeof TX_STATUSES)[number];

export const TERMINAL: readonly TxStatus[] = ['confirmed', 'failed', 'expired', 'cancelled'];
export const HASH_RE = /^[0-9a-f]{64}$/;

export interface TxRequest {
  id: string;
  /** Unique per actor and operation; a repeat with identical intent returns the same request. */
  idempotencyKey: string;
  actor: string;
  operation: string;
  network: string;
  /** Canonical JSON of the intended action. */
  intent: string;
  status: TxStatus;
  hash: string | null;
  /** Signed envelope XDR: restricted server-side data kept only to allow a safe identical retry. */
  envelope: string | null;
  /** Latest unix time (ledger close time) the envelope can be included. */
  maxTime: number | null;
  /** Unix time the envelope was signed: no earlier ledger can contain this transaction. */
  signedAt: number | null;
  sends: number;
  ledger: number | null;
  feeCharged: bigint | null;
  /** The active error only. A confirmed request never has one. */
  error: string | null;
  errorHistory: string[];
  expiresAt: number | null;
}

export type TxEvent =
  | { type: 'request_authorization' }
  | { type: 'signed'; envelope: string; hash: string; maxTime: number; at: number }
  | { type: 'send_started' }
  | { type: 'send_accepted' } // RPC PENDING or DUPLICATE
  | { type: 'send_rejected'; error: string } // RPC refused before inclusion
  | { type: 'send_unknown'; error: string } // timeout, TRY_AGAIN_LATER, hash mismatch
  | { type: 'poll_timeout'; error: string }
  | { type: 'reconciled'; evidence: ReconcileEvidence }
  | { type: 'cancel' }
  | { type: 'expire' };

export type ReconcileEvidence =
  | { kind: 'found'; success: boolean; ledger: number; feeCharged: bigint }
  | {
      kind: 'not_found';
      /** Close time of the newest ledger the answering node had ingested. */
      latestLedgerCloseTime: number;
      /** Close time of the OLDEST ledger it still retains; null when unknown. */
      oldestLedgerCloseTime: number | null;
      /** Wall-clock unix time the answer was received (detects a lagging node). */
      observedAt: number;
    }
  | { kind: 'rpc_unavailable'; error: string };

/**
 * A node's NOT_FOUND proves non-inclusion only when ALL of these hold:
 *  1. the node has ingested a ledger closing AFTER maxTime (nothing later can include it), and
 *     ledgers are ingested in order, so every earlier ledger was searched;
 *  2. its retained history reaches back to before the transaction was signed (minus a margin for
 *     clock skew), so an included-then-pruned transaction cannot hide behind retention;
 *  3. the evidence is coherent (oldest <= latest).
 * Anything less leaves the request uncertain. Retention gaps, outages, lagging nodes and missing
 * fields are never treated as expiry.
 */
export const RETENTION_MARGIN_SECONDS = 300;

export type NotFoundVerdict =
  | { verdict: 'expired' }
  | { verdict: 'still_possible'; laggingNode: boolean }
  | { verdict: 'insufficient'; reason: string };

export function judgeNotFound(
  r: Pick<TxRequest, 'maxTime' | 'signedAt'>,
  ev: Extract<ReconcileEvidence, { kind: 'not_found' }>,
): NotFoundVerdict {
  const ok = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0;
  if (!ok(ev.latestLedgerCloseTime) || !ok(ev.observedAt))
    return { verdict: 'insufficient', reason: 'node answer is incomplete' };
  if (r.maxTime === null || !ok(r.maxTime))
    return { verdict: 'insufficient', reason: 'the transaction has no time bound' };
  if (ev.latestLedgerCloseTime <= r.maxTime)
    // The node has not reached the time bound. If real time has passed it, the node is lagging.
    return { verdict: 'still_possible', laggingNode: ev.observedAt > r.maxTime };
  if (!ok(ev.oldestLedgerCloseTime) || ev.oldestLedgerCloseTime > ev.latestLedgerCloseTime)
    return { verdict: 'insufficient', reason: 'retained history is unknown' };
  if (!ok(r.signedAt)) return { verdict: 'insufficient', reason: 'signing time is unknown' };
  if (ev.oldestLedgerCloseTime > r.signedAt - RETENTION_MARGIN_SECONDS)
    return {
      verdict: 'insufficient',
      reason: 'history no longer reaches back to the signing time',
    };
  return { verdict: 'expired' };
}

export type ReconcileAction = 'none' | 'wait' | 'resend_identical';

const bad = (r: TxRequest, e: TxEvent): never => {
  throw new KeoError('TRANSACTION_STATE', `${r.status} + ${e.type}`);
};

function withError(r: TxRequest, status: TxStatus, error: string): TxRequest {
  return {
    ...r,
    status,
    error: error.slice(0, 300),
    errorHistory: r.error ? [...r.errorHistory, r.error] : r.errorHistory,
  };
}
function clearError(r: TxRequest): TxRequest {
  return {
    ...r,
    error: null,
    errorHistory: r.error ? [...r.errorHistory, r.error] : r.errorHistory,
  };
}

export function newTxRequest(
  p: Pick<TxRequest, 'id' | 'idempotencyKey' | 'actor' | 'operation' | 'network' | 'intent'> & {
    expiresAt?: number | null;
  },
): TxRequest {
  return {
    ...p,
    status: 'prepared',
    hash: null,
    envelope: null,
    maxTime: null,
    signedAt: null,
    sends: 0,
    ledger: null,
    feeCharged: null,
    error: null,
    errorHistory: [],
    expiresAt: p.expiresAt ?? null,
  };
}

export function applyTxEvent(r: TxRequest, e: TxEvent): TxRequest {
  switch (e.type) {
    case 'request_authorization':
      return r.status === 'prepared' ? { ...r, status: 'awaiting_authorization' } : bad(r, e);
    case 'signed':
      if (r.status !== 'awaiting_authorization') return bad(r, e);
      if (!HASH_RE.test(e.hash)) throw new KeoError('TRANSACTION_INVALID_HASH');
      if (
        !Number.isSafeInteger(e.maxTime) ||
        e.maxTime <= 0 ||
        !Number.isSafeInteger(e.at) ||
        e.at <= 0 ||
        e.maxTime < e.at
      )
        throw new KeoError('TRANSACTION_STATE', 'time bound');
      return {
        ...r,
        status: 'submitting',
        envelope: e.envelope,
        hash: e.hash,
        maxTime: e.maxTime,
        signedAt: e.at,
      };
    case 'send_started':
      // The single first submission. A second one is refused: retries go through reconcile.
      if (r.status !== 'submitting' || r.sends > 0) return bad(r, e);
      return { ...r, sends: 1 };
    case 'send_accepted':
      return r.status === 'submitting' ? { ...r, status: 'submitted' } : bad(r, e);
    case 'send_rejected':
      return r.status === 'submitting' ? withError(r, 'failed', e.error) : bad(r, e);
    case 'send_unknown':
      return r.status === 'submitting' || r.status === 'submitted'
        ? withError(r, 'uncertain', e.error)
        : bad(r, e);
    case 'poll_timeout':
      return r.status === 'submitted' ? withError(r, 'uncertain', e.error) : bad(r, e);
    case 'reconciled':
      return reconcile(r, e.evidence).request;
    case 'cancel':
      // Cancelling is only safe before anything was signed or sent.
      return r.status === 'prepared' || r.status === 'awaiting_authorization'
        ? { ...r, status: 'cancelled' }
        : bad(r, e);
    case 'expire':
      return r.status === 'prepared' || r.status === 'awaiting_authorization'
        ? { ...r, status: 'expired' }
        : bad(r, e);
  }
}

/** Decide from chain evidence. Only `found` and `not_found` after maxTime are conclusive. */
export function reconcile(
  r: TxRequest,
  ev: ReconcileEvidence,
): { request: TxRequest; action: ReconcileAction } {
  if (!['submitting', 'submitted', 'uncertain'].includes(r.status))
    throw new KeoError('TRANSACTION_STATE', `reconcile from ${r.status}`);
  if (!r.hash || !HASH_RE.test(r.hash)) throw new KeoError('TRANSACTION_INVALID_HASH');
  switch (ev.kind) {
    case 'found':
      if (!Number.isSafeInteger(ev.ledger) || ev.ledger <= 0 || ev.feeCharged < 0n)
        throw new KeoError('TRANSACTION_STATE', 'inclusion evidence');
      return ev.success
        ? {
            request: {
              ...clearError(r),
              status: 'confirmed',
              ledger: ev.ledger,
              feeCharged: ev.feeCharged,
            },
            action: 'none',
          }
        : {
            request: {
              ...withError(r, 'failed', 'transaction failed on-chain'),
              ledger: ev.ledger,
              feeCharged: ev.feeCharged,
            },
            action: 'none',
          };
    case 'rpc_unavailable': // never proof of failure
      return { request: withError(r, 'uncertain', `rpc unavailable: ${ev.error}`), action: 'wait' };
    case 'not_found': {
      const j = judgeNotFound(r, ev);
      if (j.verdict === 'expired')
        return {
          request: withError(r, 'expired', 'not included before its time bound'),
          action: 'none',
        };
      if (j.verdict === 'insufficient')
        return {
          request: withError(r, 'uncertain', `cannot confirm non-inclusion: ${j.reason}`),
          action: 'wait',
        };
      // Time bound not yet reached by the node. The identical envelope may be resent only while
      // real time is also inside the bound; a lagging node means wait and ask another.
      return j.laggingNode
        ? { request: withError(r, 'uncertain', 'node is behind the time bound'), action: 'wait' }
        : { request: { ...r, status: 'uncertain' }, action: 'resend_identical' };
    }
  }
}

/** Record one resend of the identical envelope (inside its time bound only). */
export function recordResend(r: TxRequest): TxRequest {
  if (r.status !== 'uncertain' || !r.envelope || !r.hash)
    throw new KeoError('TRANSACTION_STATE', 'resend');
  return { ...r, status: 'submitted', sends: r.sends + 1 };
}

/**
 * May the user be asked to sign a replacement action? Never while the first attempt could still
 * land (submitting, submitted, uncertain) and never after it confirmed.
 */
/** Only a provably final failure frees a reserved treasury grant; uncertain never does. */
export const releasesReservation = (status: TxStatus): boolean =>
  status === 'failed' || status === 'expired' || status === 'cancelled';

export function mayReplace(r: TxRequest): boolean {
  if (r.status === 'uncertain' || r.status === 'submitting' || r.status === 'submitted')
    return false;
  return r.status === 'failed' || r.status === 'expired' || r.status === 'cancelled';
}
