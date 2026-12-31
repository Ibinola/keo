// Cancel, duplicate and archive (D67), end to end against the in-memory chain with software
// passkeys. Offline: Keo's own rules, not Testnet. Runs on PGlite, or PostgreSQL with test:pg.
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { nativeToScVal } from '@stellar/stellar-sdk';
import {
  accountCollectionSummary,
  cancelCollection,
  cancelRecipientInvitation,
  createAccountDraft,
  deleteAccountDraft,
  getAccountDraft,
  getAccountCollection,
  getChainCollection,
  getChainRequest,
  inviteRecipient,
  joinCollection,
  latestRecipientInvitation,
  listAccountCollections,
  listAccountDrafts,
  migrate,
  releaseRecipient,
  respondToRecipientInvitation,
  saveAccountDraft,
  setArchived,
  type Db,
  type SqlClient,
} from '@keo/db';
import {
  canArchive,
  cancelCheck,
  KeoError,
  shelfOf,
  type CollectionState,
  type Standing,
} from '@keo/shared';
import { summaryFromAccountCollection } from '../src/lib/collections';
import { parseDraft, type Draft } from '../src/lib/draft';
import { putAway } from '../src/server/archive';
import { duplicateCollection } from '../src/server/duplicate';
import { lockDraftForAccount } from '../src/server/lock';
import { shown } from './fx';
import { expireIfDue, prepareApproval, reconcileCollection } from '../src/server/chain/activation';
import { checkCollection } from '../src/server/chain/contribute';
import { indexOnce } from '../src/server/chain/worker';
import { approveRelease, prepareRelease } from '../src/server/chain/release';
import {
  WEBAUTHN,
  activeCollection,
  approveAs,
  code,
  lockCollection,
  sign,
  world as newWorld,
  type Person,
  type World,
} from './world';

// Each test closes its databases, so the file never holds more PostgreSQL connections than it uses.
const opened: World[] = [];
const world = async () => {
  const w = await newWorld();
  opened.push(w);
  return w;
};
afterEach(async () => {
  for (const w of opened.splice(0)) await (w.db as SqlClient).close();
});

const USDC = 10_000_000n;
const HOUR = 3600;

const invite = (w: World, id: string, organizer: Person, ttlSeconds = HOUR) =>
  inviteRecipient(w.db, { collectionId: id, organizerId: organizer.id, ttlSeconds });
const answer = (w: World, token: string, who: Person, decision: 'bind' | 'decline', now?: Date) =>
  respondToRecipientInvitation(w.db, { token, accountId: who.id, decision }, now);
const cancel = (w: World, id: string, who: Person) =>
  cancelCollection(w.db, { collectionId: id, organizerId: who.id });
const cancelInvite = (w: World, id: string, who: Person) =>
  cancelRecipientInvitation(w.db, { collectionId: id, organizerId: who.id });
const prep = (
  w: World,
  who: Person,
  id: string,
  operation: 'factory.accept' | 'factory.revoke' | 'factory.create',
) => prepareApproval(w.deps, { accountId: who.id, collectionId: id, operation, rpId: 'localhost' });
const stateOf = async (w: World, id: string) => (await getChainCollection(w.db, id)).state;
const audits = async (db: Db, id: string) =>
  (
    await db.query<{ action: string }>(
      'select action from audit_log where subject_id = $1 order by id',
      [id],
    )
  ).map((r) => r.action);
const view = async (w: World, id: string, who: Person, closed = false) =>
  summaryFromAccountCollection(await accountCollectionSummary(w.db, id, who.id), closed);

/** Locked terms, an organizer and a possible recipient, both with wallets. */
async function pair() {
  const w = await world();
  const organizer = await w.person('Dorcas');
  const recipient = await w.person('Nafiu');
  const id = await lockCollection(w.db, organizer.id);
  return { w, organizer, recipient, id };
}

async function accepted() {
  const p = await pair();
  const { token } = await invite(p.w, p.id, p.organizer);
  await answer(p.w, token, p.recipient, 'bind');
  await approveAs(p.w, p.recipient, await prep(p.w, p.recipient, p.id, 'factory.accept'));
  assert.equal(await stateOf(p.w, p.id), 'accepted');
  return p;
}

