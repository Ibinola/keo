import { KeoError, toTransport } from '@keo/shared';
import { audit, type Db } from './util';
import { creditAttempts } from './contributions';

export interface IndexedEvent {
  eventId: string;
  name: 'transfer' | 'released';
  potAddress: string;
  tokenContractId: string;
  asset: string;
  muxedId: bigint | null;
  amountBase: bigint;
  ledger: number;
  txHash: string;
  closedAt: string;
  /** Transfers: the sending address, used only to match Keo's own payment (never an identity). */
  fromAddress?: string | null;
}

/** A factory `created` event: a pot the approved factory deployed. */
export interface FactoryCreatedEvent {
  eventId: string;
  factory: string;
  pot: string;
  organizer: string;
  recipient: string;
  ledger: number;
  txHash: string;
  closedAt: string;
}

export interface Checkpoint {
  lastLedger: number;
  /** The id of the last stored event of that ledger. Opaque: only ever compared for equality. */
  lastEventId: string | null;
  /**
   * The RPC continuation cursor returned with the last covering page (D51). Distinct from the
   * last event id. Undefined in a caller's expectation means "not compared" (legacy callers).
   */
  rpcCursor?: string | null;
}

const same = (a: Checkpoint | null, b: Checkpoint | null): boolean =>
  a === null || b === null
    ? a === b
    : a.lastLedger === b.lastLedger &&
      a.lastEventId === b.lastEventId &&
      (b.rpcCursor === undefined || (a.rpcCursor ?? null) === b.rpcCursor);

export interface CommitResult {
  inserted: number;
  duplicates: number;
  /**
   * advanced: the checkpoint, cursor or coverage moved; unchanged: events stored but nothing proved
   * forward progress; stalled: the RPC returned the cursor it was given and no events.
   */
  outcome: 'advanced' | 'unchanged' | 'stalled';
  /** Contribution attempts credited by this page (derived state, same transaction). */
  credited: number;
}

interface StoredCursor {
  lastLedger: number;
  lastEventId: string | null;
  rpcCursor: string | null;
  coveredLedger: number | null;
}

async function insertEvents(
  tx: Db,
  network: 'testnet',
  events: readonly IndexedEvent[],
): Promise<{ inserted: number; finalInserted: boolean }> {
  let inserted = 0;
  let finalInserted = false;
  for (const [i, e] of events.entries()) {
    const col = await tx.query<{ id: string }>(
      'select id from collections where network = $1 and pot_address = $2',
      [network, e.potAddress],
    );
    const r = await tx.query(
      `insert into chain_events(network, event_id, collection_id, pot_address, name, token_contract_id, asset,
         muxed_id, amount, ledger, tx_hash, closed_at, from_address)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) on conflict (network, event_id) do nothing returning id`,
      [
        network,
        e.eventId,
        col[0]?.id ?? null,
        e.potAddress,
        e.name,
        e.tokenContractId,
        e.asset,
        e.muxedId === null ? null : e.muxedId.toString(),
        toTransport(e.amountBase),
        e.ledger,
        e.txHash,
        e.closedAt,
        e.fromAddress ?? null,
      ],
    );
    inserted += r.length;
    if (i === events.length - 1) finalInserted = r.length === 1;
  }
  return { inserted, finalInserted };
}

async function insertCreated(
  tx: Db,
  network: 'testnet',
  created: readonly FactoryCreatedEvent[],
): Promise<void> {
  for (const c of created)
    await tx.query(
      `insert into factory_pots(network, pot_address, factory_address, event_id, organizer, recipient, ledger, tx_hash, closed_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict do nothing`,
      [
        network,
        c.pot,
        c.factory,
        c.eventId,
        c.organizer,
        c.recipient,
        c.ledger,
        c.txHash,
        c.closedAt,
      ],
    );
}

