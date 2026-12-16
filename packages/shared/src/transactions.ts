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
  /** Latest unix time the envelope can be included. */
  maxTime: number | null;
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
  | { type: 'signed'; envelope: string; hash: string; maxTime: number }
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
  | { kind: 'not_found'; latestLedgerCloseTime: number }
  | { kind: 'rpc_unavailable'; error: string };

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
      return { ...r, status: 'submitting', envelope: e.envelope, hash: e.hash, maxTime: e.maxTime };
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
    case 'not_found':
      if (r.maxTime !== null && ev.latestLedgerCloseTime > r.maxTime)
        return {
          request: withError(r, 'expired', 'not included before its time bound'),
          action: 'none',
        };
      return { request: { ...r, status: 'uncertain' }, action: 'resend_identical' };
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
export function mayReplace(r: TxRequest): boolean {
  if (r.status === 'uncertain' || r.status === 'submitting' || r.status === 'submitted')
    return false;
  return r.status === 'failed' || r.status === 'expired' || r.status === 'cancelled';
}