test('cancelling an invitation leaves the collection; cancelling the collection ends it', async () => {
  const { w, organizer, recipient, id } = await pair();
  const first = await invite(w, id, organizer);
  await cancelInvite(w, id, organizer);
  assert.equal(await stateOf(w, id), 'invitation_pending', 'the collection is not cancelled');
  assert.equal(await code(() => answer(w, first.token, recipient, 'bind')), 'INVITATION_INVALID');
  let s = await view(w, id, organizer);
  assert.deepEqual(
    [s.status.label, s.tags.map((t) => t.label), s.tab, s.next.label],
    ['Awaiting recipient', ['Invitation cancelled'], 'active', 'Choose what to do next'],
  );

  // Inviting again works after a cancelled invitation, and never after a cancelled collection.
  const second = await invite(w, id, organizer);
  assert.deepEqual(await cancel(w, id, organizer), { cancelled: true });
  assert.equal(await stateOf(w, id), 'abandoned');
  assert.equal(await code(() => answer(w, second.token, recipient, 'bind')), 'INVITATION_INVALID');
  assert.equal(await code(() => invite(w, id, organizer)), 'INVALID_TRANSITION');
  s = await view(w, id, organizer);
  assert.deepEqual([s.status.label, s.tab, s.tags.length], ['Cancelled', 'history', 0]);

  // Nothing is deleted: the terms, both invitations and the record of who did what stay.
  assert.equal((await getAccountCollection(w.db, id, organizer.id)).title, "Nafiu's wedding");
  const kept = await w.db.query('select id from invitations where collection_id = $1', [id]);
  assert.equal(kept.length, 2);
  const log = await audits(w.db, id);
  assert.ok(log.includes('invitation.cancelled'), log.join());
  assert.ok(
    log.some((a) => a.includes('abandon')),
    log.join(),
  );
});

test('cancelling after the recipient joined, or stepped back, is told truthfully', async () => {
  const { w, organizer, recipient, id } = await pair();
  const tags = async () => (await view(w, id, organizer)).tags.map((t) => t.label);
  const one = await invite(w, id, organizer);
  await answer(w, one.token, recipient, 'bind');
  assert.equal((await latestRecipientInvitation(w.db, id))?.status, 'used');
  assert.deepEqual(await tags(), []);
  const waiting = await prep(w, recipient, id, 'factory.accept');
  await cancelInvite(w, id, organizer);
  assert.equal((await latestRecipientInvitation(w.db, id))?.status, 'revoked');
  assert.deepEqual(await tags(), ['Invitation cancelled']);
  const sent = w.chain.sent.length;
  assert.notEqual(await code(() => approveAs(w, recipient, waiting)), null);
  assert.equal(w.chain.sent.length, sent, 'their open approval cannot be sent any more');

  const two = await invite(w, id, organizer);
  await answer(w, two.token, recipient, 'bind');
  await releaseRecipient(w.db, { collectionId: id, accountId: recipient.id });
  assert.equal((await latestRecipientInvitation(w.db, id))?.status, 'declined');
  assert.deepEqual(await tags(), ['Declined']);
});

test('repeated taps and an old browser tab change nothing more', async () => {
  const { w, organizer, recipient, id } = await pair();
  await invite(w, id, organizer);
  const taps = await Promise.all([1, 2, 3].map(() => cancel(w, id, organizer)));
  assert.equal(taps.filter((r) => r.cancelled).length, 1, 'cancelled once');
  const before = await audits(w.db, id);
  assert.deepEqual(await cancel(w, id, organizer), { cancelled: false });
  assert.deepEqual(await audits(w.db, id), before);
  // A tab opened before the cancellation still shows the old buttons.
  assert.notEqual(await code(() => invite(w, id, organizer)), null);
  assert.notEqual(await code(() => prep(w, recipient, id, 'factory.accept')), null);
  assert.notEqual(await code(() => prep(w, organizer, id, 'factory.create')), null);
  assert.equal(await stateOf(w, id), 'abandoned');
});

test('locking a collection never infers its public cover from the title', async () => {
  const w = await world();
  const organizer = await w.person('Dorcas');
  const id = await lockCollection(w.db, organizer.id, { title: 'Hospital visit', occasion: '' });
  const row = (await listAccountDrafts(w.db, organizer.id)).find((d) => d.collectionId === id)!;
  const locked = parseDraft({ ...row.body, revision: row.revision });
  assert.equal(locked?.input.cover, 'general');
});

