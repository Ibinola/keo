import { toTransport } from '@keo/shared';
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

/**
 * One database transaction per page (D25): events and the cursor commit together or not at all.
 * `event_id` uniqueness per network makes replays harmless; the cursor never moves backwards.
 */
export async function commitEventPage(
  db: Db,
  p: {
    network: 'testnet';
    stream: string;
    events: readonly IndexedEvent[];
    lastLedger: number;
    lastEventId: string | null;
  },
): Promise<{ inserted: number; duplicates: number }> {
  return db.transaction(async (tx) => {
    let inserted = 0;
    for (const e of p.events) {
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
    }
    await tx.query(
      `insert into indexer_cursors(network, stream, last_ledger, last_event_id) values ($1,$2,$3,$4)
       on conflict (network, stream) do update set last_ledger = excluded.last_ledger,
         last_event_id = excluded.last_event_id, updated_at = now()
       where excluded.last_ledger >= indexer_cursors.last_ledger`,
      [p.network, p.stream, p.lastLedger, p.lastEventId],
    );
    return { inserted, duplicates: p.events.length - inserted };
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