/**
 * One database transaction per page (D25, D41, D51): raw events, derived credits and the checkpoint
 * commit together or not at all.
 *
 * Checkpoint progression is a compare-and-set chain, because Stellar RPC cursors are opaque and
 * are never ordered by comparing their text:
 *  - `expectedPrevious` must equal the stored checkpoint (null for the first page). A stale or
 *    concurrent worker, or a replay of an already-committed page, fails with CURSOR_CONFLICT and
 *    stores nothing (the transaction rolls back, events included).
 *  - the ledger never decreases (a database trigger enforces this too);
 *  - a newly stored event is NOT evidence of forward progress. Events from a ledger below the
 *    checkpoint are historical and are refused here (use `backfillEvents`, which never touches any
 *    checkpoint). A page COVERS the stream only when it provably continues from the stored state:
 *    `requestedCursor` (the cursor the adapter actually sent) equals the stored RPC continuation
 *    (or, for rows written before migration 0008, the stored event id), or the adapter polled by
 *    ledger from the checkpoint ledger itself (`requestedStartLedger`). Without that evidence the
 *    events are stored and the checkpoint is retained ('unchanged');
 *  - only a covering page stores the RPC's continuation (`rpcCursor`) and coverage
 *    (`coveredLedger`, the ledger the RPC scanned through); the continuation is kept apart from
 *    the last event id, because the two differ;
 *  - an empty page cannot reposition inside a ledger; a position is never dropped to null; a page
 *    that returns the cursor it was given and no events is 'stalled' and changes nothing.
 * LIMIT (adapter guarantee): the database cannot order opaque RPC cursors; the adapter must pass
 * the stored continuation to getEvents unchanged and report it here as `requestedCursor`.
 */
