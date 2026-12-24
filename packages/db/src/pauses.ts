// What stops a new payment through Keo at the last moment: a pause (F15, D72) and the closing date
// (D76). A pause and the start of a payment are put in order by the collection's row lock: whichever
// commits first counts.
//   * pausing takes the row FOR UPDATE and writes the pause;
//   * storing a payment's signed transaction, the last step before it is sent, takes the row FOR
//     SHARE and looks for a pause, in the transaction that stores it (`applyEvent`). The clock is
//     read there too, once every lock is held, so waiting cannot carry a payment past the deadline.
// So once a pause is saved, or the closing date has passed, no payment can start; a payment stored
// before it runs to its end.
import { KeoError } from '@keo/shared/server';
import { audit, num, type Db } from './util';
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

/** The collection a payment goes into, held until the payment is stored. */
export interface HeldCollection {
  id: string;
  deadlineUnix: number;
}

/**
 * Called inside the transaction that stores a signed payment, before anything else is locked.
 * Waits for a pause being saved right now; one that arrives after the lock is taken waits until this
 * payment is stored. Null for every other operation: those are never held back.
 */
export async function holdForPayment(tx: Db, requestId: string): Promise<HeldCollection | null> {
  const c = (
    await tx.query<{ id: string; deadline_unix: unknown }>(
      `select c.id, c.deadline_unix from collections c
         join transaction_requests q on q.collection_id = c.id
        where q.id = $1 and q.operation = $2 for share of c`,
      [requestId, CONTRIBUTION_OPERATION],
    )
  )[0];
  return c ? { id: c.id, deadlineUnix: num(c.deadline_unix) } : null;
}

/**
 * Refuses a payment that may no longer start. Called once every lock is held, in statements of its
 * own, so that it sees what committed, and what time it became, while the locks were awaited.
 * Closed wins over paused, as everywhere else.
 */
export async function assertPaymentMayStart(
  tx: Db,
  c: HeldCollection,
  now: () => Date,
): Promise<void> {
  const paused = await contributionsPaused(tx, c.id);
  if (now().getTime() >= c.deadlineUnix * 1000) throw new KeoError('COLLECTION_CLOSED');
  if (paused) throw new KeoError('CONTRIBUTIONS_PAUSED');
}
