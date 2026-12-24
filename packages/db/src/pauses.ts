// Pausing new payments through Keo (F15, D72). A pause and the start of a payment are put in order
// by the collection's row lock: whichever commits first counts.
//   * pausing takes the row FOR UPDATE and writes the pause;
//   * storing a payment's signed transaction, the last step before it is sent, takes the row FOR
//     SHARE and looks for a pause, in the transaction that stores it (`applyEvent`).
// So once a pause is saved no payment can start, and a payment stored before it runs to its end.
import { KeoError } from '@keo/shared/server';
import { audit, type Db } from './util';
import { getCollection } from './collections';
import { UUID_RE } from './ownership';

/** A member's guided payment into a collection. */
export const CONTRIBUTION_OPERATION = 'contribution.transfer';

export async function contributionsPaused(db: Db, collectionId: string): Promise<boolean> {
  const r = await db.query('select 1 from contribution_pauses where collection_id = $1', [
    collectionId,
  ]);
  return r.length > 0;
}

/**
 * Pauses or resumes new payments: organizer only, open collections only, before the closing date.
 * Says what to be, not what to flip, so a repeated request changes nothing and is audited once.
 * The clock is read once the row is locked: a request that waited past the closing date is refused.
 */
export async function setContributionsPaused(
  db: Db,
  p: { collectionId: string; organizerId: string; paused: boolean },
  now: () => Date = () => new Date(),
): Promise<{ paused: boolean; changed: boolean }> {
  if (!UUID_RE.test(p.collectionId)) throw new KeoError('NOT_FOUND');
  return db.transaction(async (tx) => {
    const c = await getCollection(tx, p.collectionId, true);
    if (c.organizerId !== p.organizerId || c.demoSessionId) throw new KeoError('NOT_FOUND');
    if (c.state !== 'active') throw new KeoError('INVALID_TRANSITION', c.state);
    if (now().getTime() >= c.deadlineUnix * 1000) throw new KeoError('COLLECTION_CLOSED');
    const rows = await tx.query(
      p.paused
        ? `insert into contribution_pauses(collection_id) values ($1)
             on conflict do nothing returning collection_id`
        : 'delete from contribution_pauses where collection_id = $1 returning collection_id',
      [c.id],
    );
    const changed = rows.length > 0;
    if (changed)
      await audit(tx, {
        actorUserId: p.organizerId,
        action: p.paused ? 'collection.contributions_paused' : 'collection.contributions_resumed',
        subjectType: 'collection',
        subjectId: c.id,
      });
    return { paused: p.paused, changed };
  });
}

/**
 * Called inside the transaction that stores a signed payment, before anything else is locked.
 * Waits for a pause being saved right now, then refuses if there is one. A pause that arrives after
 * the lock is taken waits until this payment is stored. Other operations are never held back.
 */
export async function holdForPause(tx: Db, requestId: string): Promise<void> {
  const c = (
    await tx.query<{ id: string }>(
      `select c.id from collections c
         join transaction_requests q on q.collection_id = c.id
        where q.id = $1 and q.operation = $2 for share of c`,
      [requestId, CONTRIBUTION_OPERATION],
    )
  )[0];
  // A separate statement, so that it sees what committed while the lock was awaited.
  if (c && (await contributionsPaused(tx, c.id))) throw new KeoError('CONTRIBUTIONS_PAUSED');
}
