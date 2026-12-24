import { createHash } from 'node:crypto';
import {
  KeoError,
  canonicalJson,
  parseStrictJson,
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
import { GRANT_OPERATION } from './grants';
import { assertPaymentMayStart, holdForPayment } from './pauses';
import { audit, bigOrNull, num, one, type Db } from './util';

type Raw = Record<string, unknown>;
const COLS = `id, idempotency_key, actor_user_id, operation, network, intent, status, tx_hash, max_time, sends,
  ledger, fee_charged::text as fee_charged, error, error_history, expires_at, signed_at`;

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
  signedAt:
    r.signed_at === null || r.signed_at === undefined
      ? null
      : Math.floor(new Date(r.signed_at as string).getTime() / 1000),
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

const OPERATION_RE = /^[a-z]+(\.[a-z_]+)+$/;
const STRKEY = /^[GC][A-Z2-7]{55}$/;

/**
 * Boundary validation for an intent: strict JSON (no duplicate or colliding keys), a non-empty
 * object, a well-formed operation name, and for the one operation defined here (`grant.send`) its
 * exact shape tied to the request's own amount and asset. Other operations are not invented:
 * they only need an unambiguous, non-empty object until their services define a shape.
 */
function canonicalIntent(p: CreateRequestInput): string {
  if (!OPERATION_RE.test(p.operation)) throw new KeoError('INVALID_TERMS', 'operation name');
  const parsed = parseStrictJson(p.intent);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed))
    throw new KeoError('INVALID_TERMS', 'intent must be a JSON object');
  const o = parsed as Record<string, unknown>;
  if (Object.keys(o).length === 0) throw new KeoError('INVALID_TERMS', 'intent is empty');
  if (p.operation === GRANT_OPERATION) {
    const keys = Object.keys(o).sort().join(',');
    if (
      keys !== 'amount,wallet' ||
      typeof o.wallet !== 'string' ||
      !STRKEY.test(o.wallet) ||
      typeof o.amount !== 'string' ||
      p.amountBase == null ||
      o.amount !== p.amountBase.toString() ||
      !p.assetId
    )
      throw new KeoError('INVALID_TERMS', 'grant intent');
  }
  return canonicalJson(parsed);
}

export interface CreateRequestInput {
  actorUserId: string;
  idempotencyKey: string;
  operation: string;
  network: 'testnet';
  /** Canonical JSON of the intended action (re-canonicalised here so formatting never matters). */
  intent: string;
  collectionId?: string | null;
  /** Settlement asset, when the operation is about an asset but not a collection (grants). */
  assetId?: string | null;
  amountBase?: bigint | null;
  offerDigest?: string | null;
  expiresAtUnix?: number | null;
  demoSessionId?: string | null;
}

/**
 * Idempotent creation. The key is bound to the COMPLETE authoritative context: actor, operation,
 * network, session scope, collection, the collection's asset and frozen terms hash (read from the
 * database, never from the caller), amount, offer and the canonical intent. An identical retry
 * returns the stored request, whatever state it is in, and so never produces a second submission
 * after an uncertain outcome. Any difference is IDEMPOTENCY_CONFLICT. Requests stored before
 * migration 0004 carry no asset, terms, amount or offer and are compared on what they do have.
 */
