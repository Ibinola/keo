import { KeoError, toTransport } from '@keo/shared';
import { audit, type Db } from './util';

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
}

export interface Checkpoint {
  lastLedger: number;
  /** The RPC's own position text for that ledger. Opaque: only ever compared for equality. */
  lastEventId: string | null;
}

const same = (a: Checkpoint | null, b: Checkpoint | null): boolean =>
  a === null || b === null
    ? a === b
    : a.lastLedger === b.lastLedger && a.lastEventId === b.lastEventId;

export interface CommitResult {
  inserted: number;
  duplicates: number;
  /** advanced: the checkpoint moved; unchanged: events stored but no forward position to record. */
  outcome: 'advanced' | 'unchanged';
}

/**
 * One database transaction per page (D25): events and the checkpoint commit together or not at all.
 *
 * Checkpoint progression is a compare-and-set chain, because Stellar RPC cursors are opaque and
 * are never ordered by comparing their text:
 *  - `expectedPrevious` must equal the stored checkpoint (null for the first page). A stale or
 *    concurrent worker, or a replay of an already-committed page, fails with CURSOR_CONFLICT and
 *    stores nothing (the transaction rolls back, events included).
 *  - the ledger never decreases (a database trigger enforces this too);
 *  - inside the same ledger the position may only move by recording a NEW final event: a page
 *    whose last event was already recorded cannot reposition the checkpoint, and an empty page
 *    cannot move it. A position is never dropped to null once known.
 * `event_id` uniqueness per network keeps event insertion idempotent.
 */
export async function commitEventPage(
  db: Db,
  p: {
    network: 'testnet';
    stream: string;
    events: readonly IndexedEvent[];
    expectedPrevious: Checkpoint | null;
    lastLedger: number;
    lastEventId: string | null;
  },
): Promise<CommitResult> {
  const next: Checkpoint = { lastLedger: p.lastLedger, lastEventId: p.lastEventId };
  if (!Number.isSafeInteger(next.lastLedger) || next.lastLedger < 0)
    throw new KeoError('CURSOR_CONFLICT', 'checkpoint ledger');
  if (next.lastEventId !== null && (next.lastEventId.length === 0 || next.lastEventId.length > 200))
    throw new KeoError('CURSOR_CONFLICT', 'checkpoint position');
  for (const e of p.events)
    if (e.ledger > next.lastLedger)
      throw new KeoError('CURSOR_CONFLICT', 'an event lies beyond the checkpoint');
  return db.transaction(async (tx) => {
    const row = (
      await tx.query<{ last_ledger: unknown; last_event_id: string | null }>(
        'select last_ledger, last_event_id from indexer_cursors where network = $1 and stream = $2 for update',
        [p.network, p.stream],
      )
    )[0];
    const current: Checkpoint | null = row
      ? { lastLedger: Number(row.last_ledger), lastEventId: row.last_event_id }
      : null;
    if (!same(current, p.expectedPrevious))
      throw new KeoError('CURSOR_CONFLICT', 'checkpoint is not the one this page continues from');

    let inserted = 0;
    let finalInserted = false;
    for (const [i, e] of p.events.entries()) {
      const col = await tx.query<{ id: string }>(
        'select id from collections where network = $1 and pot_address = $2',
        [p.network, e.potAddress],
      );
      const r = await tx.query(
        `insert into chain_events(network, event_id, collection_id, pot_address, name, token_contract_id, asset,
           muxed_id, amount, ledger, tx_hash, closed_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) on conflict (network, event_id) do nothing returning id`,
        [
          p.network,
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
        ],
      );
      inserted += r.length;
      if (i === p.events.length - 1) finalInserted = r.length === 1;
    }
    const result = (outcome: CommitResult['outcome']): CommitResult => ({
      inserted,
      duplicates: p.events.length - inserted,
      outcome,
    });

    if (current === null) {
      await tx.query(
        'insert into indexer_cursors(network, stream, last_ledger, last_event_id) values ($1,$2,$3,$4)',
        [p.network, p.stream, next.lastLedger, next.lastEventId],
      );
      return result('advanced');
    }
    if (next.lastLedger < current.lastLedger)
      throw new KeoError('CURSOR_CONFLICT', 'checkpoint would move to an earlier ledger');
    if (next.lastLedger === current.lastLedger) {
      if (same(current, next)) return result('unchanged');
      if (next.lastEventId === null)
        throw new KeoError('CURSOR_CONFLICT', 'checkpoint would lose its position');
      const last = p.events[p.events.length - 1];
      if (!last) return result('unchanged'); // an empty page cannot reposition inside a ledger
      if (last.eventId !== next.lastEventId || !finalInserted)
        throw new KeoError('CURSOR_CONFLICT', 'checkpoint would not advance past new events');
    }
    await tx.query(
      `update indexer_cursors set last_ledger = $3, last_event_id = $4, updated_at = now()
        where network = $1 and stream = $2`,
      [p.network, p.stream, next.lastLedger, next.lastEventId],
    );
    return result('advanced');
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