test('changing your mind: duplicate a locked collection and receive the money yourself', async () => {
  const { w, organizer, id } = await pair();
  await w.db.query(
    `update account_drafts set body = jsonb_set(jsonb_set(body, '{input,description}',
      '"For the hall"'), '{input,cover}', '"community"') where collection_id = $1`,
    [id],
  );
  await invite(w, id, organizer);
  await cancelInvite(w, id, organizer);
  const snapshot = async () =>
    JSON.stringify([
      await w.db.query('select * from collections where id = $1', [id]),
      await w.db.query('select * from account_drafts where collection_id = $1', [id]),
      await w.db.query('select * from invitations where collection_id = $1', [id]),
    ]);
  const before = await snapshot();
  const at = { accountId: organizer.id, collectionId: id, draftId: 'copydraft1' };
  assert.deepEqual(await duplicateCollection(w.db, at), { draftId: 'copydraft1' });
  assert.equal(await snapshot(), before, 'the original is unchanged');

  const copyOf = async () =>
    (await listAccountDrafts(w.db, organizer.id)).find((d) => d.draftId === 'copydraft1')!;
  const row = await copyOf();
  assert.equal(row.collectionId, null);
  const copy = parseDraft({ ...row.body, revision: row.revision }) as Draft;
  assert.equal(copy.state, 'draft');
  assert.deepEqual(
    [copy.input.title, copy.input.description, copy.input.cover, copy.input.type],
    ["Nafiu's wedding", 'For the hall', 'community', 'minimum'],
  );
  assert.deepEqual([copy.input.amount, copy.input.expectedMembers], ['2000', '20']);
  // Chosen again every time, and nothing about the earlier one comes along.
  assert.deepEqual(
    [copy.input.deadlineLocal, copy.input.recipientName, copy.input.acknowledged],
    ['', '', false],
  );
  const text = JSON.stringify(row.body);
  for (const secret of [id, 'Nafiu"', 'frozen', 'invitation', 'termsHash', 'code', 'wallet'])
    assert.ok(!text.includes(secret), secret);

  // It cannot be locked until the closing date and the recipient are chosen again.
  const early = await lockDraftForAccount(w.db, organizer.id, 'copydraft1', 1, null);
  assert.equal(early.ok, false);

  // The copy does not carry the earlier rate: its figures are shown again before it can be locked.
  assert.equal(copy.input.rateId, undefined);
  const seen = await shown(w.db, copy.input, Date.now());

  // The organizer picks themself. Repeating the request never overwrites that.
  await w.db.query(`update account_drafts set revision = 2, body = jsonb_set(body, '{input}',
      body->'input' || '{"deadlineLocal":"2027-06-20T18:00","recipientKind":"self","acknowledged":true}')
      where draft_id = 'copydraft1'`);
  assert.equal(
    await code(() => lockDraftForAccount(w.db, organizer.id, 'copydraft1', 2, seen.confirmed)),
    'RATE_REVIEW',
  );
  await w.db.query(
    `update account_drafts set body = jsonb_set(body, '{input,rateId}', to_jsonb($1::text))
      where draft_id = 'copydraft1'`,
    [seen.input.rateId],
  );
  assert.deepEqual(await duplicateCollection(w.db, at), { draftId: 'copydraft1' });
  assert.equal((await copyOf()).revision, 2);
  const locked = await lockDraftForAccount(w.db, organizer.id, 'copydraft1', 2, seen.confirmed);
  assert.ok(locked.ok, JSON.stringify(locked));
  const mine = await getChainCollection(w.db, locked.collectionId);
  assert.notEqual(mine.id, id);
  assert.deepEqual([mine.isSelf, mine.recipientId], [true, organizer.id]);

  // The copy opens with both approvals, and the original can still be cancelled on its own.
  await approveAs(w, organizer, await prep(w, organizer, mine.id, 'factory.accept'));
  await approveAs(w, organizer, await prep(w, organizer, mine.id, 'factory.create'));
  assert.equal(await stateOf(w, mine.id), 'active');
  await cancel(w, id, organizer);
  assert.equal(await stateOf(w, mine.id), 'active');
  // A used draft id is refused instead of pointing at a locked collection.
  assert.equal(await code(() => duplicateCollection(w.db, at)), 'CONFLICT');
});

/** The account's drafts that are still editable, and the copies written in the audit history. */
const copies = async (w: World, who: Person) => ({
  drafts: (await listAccountDrafts(w.db, who.id))
    .filter((d) => d.collectionId === null)
    .map((d) => d.draftId),
  audit: (
    await w.db.query<{ source: string; draft: string }>(
      `select subject_id as source, details->>'draftId' as draft from audit_log
        where action = 'collection.duplicated' and actor_user_id = $1 order by id`,
      [who.id],
    )
  ).map((r) => [r.source, r.draft]),
});

test('a repeated duplicate, at once or after editing, is one draft and one audit entry', async () => {
  const { w, organizer, id } = await pair();
  const at = { accountId: organizer.id, collectionId: id, draftId: 'samecopy1' };
  const taps = await Promise.all(Array.from({ length: 6 }, () => duplicateCollection(w.db, at)));
  assert.deepEqual(
    taps,
    taps.map(() => ({ draftId: 'samecopy1' })),
  );
  const once = { drafts: ['samecopy1'], audit: [[id, 'samecopy1']] };
  assert.deepEqual(await copies(w, organizer), once);

  // The answer was lost and the draft was edited meanwhile: the retry finds it, edits and all.
  const [draft] = (await listAccountDrafts(w.db, organizer.id)).filter((d) => !d.collectionId);
  const edited = { ...draft!.body, step: 3 };
  await saveAccountDraft(w.db, organizer.id, 'samecopy1', edited, 1);
  assert.deepEqual(await duplicateCollection(w.db, at), { draftId: 'samecopy1' });
  assert.deepEqual(await copies(w, organizer), once);
  const kept = await getAccountDraft(w.db, organizer.id, 'samecopy1');
  assert.deepEqual([kept!.revision, kept!.body.step], [2, 3]);

  // Another try with its own id is another copy, with its own entry.
  await duplicateCollection(w.db, { ...at, draftId: 'nextcopy1' });
  assert.deepEqual((await copies(w, organizer)).audit, [
    [id, 'samecopy1'],
    [id, 'nextcopy1'],
  ]);
});