export async function commitEventPage(
  db: Db,
  p: {
    network: 'testnet';
    stream: string;
    events: readonly IndexedEvent[];
    expectedPrevious: Checkpoint | null;
    /** The cursor the adapter sent to the RPC for this page (null when it polled by ledger). */
    requestedCursor?: string | null;
    /** The start ledger the adapter sent (only when it polled by ledger, without a cursor). */
    requestedStartLedger?: number | null;
    lastLedger: number;
    lastEventId: string | null;
    /** The RPC continuation cursor returned with this page. */
    rpcCursor?: string | null;
    /** Ledger the RPC provably scanned through for this page (a non-full page). */
    coveredLedger?: number | null;
    /** Factory creation events on the same page (stored in factory_pots). */
    created?: readonly FactoryCreatedEvent[];
  },
): Promise<CommitResult> {
  const next = { lastLedger: p.lastLedger, lastEventId: p.lastEventId };
  if (!Number.isSafeInteger(next.lastLedger) || next.lastLedger < 0)
    throw new KeoError('CURSOR_CONFLICT', 'checkpoint ledger');
  if (next.lastEventId !== null && (next.lastEventId.length === 0 || next.lastEventId.length > 200))
    throw new KeoError('CURSOR_CONFLICT', 'checkpoint position');
  const rpcCursor = p.rpcCursor ?? null;
  if (rpcCursor !== null && (rpcCursor.length === 0 || rpcCursor.length > 200))
    throw new KeoError('CURSOR_CONFLICT', 'continuation cursor');
  const covered = p.coveredLedger ?? null;
  if (covered !== null && (!Number.isSafeInteger(covered) || covered < next.lastLedger))
    throw new KeoError('CURSOR_CONFLICT', 'coverage below the last event');
  const all = [...p.events, ...(p.created ?? [])];
  for (const e of all)
    if (e.ledger > next.lastLedger)
      throw new KeoError('CURSOR_CONFLICT', 'an event lies beyond the checkpoint');
  return db.transaction(async (tx) => {
    const row = (
      await tx.query<{
        last_ledger: unknown;
        last_event_id: string | null;
        rpc_cursor: string | null;
        covered_ledger: unknown;
      }>(
        'select last_ledger, last_event_id, rpc_cursor, covered_ledger from indexer_cursors where network = $1 and stream = $2 for update',
        [p.network, p.stream],
      )
    )[0];
    const current: StoredCursor | null = row
      ? {
          lastLedger: Number(row.last_ledger),
          lastEventId: row.last_event_id,
          rpcCursor: row.rpc_cursor,
          coveredLedger: row.covered_ledger === null ? null : Number(row.covered_ledger),
        }
      : null;
    if (!same(current, p.expectedPrevious))
      throw new KeoError('CURSOR_CONFLICT', 'checkpoint is not the one this page continues from');

    if (current && all.some((e) => e.ledger < current.lastLedger))
      throw new KeoError('CURSOR_CONFLICT', 'historical events must use backfillEvents');
    const requested = p.requestedCursor ?? null;
    const continued =
      current !== null &&
      requested !== null &&
      requested === (current.rpcCursor ?? current.lastEventId);
    const rescanned =
      current !== null &&
      requested === null &&
      p.requestedStartLedger != null &&
      p.requestedStartLedger <= current.lastLedger;
    const covering = current === null || continued || rescanned;
    const atCheckpointLedger = current !== null && all.some((e) => e.ledger === current.lastLedger);

    await insertCreated(tx, p.network, p.created ?? []);
    const { inserted, finalInserted } = await insertEvents(tx, p.network, p.events);
    const credited = await creditAttempts(tx);
    const result = (outcome: CommitResult['outcome']): CommitResult => ({
      inserted,
      duplicates: p.events.length - inserted,
      outcome,
      credited,
    });

    if (current === null) {
      await tx.query(
        `insert into indexer_cursors(network, stream, last_ledger, last_event_id, rpc_cursor, covered_ledger)
         values ($1,$2,$3,$4,$5,$6)`,
        [p.network, p.stream, next.lastLedger, next.lastEventId, rpcCursor, covered],
      );
      return result('advanced');
    }
    if (continued && all.length === 0 && rpcCursor !== null && rpcCursor === requested)
      return result('stalled');
    // A stream with a stored continuation moves only on covering pages (D51).
    if (!covering && (current.rpcCursor !== null || atCheckpointLedger)) return result('unchanged'); // stored, checkpoint retained
    if (next.lastLedger < current.lastLedger)
      throw new KeoError('CURSOR_CONFLICT', 'checkpoint would move to an earlier ledger');
    let position = next;
    if (next.lastLedger === current.lastLedger && !same(current, next)) {
      const last = p.events[p.events.length - 1];
      if (next.lastEventId === null || !last) {
        // An empty page (or one with only factory events) cannot reposition inside a ledger.
        if (next.lastEventId === null && current.lastEventId !== null && !covering)
          throw new KeoError('CURSOR_CONFLICT', 'checkpoint would lose its position');
        position = { lastLedger: current.lastLedger, lastEventId: current.lastEventId };
      } else if (covering && !finalInserted && current.rpcCursor === null) {
        // A ledger rescan that only re-read stored events: nothing new in this ledger yet.
        position = { lastLedger: current.lastLedger, lastEventId: current.lastEventId };
      } else if (last.eventId !== next.lastEventId || !finalInserted)
        throw new KeoError('CURSOR_CONFLICT', 'checkpoint would not advance past new events');
    }
    const nextCursor = covering && rpcCursor !== null ? rpcCursor : current.rpcCursor;
    const nextCovered =
      covering && covered !== null
        ? Math.max(covered, current.coveredLedger ?? 0)
        : current.coveredLedger;
    if (
      same(current, position) &&
      nextCursor === current.rpcCursor &&
      nextCovered === current.coveredLedger
    )
      return result('unchanged');
    await tx.query(
      `update indexer_cursors set last_ledger = $3, last_event_id = $4, rpc_cursor = $5, covered_ledger = $6,
         updated_at = now() where network = $1 and stream = $2`,
      [p.network, p.stream, position.lastLedger, position.lastEventId, nextCursor, nextCovered],
    );
    return result('advanced');
  });
}