export async function createRequest(
  db: Db,
  p: CreateRequestInput,
): Promise<{ request: TxRequest; created: boolean }> {
  const canonical = canonicalIntent(p);
  const sha = (t: string) => createHash('sha256').update(t, 'utf8').digest('hex');
  const intentHash = sha(canonical);
  const legacyHash = sha(p.intent);
  if (p.offerDigest != null && !/^[0-9a-f]{64}$/.test(p.offerDigest))
    throw new KeoError('INVALID_TERMS', 'offer digest');
  return db.transaction(async (tx) => {
    let assetId = p.assetId ?? null;
    let termsHash: string | null = null;
    if (p.collectionId) {
      const c = (
        await tx.query<Raw>(
          'select network, asset_id, terms_hash, demo_session_id from collections where id = $1',
          [p.collectionId],
        )
      )[0];
      // A collection of another network or demo session does not exist for this request.
      if (
        !c ||
        c.network !== p.network ||
        (c.demo_session_id ?? null) !== (p.demoSessionId ?? null)
      )
        throw new KeoError('NOT_FOUND');
      if (assetId !== null && assetId !== c.asset_id) throw new KeoError('IDEMPOTENCY_CONFLICT');
      assetId = c.asset_id as string;
      termsHash = (c.terms_hash as string | null) ?? null;
    }
    const amount = p.amountBase == null ? null : toTransport(p.amountBase);
    const ins = await tx.query<Raw>(
      `insert into transaction_requests(idempotency_key, actor_user_id, collection_id, operation, network, intent, intent_hash,
         expires_at, demo_session_id, asset_id, terms_hash, amount_base, offer_digest, context_version)
       values ($1,$2,$3,$4,$5,$6,$7, case when $8::bigint is null then null else to_timestamp($8::bigint) end, $9,$10,$11,$12,$13,2)
       on conflict (actor_user_id, idempotency_key) do nothing returning ${COLS}`,
      [
        p.idempotencyKey,
        p.actorUserId,
        p.collectionId ?? null,
        p.operation,
        p.network,
        canonical,
        intentHash,
        p.expiresAtUnix ?? null,
        p.demoSessionId ?? null,
        assetId,
        termsHash,
        amount,
        p.offerDigest ?? null,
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
      await tx.query<Raw>(
        `select ${COLS}, collection_id, demo_session_id, asset_id, terms_hash, amount_base::text as amount_base,
           offer_digest, intent_hash, context_version from transaction_requests where actor_user_id = $1 and idempotency_key = $2`,
        [p.actorUserId, p.idempotencyKey],
      ),
    );
    const v2 = num(ex.context_version) === 2;
    const same =
      ex.operation === p.operation &&
      ex.network === p.network &&
      (ex.collection_id ?? null) === (p.collectionId ?? null) &&
      (ex.demo_session_id ?? null) === (p.demoSessionId ?? null) &&
      (v2
        ? ex.intent_hash === intentHash &&
          (ex.asset_id ?? null) === assetId &&
          (ex.terms_hash ?? null) === termsHash &&
          (ex.amount_base ?? null) === amount &&
          (ex.offer_digest ?? null) === (p.offerDigest ?? null)
        : ex.intent_hash === legacyHash || ex.intent_hash === intentHash);
    if (!same) throw new KeoError('IDEMPOTENCY_CONFLICT');
    return { request: toReq(ex, null), created: false };
  });
}

async function persist(
  tx: Db,
  before: TxRequest,
  after: TxRequest,
  eventType: string,
  detail: string | null = after.error,
): Promise<void> {
  const final = (TERMINAL as readonly string[]).includes(after.status);
  await tx.query(
    `update transaction_requests set status=$2, tx_hash=$3, envelope=$4, max_time=$5, sends=$6, ledger=$7,
       fee_charged=$8, error=$9, error_history=$10::jsonb,
       signed_at = case when $11::bigint is null then null else to_timestamp($11::bigint) end, updated_at=now() where id=$1`,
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
      after.signedAt,
    ],
  );
  await tx.query(
    'insert into transaction_request_events(request_id, event_type, from_status, to_status, detail) values ($1,$2,$3,$4,$5)',
    [after.id, eventType, before.status, after.status, detail],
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
 * Storing a signed payment is where it counts as submitted, so a paused or closed collection refuses
 * it here. `now` is the caller's clock, read only for that and only once the rows are locked.
 */
export async function applyEvent(
  db: Db,
  id: string,
  event: TxEvent,
  now: () => Date = () => new Date(),
): Promise<TxRequest> {
  return db.transaction(async (tx) => {
    const held = event.type === 'signed' ? await holdForPayment(tx, id) : null;
    const before = await lock(tx, id);
    if (held) await assertPaymentMayStart(tx, held, now);
    const after = applyTxEvent(before, event);
    await persist(tx, before, after, event.type);
    return after;
  });
}

const describe = (e: ReconcileEvidence): string =>
  e.kind === 'found'
    ? `found ledger ${e.ledger} ${e.success ? 'success' : 'failed'}`
    : e.kind === 'not_found'
      ? `not_found latest_close=${e.latestLedgerCloseTime} oldest_close=${e.oldestLedgerCloseTime} observed=${e.observedAt}`
      : `rpc_unavailable`;

export async function reconcileRequest(
  db: Db,
  id: string,
  evidence: ReconcileEvidence,
): Promise<{ request: TxRequest; action: ReconcileAction }> {
  return db.transaction(async (tx) => {
    const before = await lock(tx, id);
    const r = reconcile(before, evidence);
    await persist(
      tx,
      before,
      r.request,
      `reconcile:${evidence.kind}`,
      `${r.action}: ${describe(evidence)}`.slice(0, 300),
    );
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