test('a draft id never opens a copy of something else', async () => {
  const { w, organizer, id: a } = await pair();
  const b = await lockCollection(w.db, organizer.id, { title: 'Another one' });
  const copy = (collectionId: string, draftId: string, who = organizer) =>
    duplicateCollection(w.db, { accountId: who.id, collectionId, draftId });
  await copy(a, 'copyofa1');
  const before = JSON.stringify(await getAccountDraft(w.db, organizer.id, 'copyofa1'));
  assert.equal(await code(() => copy(b, 'copyofa1')), 'CONFLICT');
  assert.equal(JSON.stringify(await getAccountDraft(w.db, organizer.id, 'copyofa1')), before);

  // A draft typed by hand is not a copy either, even with the id of an entry in the history.
  await createAccountDraft(w.db, organizer.id, 'typedone1', { step: 1 });
  assert.equal(await code(() => copy(a, 'typedone1')), 'CONFLICT');
  assert.deepEqual((await copies(w, organizer)).audit, [[a, 'copyofa1']]);

  // Two collections racing for one id: one copy, and the other request is refused.
  const race = await Promise.all([a, b].map((x) => code(() => copy(x, 'racedcopy'))));
  assert.deepEqual([...race].sort(), ['CONFLICT', null].sort());
  assert.equal((await copies(w, organizer)).audit.length, 2);

  // A copy that was discarded does not come back with a late retry, nor under another source.
  await deleteAccountDraft(w.db, organizer.id, 'copyofa1');
  assert.equal(await code(() => copy(a, 'copyofa1')), 'CONFLICT');
  assert.equal(await getAccountDraft(w.db, organizer.id, 'copyofa1'), null);
  await copy(b, 'copyofa1');
  assert.equal(await code(() => copy(a, 'copyofa1')), 'CONFLICT');

  // Ids belong to one account: someone else can use the same one for their own.
  const other = await w.person('Yusuf', false);
  const theirs = await lockCollection(w.db, other.id, { title: 'Theirs' });
  assert.deepEqual(await copy(theirs, 'racedcopy', other), { draftId: 'racedcopy' });
  assert.equal(await code(() => copy(a, 'racedcopy', other)), 'NOT_FOUND');
});

test('if the audit entry cannot be written there is no copy, and a retry works', async () => {
  const { w, organizer, id } = await pair();
  await w.db.query(`create function test_refuse_audit() returns trigger language plpgsql as
    $$ begin raise exception 'audit unavailable'; end $$`);
  await w.db.query(`create trigger test_refuse_audit before insert on audit_log for each row
    when (new.action = 'collection.duplicated') execute function test_refuse_audit()`);
  const at = { accountId: organizer.id, collectionId: id, draftId: 'rolledback' };
  await assert.rejects(duplicateCollection(w.db, at), /audit unavailable/);
  assert.deepEqual(await copies(w, organizer), { drafts: [], audit: [] });
  await w.db.query('drop trigger test_refuse_audit on audit_log');
  assert.deepEqual(await duplicateCollection(w.db, at), { draftId: 'rolledback' });
  assert.deepEqual(await copies(w, organizer), {
    drafts: ['rolledback'],
    audit: [[id, 'rolledback']],
  });
});

test('declined and expired invitations: say so, then invite again, copy or cancel', async () => {
  const { w, organizer, recipient, id } = await pair();
  const one = await invite(w, id, organizer);
  await answer(w, one.token, recipient, 'decline');
  assert.deepEqual(
    (await view(w, id, organizer)).tags.map((t) => t.label),
    ['Declined'],
  );
  const two = await invite(w, id, organizer);
  await w.db.query(
    `update invitations set expires_at = created_at + interval '1 millisecond'
      where collection_id = $1 and declined_at is null`,
    [id],
  );
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(await code(() => answer(w, two.token, recipient, 'bind')), 'INVITATION_EXPIRED');
  assert.deepEqual(
    (await view(w, id, organizer)).tags.map((t) => t.label),
    ['Invitation expired'],
  );
  assert.deepEqual(
    await duplicateCollection(w.db, {
      accountId: organizer.id,
      collectionId: id,
      draftId: 'afterexpiry',
    }),
    { draftId: 'afterexpiry' },
  );
  assert.deepEqual(await cancel(w, id, organizer), { cancelled: true });
});

test('a live acceptance blocks cancelling until it is taken back or runs out', async () => {
  const { w, organizer, recipient, id } = await accepted();
  assert.equal(await code(() => cancel(w, id, organizer)), 'CANCEL_ACCEPTED');
  assert.equal(await stateOf(w, id), 'accepted');
  await approveAs(w, recipient, await prep(w, recipient, id, 'factory.revoke'));
  assert.equal(await stateOf(w, id), 'revoked');
  assert.deepEqual(await cancel(w, id, organizer), { cancelled: true });
  assert.notEqual(await code(() => prep(w, organizer, id, 'factory.create')), null);
  // The acceptance and its withdrawal stay on record.
  const kept = await w.db.query<{ operation: string; status: string }>(
    'select operation, status from transaction_requests where collection_id = $1 order by created_at',
    [id],
  );
  assert.deepEqual(
    kept.map((r) => `${r.operation} ${r.status}`),
    ['factory.accept confirmed', 'factory.revoke confirmed'],
  );
  // The person who was invited can still see what became of it.
  assert.equal((await view(w, id, recipient)).status.label, 'Cancelled');

  const late = await accepted();
  const offer = (
    await late.w.db.query<{ expires: string }>(
      `select expires_at_unix::text as expires from collection_offers where collection_id = $1`,
      [late.id],
    )
  )[0]!;
  late.w.chain.now = Number(offer.expires) + 1;
  await expireIfDue(late.w.deps, late.id);
  assert.equal(await stateOf(late.w, late.id), 'approval_expired');
  assert.deepEqual(await cancel(late.w, late.id, late.organizer), { cancelled: true });
});

