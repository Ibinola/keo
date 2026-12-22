// Cancelling, putting away and copying a collection (D67). The account id is always the verified
// session's; a collection that is not the caller's to act on looks like one that does not exist.
import { canArchive, cancelCheck, KeoError } from '@keo/shared/server';
import { audit, one, type Db } from './util';
import { getCollection, transitionCollection } from './collections';
import { accountCollectionSummary, UUID_RE } from './ownership';
import { applyEvent } from './txrequests';

/**
 * Cancels a collection that has not opened, for good. Everything happens in one transaction behind
 * the collection's row lock, which is also what every submission takes before it sends: either
 * the step was recorded first (then this is refused) or the cancellation was (then the step cannot
 * be sent). Unused invitations stop working and unsigned approvals are withdrawn. The record, its
 * terms, invitations, acceptances, requests and audit trail all stay.
 *
 * A live acceptance is refused: until it is withdrawn or runs out, the network would still let the
 * organizer's own key open the collection with it, whatever Keo's records say.
 */
export async function cancelCollection(
  db: Db,
  p: { collectionId: string; organizerId: string },
): Promise<{ cancelled: boolean }> {
  if (!UUID_RE.test(p.collectionId)) throw new KeoError('NOT_FOUND');
  return db.transaction(async (tx) => {
    const c = await getCollection(tx, p.collectionId, true);
    if (c.organizerId !== p.organizerId || c.demoSessionId) throw new KeoError('NOT_FOUND');
    const check = cancelCheck(c.state);
    if (check === 'already') return { cancelled: false };
    if (check === 'open') throw new KeoError('CANCEL_OPEN', c.state);
    if (check === 'accepted') throw new KeoError('CANCEL_ACCEPTED', c.state);
    if (check === 'pending') throw new KeoError('TRANSACTION_UNCERTAIN', c.state);
    const requests = await tx.query<{ id: string; status: string }>(
      `select id, status from transaction_requests where collection_id = $1
          and status not in ('confirmed','failed','expired','cancelled')`,
      [c.id],
    );
    if (requests.some((r) => r.status !== 'prepared' && r.status !== 'awaiting_authorization'))
      throw new KeoError('TRANSACTION_UNCERTAIN', 'a step may still complete');
    const live = await tx.query(
      `select 1 from collection_offers where collection_id = $1 and status = 'accepted'`,
      [c.id],
    );
    if (live.length > 0) throw new KeoError('CANCEL_ACCEPTED', 'live acceptance');
    for (const r of requests) await applyEvent(tx, r.id, { type: 'cancel' });
    await tx.query(
      `update invitations set revoked_at = now() where collection_id = $1
          and consumed_at is null and revoked_at is null and declined_at is null`,
      [c.id],
    );
    await tx.query(
      `update collection_offers set status = 'abandoned', updated_at = now()
        where collection_id = $1 and status = 'open'`,
      [c.id],
    );
    await transitionCollection(tx, c.id, { type: 'abandon' }, { actorUserId: p.organizerId });
    return { cancelled: true };
  });
}

/**
 * Puts a finished collection away for this account only, or brings it back. Refused while anything
 * is unfinished; and if money arrives later, the collection shows again by itself (shelfOf).
 */
export async function setArchived(
  db: Db,
  p: { collectionId: string; accountId: string; archived: boolean },
  now = new Date(),
): Promise<void> {
  const s = await accountCollectionSummary(db, p.collectionId, p.accountId);
  if (!p.archived) {
    await db.query('delete from collection_archives where user_id = $1 and collection_id = $2', [
      p.accountId,
      p.collectionId,
    ]);
    return;
  }
  if (!canArchive({ ...s, closed: now.getTime() >= s.deadlineUnix * 1000 }))
    throw new KeoError('ARCHIVE_REFUSED', s.state);
  await db.query(
    `insert into collection_archives(user_id, collection_id) values ($1,$2) on conflict do nothing`,
    [p.accountId, p.collectionId],
  );
}

/** The organizer's own form behind a collection, as it was when its terms were locked. */
export async function lockedDraftBody(
  db: Db,
  p: { collectionId: string; organizerId: string },
): Promise<Record<string, unknown>> {
  await accountCollectionSummary(db, p.collectionId, p.organizerId);
  return one(
    await db.query<{ body: Record<string, unknown> }>(
      'select body from account_drafts where owner_id = $1 and collection_id = $2',
      [p.organizerId, p.collectionId],
    ),
  ).body;
}

/** Records that a draft was started from an existing collection. The collection does not change. */
export const noteDuplicated = (
  db: Db,
  p: { collectionId: string; organizerId: string; draftId: string },
): Promise<void> =>
  audit(db, {
    actorUserId: p.organizerId,
    action: 'collection.duplicated',
    subjectType: 'collection',
    subjectId: p.collectionId,
    details: { draftId: p.draftId },
  });
