// Prompt 14: account drafts on the server, locking into an owned collection, summaries.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KeoError } from '@keo/shared';
import {
  createAccountDraft,
  createAccountWithCredential,
  accountCollectionSummary,
  getAccountCollection,
  getVerifiedTerms,
  migrate,
  openTestDatabase,
  saveAccountDraft,
  type Db,
} from '@keo/db';
import { emptyInput, type Draft, type DraftInput } from '../src/lib/draft';
import { acceptDraftBody } from '../src/server/drafts';
import { lockDraftForAccount, newPublicCode } from '../src/server/lock';
import { shown } from './fx';
import { summaryFromAccountCollection } from '../src/lib/collections';

const NOW = Date.parse('2026-12-17T10:00:00Z');
const input = (over: Partial<DraftInput> = {}): DraftInput => ({
  ...emptyInput('Africa/Lagos'),
  title: "Nafiu's wedding",
  expectedMembers: '20',
  deadlineLocal: '2027-01-15T18:00',
  type: 'minimum',
  currency: 'NGN',
  amount: '2000',
  recipientKind: 'other',
  recipientName: 'Nafiu',
  acknowledged: true,
  ...over,
});
const draft = (id: string, over: Partial<Draft> = {}): Draft => ({
  v: 1,
  id,
  createdAt: '2026-12-17T09:00:00.000Z',
  updatedAt: '2026-12-17T09:00:00.000Z',
  revision: 1,
  state: 'draft',
  step: 4,
  input: input(),
  ...over,
});

async function setup(): Promise<{ db: Db; dorcas: string; yusuf: string }> {
  const db = await openTestDatabase();
  await migrate(db);
  const mk = async (name: string, n: number) =>
    (
      await createAccountWithCredential(db, {
        displayName: name,
        userHandle: 'h'.repeat(42) + String(n),
        rpId: 'localhost',
        credential: {
          credentialId: `cred-${n}`.padEnd(20, 'x'),
          publicKeyHex: 'a5',
          signCount: 0,
          transports: [],
          deviceType: 'multiDevice',
          backedUp: true,
        },
      })
    ).accountId;
  return { db, dorcas: await mk('Dorcas', 1), yusuf: await mk('Yusuf', 2) };
}

const code = async (f: () => Promise<unknown>) => {
  try {
    await f();
    return null;
  } catch (e) {
    return e instanceof KeoError ? e.code : String(e);
  }
};

test('the server keeps only unsent draft fields and refuses lifecycle claims from the browser', () => {
  const ok = acceptDraftBody(draft('abc123'), 'abc123');
  assert.equal(ok.state, 'draft');
  const sneaky = {
    ...draft('abc123'),
    frozen: { termsHash: 'f'.repeat(64) },
    activatedAt: 'now',
    acceptedAt: 'x',
    extra: 'y',
  };
  const kept = acceptDraftBody(sneaky, 'abc123') as unknown as Record<string, unknown>;
  for (const k of ['frozen', 'activatedAt', 'acceptedAt', 'extra'])
    assert.equal(k in kept, false, k);
  for (const bad of [
    draft('abc123', { state: 'active' }),
    draft('zzz999'),
    { ...draft('abc123'), v: 2 },
    { ...draft('abc123'), createdAt: 'yesterday' },
    null,
  ])
    assert.throws(
      () => acceptDraftBody(bad, 'abc123'),
      (e: unknown) => (e as KeoError).code === 'REQUEST_REFUSED',
    );
});

test('locking re-derives terms on the server, creates one owned collection, and is idempotent', async () => {
  const { db, dorcas, yusuf } = await setup();
  const seen = await shown(db, { ...input(), cover: 'community' }, NOW);
  await createAccountDraft(db, dorcas, 'wed123', {
    ...draft('wed123', { input: seen.input }),
  });
  // Someone else's draft id: nothing.
  assert.equal(
    await code(() => lockDraftForAccount(db, yusuf, 'wed123', 1, seen.confirmed, NOW)),
    'NOT_FOUND',
  );
  const r = await lockDraftForAccount(db, dorcas, 'wed123', 1, seen.confirmed, NOW);
  assert.ok(r.ok);
  if (!r.ok) return;
  const again = await lockDraftForAccount(db, dorcas, 'wed123', 1, seen.confirmed, NOW);
  assert.deepEqual(again, { ok: true, collectionId: r.collectionId, created: false });
  const c = await getAccountCollection(db, r.collectionId, dorcas);
  assert.equal(c.state, 'invitation_pending');
  assert.equal(c.title, "Nafiu's wedding");
  assert.equal(c.cover, 'community');
  const terms = (await getVerifiedTerms(db, r.collectionId)) as unknown as Record<string, unknown>;
  assert.equal(
    terms.amount_base,
    '12500000',
    '₦2,000 at 1,600 naira to the dollar is 1.25 test USDC',
  );
  assert.equal(await code(() => getAccountCollection(db, r.collectionId, yusuf)), 'NOT_FOUND');
  const s = summaryFromAccountCollection(
    await accountCollectionSummary(db, r.collectionId, dorcas),
    false,
  );
  assert.equal(s.status.label, 'Awaiting recipient');
  assert.deepEqual(s.roles, ['organizing']);
  assert.deepEqual([s.next.label, s.next.attention], ['Invite the recipient', true]);
});

test('invalid drafts are not locked; a self-collection locks with the organizer as recipient', async () => {
  const { db, dorcas } = await setup();
  await createAccountDraft(db, dorcas, 'bad123', {
    ...draft('bad123', { input: input({ amount: '' }) }),
  });
  const seen = await shown(db, input({ recipientKind: 'self' }), NOW);
  const bad = await lockDraftForAccount(db, dorcas, 'bad123', 1, seen.confirmed, NOW);
  assert.equal(bad.ok, false);
  await saveAccountDraft(
    db,
    dorcas,
    'bad123',
    { ...draft('bad123', { input: { ...seen.input, recipientKind: 'other' } }) },
    1,
  );
  assert.equal(
    await code(() => lockDraftForAccount(db, dorcas, 'bad123', 1, seen.confirmed, NOW)),
    'CONFLICT',
  );
  assert.equal((await db.query('select id from collections')).length, 0);
  // D32: collecting for yourself skips the invitation; both on-chain approvals are still needed.
  await createAccountDraft(db, dorcas, 'self12', {
    ...draft('self12', { input: seen.input }),
  });
  const self = await lockDraftForAccount(db, dorcas, 'self12', 1, seen.confirmed, NOW);
  assert.ok(self.ok);
  if (!self.ok) return;
  const c = await getAccountCollection(db, self.collectionId, dorcas);
  assert.equal(c.state, 'draft');
  const row = await db.query<{ recipient_id: string; is_self_collection: boolean }>(
    'select recipient_id, is_self_collection from collections where id = $1',
    [self.collectionId],
  );
  assert.equal(row[0]!.recipient_id, dorcas);
  assert.equal(row[0]!.is_self_collection, true);
});

test('public codes are opaque, lowercase alphanumeric and distinct', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 500; i++) {
    const c = newPublicCode();
    assert.match(c, /^[a-z0-9]{16}$/);
    seen.add(c);
  }
  assert.equal(seen.size, 500);
});