test('an activation prepared before the approval ran out cannot open a cancelled collection', async () => {
  const w = await world();
  const me = await w.person('Ife');
  const id = await lockCollection(w.db, me.id, { recipientKind: 'self', recipientName: '' });
  const waiting = await prep(w, me, id, 'factory.accept');
  const sent = w.chain.sent.length;
  await cancel(w, id, me);
  assert.equal((await getChainRequest(w.db, waiting.requestId)).status, 'cancelled');
  assert.notEqual(await code(() => approveAs(w, me, waiting)), null);
  assert.equal(w.chain.sent.length, sent, 'nothing was sent');
  assert.equal(await stateOf(w, id), 'abandoned');
});

test('a sent step with an unknown result blocks cancelling until it is settled', async () => {
  const { w, organizer, recipient, id } = await pair();
  const { token } = await invite(w, id, organizer);
  await answer(w, token, recipient, 'bind');
  const p = await prep(w, recipient, id, 'factory.accept');
  w.chain.sendMode = 'throw';
  await approveAs(w, recipient, p);
  assert.equal(await stateOf(w, id), 'acceptance_pending');
  assert.equal(await code(() => cancel(w, id, organizer)), 'TRANSACTION_UNCERTAIN');
  const s = await view(w, id, organizer);
  assert.equal(s.tab, 'active');
  assert.ok(s.tags.some((t) => t.label === 'Being confirmed'));
  w.chain.sendMode = 'ok';
  await reconcileCollection(w.deps, organizer.id, id);
  assert.equal(await stateOf(w, id), 'accepted');
  assert.equal(await code(() => cancel(w, id, organizer)), 'CANCEL_ACCEPTED');
});

test('accepting and cancelling at the same moment: exactly one of them wins', async () => {
  for (let round = 0; round < 4; round++) {
    const { w, organizer, recipient, id } = await pair();
    const { token } = await invite(w, id, organizer);
    // Joining as the recipient against cancelling the collection: never a deadlock or half of each.
    const [joined, cancelled] = await Promise.all([
      code(() => answer(w, token, recipient, 'bind')),
      code(() => cancel(w, id, organizer)),
    ]);
    assert.equal(cancelled, null);
    assert.ok(joined === null || joined === 'INVITATION_INVALID', String(joined));
    assert.equal(await stateOf(w, id), 'abandoned');

    // The passkey approval against cancelling: sent and recorded, or refused with nothing sent.
    const b = await pair();
    const inv = await invite(b.w, b.id, b.organizer);
    await answer(b.w, inv.token, b.recipient, 'bind');
    const p = await prep(b.w, b.recipient, b.id, 'factory.accept');
    const sent = b.w.chain.sent.length;
    const calls = [
      () => code(() => approveAs(b.w, b.recipient, p)),
      () => code(() => cancel(b.w, b.id, b.organizer)),
    ];
    const order = round % 2 === 0 ? [0, 1] : [1, 0];
    const results: (string | null)[] = [];
    await Promise.all(order.map(async (i) => (results[i] = await calls[i]!())));
    const state = await stateOf(b.w, b.id);
    if (state === 'abandoned') {
      assert.equal(results[1], null);
      assert.notEqual(results[0], null);
      assert.equal(b.w.chain.sent.length, sent, 'nothing was sent after the cancellation');
    } else {
      assert.equal(state, 'accepted');
      assert.deepEqual(results[0], null);
      assert.ok(['TRANSACTION_UNCERTAIN', 'CANCEL_ACCEPTED'].includes(results[1]!), results[1]!);
      assert.equal(b.w.chain.sent.length, sent + 1);
    }
  }
});

test('only the organizer cancels or duplicates; only people in it archive', async () => {
  const { w, organizer, recipient, id } = await pair();
  const stranger = await w.person('Yusuf', false);
  const { token } = await invite(w, id, organizer);
  await answer(w, token, recipient, 'bind');
  for (const who of [recipient, stranger]) {
    assert.equal(await code(() => cancel(w, id, who)), 'NOT_FOUND');
    assert.equal(
      await code(() =>
        duplicateCollection(w.db, { accountId: who.id, collectionId: id, draftId: 'stolencopy' }),
      ),
      'NOT_FOUND',
    );
    assert.equal((await listAccountDrafts(w.db, who.id)).length, 0);
  }
  const archive = (who: Person, on = true) =>
    setArchived(w.db, { collectionId: id, accountId: who.id, archived: on });
  assert.equal(await code(() => archive(stranger)), 'NOT_FOUND');
  assert.equal(await code(() => archive(stranger, false)), 'NOT_FOUND');
  assert.equal(await code(() => archive(organizer)), 'ARCHIVE_REFUSED', 'still waiting');
  assert.equal(await code(() => cancel(w, 'not-an-id', organizer)), 'NOT_FOUND');
  assert.equal(await stateOf(w, id), 'invitation_pending');
});

