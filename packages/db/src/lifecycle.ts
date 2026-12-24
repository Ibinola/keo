// Cancelling, putting away and copying a collection (D67). The account id is always the verified
// session's; a collection that is not the caller's to act on looks like one that does not exist.
import { canArchive, cancelCheck, KeoError } from '@keo/shared/server';
import { audit, one, type Db } from './util';
import { getCollection, transitionCollection } from './collections';
import {
  accountCollectionSummary,
  createAccountDraft,
  getAccountDraft,
  UUID_RE,
  type AccountDraftRow,
} from './ownership';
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

/** An opened collection is put away only on a balance confirmed this recently, in seconds. */
const ARCHIVE_CHECK_SECONDS = 60;

/**
 * Puts a finished collection away for this account only, or brings it back. Refused while anything
 * is unfinished. One that opened can still receive money, so its balance must have just been
 * confirmed on the network too: "nothing indexed" is not the same as "nothing there". The caller
 * runs that check first (server/archive.ts).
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
  if (s.archived) return;
  if (s.check) {
    const confirmed = await db.query(
      `select 1 from reconciliation_runs where collection_id = $1 and outcome = 'reconciled'
          and checked_at > now() - make_interval(secs => $2)`,
      [p.collectionId, ARCHIVE_CHECK_SECONDS],
    );
    if (s.check.state !== 'current' || confirmed.length === 0)
      throw new KeoError('BALANCE_UNCONFIRMED', s.check.state);
  }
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

/**
 * Stores a copy of one of the organizer's collections as a new draft, with its one audit entry, or
 * neither. The browser chooses the draft id and repeats it when it retries, so the id stands for
 * ONE copy of ONE collection: a repeat returns that draft as it is now, edits included. The id of
 * any other draft, of a copy of another collection, of a copy that was locked since or of one that
 * was discarded is refused, never opened as if it were this copy.
 *
 * What binds the two: both rows take their time from the transaction that wrote them, and that
 * time never changes afterwards (`created_at` has no writer, `audit_log` is append-only).
 */
export async function createDraftCopy(
  db: Db,
  p: { collectionId: string; organizerId: string; draftId: string },
  body: Record<string, unknown>,
): Promise<AccountDraftRow> {
  return db.transaction(async (tx) => {
    // The lock createAccountDraft takes too: two requests with one id run one after the other.
    await tx.query('select id from users where id = $1 for update', [p.organizerId]);
    const copied = await tx.query<{ here: boolean }>(
      `select exists (select 1 from account_drafts d
                       where d.owner_id = $1 and d.draft_id = $3 and d.created_at = a.at) as here
         from audit_log a
        where a.subject_type = 'collection' and a.subject_id = $2 and a.actor_user_id = $1
          and a.action = 'collection.duplicated' and a.details->>'draftId' = $3`,
      [p.organizerId, p.collectionId, p.draftId],
    );
    const existing = await getAccountDraft(tx, p.organizerId, p.draftId);
    if (existing || copied.length > 0) {
      if (!existing || existing.collectionId || !copied.some((c) => c.here))
        throw new KeoError('CONFLICT', 'that draft id is already used');
      return existing;
    }
    const draft = await createAccountDraft(tx, p.organizerId, p.draftId, body);
    await audit(tx, {
      actorUserId: p.organizerId,
      action: 'collection.duplicated',
      subjectType: 'collection',
      subjectId: p.collectionId,
      details: { draftId: p.draftId },
    });
    return draft;
  });
}