/**
 * Stores historical events (for example an older ledger range fetched later) without touching any
 * checkpoint. Deduplicated by event id; atomic, with the same derived crediting as a live page.
 */
export async function backfillEvents(
  db: Db,
  p: {
    network: 'testnet';
    events: readonly IndexedEvent[];
    created?: readonly FactoryCreatedEvent[];
  },
): Promise<{ inserted: number; duplicates: number }> {
  return db.transaction(async (tx) => {
    await insertCreated(tx, p.network, p.created ?? []);
    const { inserted } = await insertEvents(tx, p.network, p.events);
    await creditAttempts(tx);
    return { inserted, duplicates: p.events.length - inserted };
  });
}

export interface StreamState extends StoredCursor {
  stream: string;
  startLedger: number | null;
  gapBeforeLedger: number | null;
  updatedAt: string;
}

/**
 * True when part of the stream's own range was lost. A recorded gap says only "the network no longer
 * held ledgers before G". It matters only if G is after the stream's start ledger, which is fixed by
 * a database trigger: a pot has no payments before its own creation, so a gap that ends at or before
 * it covers nothing. Balances play no part in this. An unknown start fails closed.
 */
export const missingHistory = (s: Pick<StreamState, 'startLedger' | 'gapBeforeLedger'>): boolean =>
  s.gapBeforeLedger !== null && (s.startLedger === null || s.gapBeforeLedger > s.startLedger);

/** The first ledger the stream still has to read: everything of its range before it is stored. */
export const nextLedger = (s: Pick<StoredCursor, 'lastLedger' | 'coveredLedger'>): number =>
  Math.max(s.lastLedger, (s.coveredLedger ?? 0) + 1);

/** Full stream state for the indexer and reconciliation (getCursor keeps the legacy shape). */
export async function getStream(
  db: Db,
  network: 'testnet',
  stream: string,
): Promise<StreamState | null> {
  const r = (
    await db.query<Record<string, unknown>>(
      `select stream, last_ledger, last_event_id, rpc_cursor, covered_ledger, start_ledger, gap_before_ledger, updated_at
         from indexer_cursors where network = $1 and stream = $2`,
      [network, stream],
    )
  )[0];
  if (!r) return null;
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    stream: r.stream as string,
    lastLedger: Number(r.last_ledger),
    lastEventId: (r.last_event_id as string | null) ?? null,
    rpcCursor: (r.rpc_cursor as string | null) ?? null,
    coveredLedger: n(r.covered_ledger),
    startLedger: n(r.start_ledger),
    gapBeforeLedger: n(r.gap_before_ledger),
    updatedAt: new Date(r.updated_at as string).toISOString(),
  };
}

/**
 * Opens a stream at its start ledger (a pot's creation ledger) once. When the RPC no longer holds
 * that ledger, the stream starts at the oldest ledger it does hold and records a history gap: the
 * missing range is never guessed. Opening an existing stream changes nothing.
 */
export async function openStream(
  db: Db,
  p: { network: 'testnet'; stream: string; startLedger: number; oldestAvailable: number | null },
): Promise<StreamState> {
  if (!Number.isSafeInteger(p.startLedger) || p.startLedger < 1)
    throw new KeoError('CURSOR_CONFLICT', 'start ledger');
  const gap =
    p.oldestAvailable !== null && p.oldestAvailable > p.startLedger ? p.oldestAvailable : null;
  const from = gap ?? p.startLedger;
  await db.query(
    `insert into indexer_cursors(network, stream, last_ledger, last_event_id, rpc_cursor, covered_ledger, start_ledger, gap_before_ledger)
     values ($1,$2,$3,null,null,$4,$5,$6) on conflict (network, stream) do nothing`,
    [p.network, p.stream, from, from - 1, p.startLedger, gap],
  );
  return (await getStream(db, p.network, p.stream))!;
}