test('archiving is one person’s own list, survives a restart and can be undone', async () => {
  const { w, organizer, recipient, id } = await pair();
  const { token } = await invite(w, id, organizer);
  await answer(w, token, recipient, 'bind');
  await cancel(w, id, organizer);
  const before = JSON.stringify(await w.db.query('select * from collections where id = $1', [id]));
  const put = (archived: boolean) =>
    setArchived(w.db, { collectionId: id, accountId: organizer.id, archived });
  await put(true);
  await put(true); // a second tap
  await migrate(w.db); // what a restarted server does first
  const mine = await view(w, id, organizer);
  assert.deepEqual([mine.archived, mine.tab, mine.status.label], [true, 'history', 'Cancelled']);
  assert.equal((await view(w, id, recipient)).archived, false, 'nobody else’s list changes');
  assert.equal(
    JSON.stringify(await w.db.query('select * from collections where id = $1', [id])),
    before,
  );
  await put(false);
  await put(false);
  assert.equal((await view(w, id, organizer)).archived, false);
});

test('funded, paid out, closed and archived: money is never out of sight', async () => {
  const w = await world();
  const { organizer, recipient, id, pot } = await activeCollection(w);
  const ada = await w.person('Ada');
  const { public_code } = (
    await w.db.query<{ public_code: string }>('select public_code from collections where id = $1', [
      id,
    ])
  )[0]!;
  await joinCollection(w.db, { code: public_code, accountId: ada.id });
  const pay = async (amount: bigint) => {
    w.chain.externalPayment(pot, amount, nativeToScVal(1n, { type: 'u64' }));
    await checkCollection(w.deps, ada.id, id);
  };
  const { deadlineUnix } = await getChainCollection(w.db, id);
  const after = new Date((deadlineUnix + 60) * 1000);
  const archive = (who: Person, now?: Date) =>
    setArchived(w.db, { collectionId: id, accountId: who.id, archived: true }, now);
  const labels = (s: { tags: { label: string }[] }) => s.tags.map((t) => t.label);
  const release = async (who: Person, key: string) => {
    const r = await prepareRelease(w.deps, {
      accountId: who.id,
      collectionId: id,
      idempotencyKey: key,
      rpId: 'localhost',
    });
    const done = await approveRelease(w.deps, {
      accountId: who.id,
      requestId: r.requestId,
      response: sign(who, r.challenge),
      webauthn: WEBAUTHN,
    });
    assert.equal(done.state, 'done');
    await checkCollection(w.deps, who.id, id);
  };

  await pay(3n * USDC);
  assert.equal(await code(() => cancel(w, id, organizer)), 'CANCEL_OPEN');
  assert.equal(await code(() => archive(organizer)), 'ARCHIVE_REFUSED');
  let s = await view(w, id, organizer);
  assert.deepEqual([s.status.label, s.tab, labels(s)], ['Open', 'active', []]);

  // The closing date passed with money inside: closed, still in Active, and it can be sent.
  s = await view(w, id, organizer, true);
  assert.deepEqual(
    [s.status.label, s.tab, labels(s), s.next.label],
    ['Closed', 'active', ['3.00 test USDC to send'], 'Send the money'],
  );
  assert.equal(await code(() => archive(organizer, after)), 'ARCHIVE_REFUSED');

  // A payout does not close it.
  await release(organizer, 'lifecycle-release-01');
  s = await view(w, id, organizer);
  assert.deepEqual([s.status.label, s.tab, labels(s)], ['Open', 'active', ['Paid out']]);
  assert.match(s.status.detail, /Still open/);
  assert.equal(await code(() => archive(organizer)), 'ARCHIVE_REFUSED', 'it is still open');

  // Closed and paid out: history, and it can be put away.
  s = await view(w, id, organizer, true);
  assert.deepEqual([s.status.label, s.tab, labels(s)], ['Closed', 'history', ['Paid out']]);
  await archive(organizer, after);
  await archive(ada, after);
  s = await view(w, id, organizer, true);
  assert.deepEqual([s.tab, labels(s)], ['history', ['Paid out', 'Archived']]);

  // Late money brings it back by itself for everyone, although it stays marked as archived.
  w.chain.now = deadlineUnix + 60;
  await pay(2n * USDC);
  for (const who of [organizer, recipient, ada]) {
    s = await view(w, id, who, true);
    assert.equal(s.tab, 'active');
    assert.ok(labels(s).includes('2.00 test USDC to send'), labels(s).join());
    assert.ok(!labels(s).includes('Paid out'), labels(s).join());
    assert.equal(s.next.label, 'Send the money');
  }
  // Archiving gave up no rights: anyone in it can send late money, only to the recipient.
  await release(ada, 'lifecycle-release-02');
  assert.equal(w.chain.balances.get(pot), 0n);
  s = await view(w, id, ada, true);
  assert.deepEqual([s.tab, s.archived], ['history', true]);
  assert.ok(labels(s).includes('Paid out'));
  // The evidence is all still there.
  const events = await w.db.query<{ name: string }>(
    'select name from chain_events where collection_id = $1',
    [id],
  );
  assert.equal(events.filter((e) => e.name === 'released').length, 2);
  // One total per collection: a second list query agrees with the single one.
  const listed = (await listAccountCollections(w.db, ada.id)).find((c) => c.id === id)!;
  assert.deepEqual([listed.heldBase, listed.payouts, listed.invitation], [0n, 2, null]);
});

