import { createHash } from 'node:crypto';
import {
  KeoError,
  applyTxEvent,
  reconcile,
  recordResend,
  toTransport,
  TERMINAL,
  type ReconcileAction,
  type ReconcileEvidence,
  type TxEvent,
  type TxRequest,
  type TxStatus,
} from '@keo/shared';
import { audit, bigOrNull, num, one, type Db } from './util';

type Raw = Record<string, unknown>;
const COLS = `id, idempotency_key, actor_user_id, operation, network, intent, status, tx_hash, max_time, sends,
  ledger, fee_charged::text as fee_charged, error, error_history, expires_at`;

const toReq = (r: Raw, envelope: string | null): TxRequest => ({
  id: r.id as string,
  idempotencyKey: r.idempotency_key as string,
  actor: r.actor_user_id as string,
  operation: r.operation as string,
  network: r.network as string,
  intent: r.intent as string,
  status: r.status as TxStatus,
  hash: (r.tx_hash as string | null) ?? null,
  envelope,
  maxTime: r.max_time === null ? null : num(r.max_time),
  sends: num(r.sends),
  ledger: r.ledger === null ? null : num(r.ledger),
  feeCharged: bigOrNull(r.fee_charged),
  error: (r.error as string | null) ?? null,
  errorHistory: (typeof r.error_history === 'string'
    ? JSON.parse(r.error_history)
    : r.error_history) as string[],
  expiresAt: r.expires_at ? Math.floor(new Date(r.expires_at as string).getTime() / 1000) : null,
});

/** Customer-facing read: never includes the signed envelope. */
export async function getRequest(db: Db, id: string): Promise<TxRequest> {
  return toReq(
    one(await db.query<Raw>(`select ${COLS} from transaction_requests where id = $1`, [id])),
    null,
  );
}

/** Server-side submission worker read: includes the restricted envelope. */
export async function getRequestForSubmission(db: Db, id: string): Promise<TxRequest> {
  const r = one(
    await db.query<Raw>(`select ${COLS}, envelope from transaction_requests where id = $1`, [id]),
  );
  return toReq(r, (r.envelope as string | null) ?? null);
}

/** Requests that may still reach the network: what a restarted worker reconciles first. */
export async function listUnsettled(db: Db): Promise<TxRequest[]> {
  const rows = await db.query<Raw>(
    `select ${COLS} from transaction_requests where status in ('submitting','submitted','uncertain') order by created_at`,
  );
  return rows.map((r) => toReq(r, null));
}

/**
 * Idempotent creation. The same actor and key with the same intent returns the original request;
 * the same key with a different intent is refused, never silently merged.
 */
export async function createRequest(
  db: Db,
  p: {
    actorUserId: string;
    idempotencyKey: string;
    operation: string;
    network: 'testnet';
    intent: string;
    collectionId?: string | null;
    expiresAtUnix?: number | null;
    demoSessionId?: string | null;
  },
): Promise<{ request: TxRequest; created: boolean }> {
  const intentHash = createHash('sha256').update(p.intent, 'utf8').digest('hex');
  return db.transaction(async (tx) => {
    const ins = await tx.query<Raw>(
      `insert into transaction_requests(idempotency_key, actor_user_id, collection_id, operation, network, intent, intent_hash, expires_at, demo_session_id)
       values ($1,$2,$3,$4,$5,$6,$7, case when $8::bigint is null then null else to_timestamp($8::bigint) end, $9)
       on conflict (actor_user_id, idempotency_key) do nothing returning ${COLS}`,
      [
        p.idempotencyKey,
        p.actorUserId,
        p.collectionId ?? null,
        p.operation,
        p.network,
        p.intent,
        intentHash,
        p.expiresAtUnix ?? null,
        p.demoSessionId ?? null,
      ],
    );
    if (ins[0]) {
      await tx.query(
        `insert into transaction_request_events(request_id, event_type, from_status, to_status) values ($1,'created','none','prepared')`,
        [ins[0].id],
      );
      return { request: toReq(ins[0], null), created: true };
    }
    const ex = one(
      await tx.query<Raw & { intent_hash: string }>(
        `select ${COLS}, intent_hash from transaction_requests where actor_user_id = $1 and idempotency_key = $2`,
        [p.actorUserId, p.idempotencyKey],
      ),
    );
    if (ex.intent_hash !== intentHash) throw new KeoError('IDEMPOTENCY_CONFLICT');
    return { request: toReq(ex, null), created: false };
  });
}

async function persist(
  tx: Db,
  before: TxRequest,
  after: TxRequest,
  eventType: string,
): Promise<void> {
  const final = (TERMINAL as readonly string[]).includes(after.status);
  await tx.query(
    `update transaction_requests set status=$2, tx_hash=$3, envelope=$4, max_time=$5, sends=$6, ledger=$7,
       fee_charged=$8, error=$9, error_history=$10::jsonb, updated_at=now() where id=$1`,
    [
      after.id,
      after.status,
      after.hash,
      // The envelope is only kept while a safe identical retry may still be needed.
      final ? null : after.envelope,
      after.maxTime,
      after.sends,
      after.ledger,
      after.feeCharged === null ? null : toTransport(after.feeCharged),
      after.error,
      JSON.stringify(after.errorHistory),
    ],
  );
  await tx.query(
    'insert into transaction_request_events(request_id, event_type, from_status, to_status, detail) values ($1,$2,$3,$4,$5)',
    [after.id, eventType, before.status, after.status, after.error],
  );
  if (before.status !== after.status)
    await audit(tx, {
      actorUserId: after.actor,
      action: `tx.${after.status}`,
      subjectType: 'transaction_request',
      subjectId: after.id,
      details: { operation: after.operation },
    });
}

async function lock(tx: Db, id: string): Promise<TxRequest> {
  const r = one(
    await tx.query<Raw>(
      `select ${COLS}, envelope from transaction_requests where id = $1 for update`,
      [id],
    ),
  );
  return toReq(r, (r.envelope as string | null) ?? null);
}

/**
 * Applies one event under a row lock. Concurrent callers serialise, so the single permitted
 * `send_started` can succeed only once, across requests and restarts: the loser gets TRANSACTION_STATE.
 */
export async function applyEvent(db: Db, id: string, event: TxEvent): Promise<TxRequest> {
  return db.transaction(async (tx) => {
    const before = await lock(tx, id);
    const after = applyTxEvent(before, event);
    await persist(tx, before, after, event.type);
    return after;
  });
}

export async function reconcileRequest(
  db: Db,
  id: string,
  evidence: ReconcileEvidence,
): Promise<{ request: TxRequest; action: ReconcileAction }> {
  return db.transaction(async (tx) => {
    const before = await lock(tx, id);
    const r = reconcile(before, evidence);
    await persist(tx, before, r.request, `reconcile:${evidence.kind}`);
    return r;
  });
}

/** Records one resend of the identical, already-signed envelope (still inside its time bound). */
export async function markResend(db: Db, id: string): Promise<TxRequest> {
  return db.transaction(async (tx) => {
    const before = await lock(tx, id);
    const after = recordResend(before);
    await persist(tx, before, after, 'resend_identical');
    return after;
  });
}

export async function history(db: Db, id: string) {
  return db.query<{
    event_type: string;
    from_status: string;
    to_status: string;
    detail: string | null;
  }>(
    'select event_type, from_status, to_status, detail from transaction_request_events where request_id = $1 order by id',
    [id],
  );
}