/**
 * The stored position is older than the RPC retains: the stream restarts at the oldest retained
 * ledger and the gap is recorded (and audited). The missing range is never guessed; reconciliation
 * reports a history gap for the stream from then on. Returns false, and changes nothing, when the
 * stream has already read everything before `gapBeforeLedger`: then no ledger was lost.
 */
export async function recordStreamGap(
  db: Db,
  p: { network: 'testnet'; stream: string; gapBeforeLedger: number },
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const row = (
      await tx.query<{ last_ledger: unknown; covered_ledger: unknown }>(
        'select last_ledger, covered_ledger from indexer_cursors where network = $1 and stream = $2 for update',
        [p.network, p.stream],
      )
    )[0];
    if (!row) return false;
    const next = nextLedger({
      lastLedger: Number(row.last_ledger),
      coveredLedger: row.covered_ledger === null ? null : Number(row.covered_ledger),
    });
    if (p.gapBeforeLedger <= next) return false;
    await tx.query(
      `update indexer_cursors set gap_before_ledger = greatest(coalesce(gap_before_ledger, 0), $3),
         last_ledger = $3, last_event_id = null, rpc_cursor = null, updated_at = now()
        where network = $1 and stream = $2`,
      [p.network, p.stream, p.gapBeforeLedger],
    );
    await audit(tx, {
      action: 'indexer.history_gap',
      subjectType: 'stream',
      subjectId: p.stream,
      details: { gapBeforeLedger: p.gapBeforeLedger, firstMissingLedger: next },
    });
    return true;
  });
}

/**
 * Writes down, once per recorded value, that a gap flag was read as covering none of the stream's
 * own ledgers. The flag itself is never cleared or changed.
 */
export async function auditEmptyGap(db: Db, s: StreamState): Promise<void> {
  if (s.gapBeforeLedger === null || missingHistory(s)) return;
  const seen = await db.query(
    `select 1 from audit_log where action = 'indexer.gap_outside_stream' and subject_id = $1
        and details->>'gapBeforeLedger' = $2 limit 1`,
    [s.stream, String(s.gapBeforeLedger)],
  );
  if (seen.length) return;
  await audit(db, {
    action: 'indexer.gap_outside_stream',
    subjectType: 'stream',
    subjectId: s.stream,
    details: {
      gapBeforeLedger: s.gapBeforeLedger,
      startLedger: s.startLedger,
      coveredLedger: s.coveredLedger,
    },
  });
}

export async function getCursor(
  db: Db,
  network: 'testnet',
  stream: string,
): Promise<{ lastLedger: number; lastEventId: string | null } | null> {
  const r = (
    await db.query<{ last_ledger: unknown; last_event_id: string | null }>(
      'select last_ledger, last_event_id from indexer_cursors where network = $1 and stream = $2',
      [network, stream],
    )
  )[0];
  return r ? { lastLedger: Number(r.last_ledger), lastEventId: r.last_event_id } : null;
}

/** Compare the projection with the chain's balance. A mismatch is recorded, never "fixed" locally. */
export async function recordReconciliation(
  db: Db,
  collectionId: string,
  onChainBalanceBase: bigint,
  projectedBase: bigint,
): Promise<boolean> {
  const r = await db.query<{ matches: boolean }>(
    'insert into reconciliation_runs(collection_id, onchain_balance_base, projected_balance_base) values ($1,$2,$3) returning matches',
    [collectionId, toTransport(onChainBalanceBase), toTransport(projectedBase)],
  );
  const matches = r[0]?.matches === true;
  if (!matches)
    await audit(db, {
      action: 'reconciliation.mismatch',
      subjectType: 'collection',
      subjectId: collectionId,
      details: { onChain: onChainBalanceBase.toString(), projected: projectedBase.toString() },
    });
  return matches;
}