/** An opened collection that nobody paid, one minute after its closing date. */
async function closedEmpty() {
  const w = await world();
  const { organizer, recipient, id, pot } = await activeCollection(w);
  const { deadlineUnix } = await getChainCollection(w.db, id);
  const after = new Date((deadlineUnix + 60) * 1000);
  w.chain.now = deadlineUnix + 60;
  const chain = async () => w.deps;
  const see = async (who = organizer) => {
    const s = await view(w, id, who, true);
    return { tab: s.tab, tags: s.tags.map((t) => t.label), detail: s.status.detail };
  };
  const archive = (who = organizer, deps = chain) =>
    code(() => putAway(w.db, deps, { collectionId: id, accountId: who.id, archived: true }, after));
  /** Makes every earlier check look `minutes` older (the rows themselves cannot be edited). */
  const age = async (minutes: number) => {
    for (const t of ['reconciliation_runs', 'pot_verifications']) {
      await w.db.query(`alter table ${t} disable trigger user`);
      await w.db.query(`update ${t} set checked_at = checked_at - make_interval(mins => $1)`, [
        minutes,
      ]);
      await w.db.query(`alter table ${t} enable trigger user`);
    }
  };
  return { w, organizer, recipient, id, pot, after, see, archive, age };
}

test('late money the index has not seen yet stops archiving, and shows', async () => {
  const { w, organizer, id, pot, see, archive } = await closedEmpty();
  await checkCollection(w.deps, organizer.id, id);
  assert.deepEqual(await see(), {
    tab: 'history',
    tags: [],
    detail: 'The closing date has passed and nothing was collected.',
  });
  // Sent straight to the collection. Nothing has indexed it, so the records still say zero.
  w.chain.externalPayment(pot, USDC);
  assert.equal((await accountCollectionSummary(w.db, id, organizer.id)).heldBase, 0n);
  const sent = w.chain.sent.length;
  assert.equal(await archive(), 'ARCHIVE_REFUSED');
  const now = await see();
  assert.deepEqual([now.tab, now.tags], ['active', ['1.00 test USDC to send']]);
  assert.equal((await accountCollectionSummary(w.db, id, organizer.id)).archived, false);
  assert.equal(w.chain.sent.length, sent, 'a check signs and sends nothing');
});

test('a recent zero cannot replace a failed archive check after late funds arrive', async () => {
  const { w, organizer, id, pot, archive } = await closedEmpty();
  await checkCollection(w.deps, organizer.id, id);
  w.chain.externalPayment(pot, USDC);
  const missing = () => Promise.reject(new KeoError('CHAIN_NOT_CONFIGURED'));
  assert.equal(await archive(organizer, missing), 'BALANCE_UNCONFIRMED');
  assert.equal((await accountCollectionSummary(w.db, id, organizer.id)).archived, false);
  assert.equal(await archive(), 'ARCHIVE_REFUSED');
});

test('archiving needs a balance confirmed just now, not an old or unfinished check', async () => {
  const { w, organizer, id, after, see, archive, age } = await closedEmpty();
  const direct = () =>
    code(() =>
      setArchived(w.db, { collectionId: id, accountId: organizer.id, archived: true }, after),
    );
  assert.equal(await direct(), 'BALANCE_UNCONFIRMED', 'never checked');
  assert.deepEqual((await see()).tags, ['Balance not confirmed']);
  await checkCollection(w.deps, organizer.id, id);
  await age(2);
  assert.equal(await direct(), 'BALANCE_UNCONFIRMED', 'two minutes ago is not now');

  // The network, its events or this server's connection to it can be missing.
  w.chain.down = true;
  assert.equal(await archive(), 'BALANCE_UNCONFIRMED');
  w.chain.down = false;
  w.chain.advance(10); // ledgers the index has not read
  w.chain.eventsDown = true;
  assert.equal(await archive(), 'BALANCE_UNCONFIRMED');
  w.chain.eventsDown = false;
  const missing = () => Promise.reject(new KeoError('CHAIN_NOT_CONFIGURED'));
  assert.equal(await archive(organizer, missing), 'BALANCE_UNCONFIRMED');
  const seen = await see();
  assert.deepEqual([seen.tab, seen.tags], ['history', ['Balance not confirmed']]);
  assert.match(seen.detail, /could not confirm the balance.*last confirmed on .* WAT\.$/);

  // Everything is back: it is confirmed and put away. Repeating that needs no network.
  assert.equal(await archive(), null);
  assert.deepEqual((await see()).tags, ['Archived']);
  w.chain.down = true;
  assert.equal(await archive(), null);
});

test('archived with the index behind: flagged as old, then found, and still payable', async () => {
  const { w, organizer, recipient, id, pot, see, archive, age } = await closedEmpty();
  assert.equal(await archive(), null);
  w.chain.externalPayment(pot, 2n * USDC);

  // Nothing has looked since. The list cannot know about it, and says how old its answer is.
  await age(11);
  let s = await see();
  assert.deepEqual([s.tab, s.tags], ['history', ['Not checked recently', 'Archived']]);
  assert.match(s.detail, /has not checked the balance recently.*last confirmed on .* WAT\.$/);
  // The other person in it is told the same, archived or not.
  assert.deepEqual((await see(recipient)).tags, ['Not checked recently']);

  // The network does not answer at all: said plainly, never shown as confirmed.
  w.chain.down = true;
  await checkCollection(w.deps, organizer.id, id);
  assert.deepEqual((await see()).tags, ['Balance not confirmed', 'Archived']);
  w.chain.down = false;

  // The balance can be read but not explained yet: money is there, so it is in Active already.
  w.chain.eventsDown = true;
  await checkCollection(w.deps, organizer.id, id);
  for (const who of [organizer, recipient]) {
    s = await see(who);
    assert.equal(s.tab, 'active');
    assert.ok(s.tags.includes('Balance being checked'), s.tags.join());
    assert.match(s.detail, /do not agree yet/);
  }
  assert.equal(await archive(recipient), 'ARCHIVE_REFUSED');

  // The indexer recovers by itself, before anyone opens the page: the exact amount replaces it.
  w.chain.eventsDown = false;
  w.chain.advance(10);
  await indexOnce(w.deps);
  s = await see();
  assert.equal(s.tab, 'active');
  assert.ok(s.tags.includes('2.00 test USDC to send'), s.tags.join());
  assert.ok(!s.tags.includes('Balance being checked'), s.tags.join());

  // Payout rights never depended on any of this. It still goes to the accepted recipient only.
  await checkCollection(w.deps, recipient.id, id);
  const r = await prepareRelease(w.deps, {
    accountId: recipient.id,
    collectionId: id,
    idempotencyKey: 'late-after-archive-1',
    rpId: 'localhost',
  });
  const done = await approveRelease(w.deps, {
    accountId: recipient.id,
    requestId: r.requestId,
    response: sign(recipient, r.challenge),
    webauthn: WEBAUTHN,
  });
  assert.equal(done.state, 'done');
  assert.equal(w.chain.balances.get(pot), 0n);
  await checkCollection(w.deps, organizer.id, id);
  s = await see();
  assert.deepEqual([s.tab, s.tags], ['history', ['Paid out', 'Archived']]);
});

test('a collection that never opened has no balance to check and archives offline', async () => {
  const { w, organizer, id } = await pair();
  await cancel(w, id, organizer);
  assert.equal((await accountCollectionSummary(w.db, id, organizer.id)).check, null);
  const calls = w.chain.eventCalls;
  w.chain.down = true;
  await putAway(w.db, async () => assert.fail('no network needed'), {
    collectionId: id,
    accountId: organizer.id,
    archived: true,
  });
  assert.equal(w.chain.eventCalls, calls);
  assert.equal((await view(w, id, organizer)).archived, true);
});

test('lifecycle, money and the personal archive are separate questions', () => {
  const base: Standing = {
    state: 'active',
    closed: true,
    heldBase: 0n,
    payouts: 1,
    pending: false,
    unmatched: false,
    archived: false,
  };
  assert.equal(canArchive(base), true);
  for (const over of [
    { heldBase: 1n },
    { pending: true },
    { unmatched: true },
  ] satisfies Partial<Standing>[])
    for (const archived of [false, true])
      for (const state of ['active', 'abandoned'] satisfies CollectionState[]) {
        const s = { ...base, ...over, archived, state };
        assert.equal(shelfOf(s), 'active', Object.keys(over).join());
        assert.equal(canArchive(s), false);
      }
  assert.equal(canArchive({ ...base, closed: false }), false, 'an open collection stays visible');
  assert.deepEqual(
    (['draft', 'accepted', 'revocation_pending', 'active', 'abandoned'] as const).map(cancelCheck),
    ['ok', 'accepted', 'pending', 'open', 'already'],
  );
});

test('0010 is additive: collections and drafts from before it are unchanged and readable', async () => {
  const { w, organizer, id } = await pair();
  // Put the database back to how 0009 left it, with the data in place, then upgrade it.
  await w.db.query('drop table collection_archives');
  await w.db.query(`delete from keo_migrations where name = '0010_archives.sql'`);
  const rows = async () =>
    JSON.stringify([
      await w.db.query('select * from collections order by id'),
      await w.db.query('select * from account_drafts order by draft_id'),
      await w.db.query('select * from audit_log order by id'),
    ]);
  const before = await rows();
  assert.deepEqual(await migrate(w.db), ['0010_archives.sql']);
  assert.equal(await rows(), before);
  assert.equal((await view(w, id, organizer)).archived, false);
});
