// Prompt 13D: 13C corrections, recipient lifecycle, contribution types, organizer participation,
// roles, currency, privacy, duplicate and uncertain handling, persistence.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { KeoError, projectCollection, sep11 } from '@keo/shared';
import {
  apply,
  emptyInput,
  expectedMembersProblem,
  NO_RECIPIENT,
  recipientLabel,
  recipientWho,
  reconcile,
  validateStep,
  type Draft,
  type DraftInput,
} from '../src/lib/draft';
import * as drafts from '../src/lib/draft-store';
import { freezeTerms } from '../src/app/(app)/create/actions';
import {
  filterCollections,
  rolesForDraft,
  seedSummaries,
  statusView,
  summaryFromDraft,
} from '../src/lib/collections';
import {
  accountingFor,
  continueAs,
  convertTyped,
  ctxForDraft,
  ctxForWedding,
  emptyPart,
  estimateText,
  joinMember,
  openAttempt,
  paidBy,
  POT,
  ASSET,
  planContribution,
  resolveAttempt,
  submitAttempt,
  type Ctx,
  type Part,
  type Selection,
} from '../src/lib/participation';
import * as ps from '../src/lib/participation-store';

class MemoryStorage {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
}
const storage = new MemoryStorage();
Object.assign(globalThis, {
  window: { localStorage: storage, addEventListener() {}, removeEventListener() {} },
});
beforeEach(() => storage.data.clear());

const lagos = (days: number) =>
  new Date(Date.now() + days * 86_400_000 + 3_600_000).toISOString().slice(0, 16);
const input = (over: Partial<DraftInput> = {}): DraftInput => ({
  ...emptyInput('Africa/Lagos'),
  title: 'Church roof',
  expectedMembers: '10',
  deadlineLocal: lagos(30),
  type: 'minimum',
  currency: 'NGN',
  amount: '2000',
  recipientKind: 'other',
  recipientName: 'Pastor Bello',
  acknowledged: true,
  ...over,
});

/** A locked, active local collection built the same way the app builds it. */
async function activeCtx(over: Partial<DraftInput> = {}): Promise<{ ctx: Ctx; draft: Draft }> {
  const i = input(over);
  const res = await freezeTerms(i);
  assert.ok(res.ok);
  if (!res.ok) throw new Error('freeze');
  let d = drafts.createDraft(i, 4);
  const self = i.recipientKind === 'self';
  let state = apply(d, self ? 'submit_acceptance' : 'send_invitation');
  d = drafts.saveDraft({ ...d, state, frozen: res.frozen }, d.revision);
  for (const e of self
    ? (['acceptance_confirmed', 'submit_activation', 'activation_confirmed'] as const)
    : ([
        'submit_acceptance',
        'acceptance_confirmed',
        'submit_activation',
        'activation_confirmed',
      ] as const)) {
    state = apply(d, e);
    d = drafts.saveDraft({ ...d, state }, d.revision);
  }
  const ctx = ctxForDraft(d);
  assert.ok(ctx && ctx.active);
  return { ctx: ctx as Ctx, draft: d };
}

let n = 0;
const pay = (
  ctx: Ctx,
  part: Part,
  number: string,
  base: bigint,
  outcome: 'confirm' | 'pending' | 'uncertain' | 'fail' = 'confirm',
  key = `k${++n}`,
) =>
  submitAttempt(ctx, part, {
    id: `r${String(++n).padStart(8, '0')}`,
    key,
    memberNumber: number,
    base,
    enteredMinor: null,
    currency: 'NGN',
    outcome,
    nowIso: '2026-12-17T10:00:00Z',
  });
const join = (ctx: Ctx, part: Part, name = 'Tolu') =>
  joinMember(ctx, part, 'contributor', name, '2026-12-17T10:00:00Z');

// ------------------------------------------------------------------------- 13C corrections
test('13C: 2.5 expected contributors is refused with help, never turned into 25', () => {
  for (const bad of ['2.5', '2,5', '0', '', '1e3', 'abc', '020', '100001', '-3'])
    assert.ok(expectedMembersProblem(bad), bad);
  assert.match(expectedMembersProblem('2.5') as string, /whole number/);
  assert.equal(expectedMembersProblem('25'), null);
  assert.equal(expectedMembersProblem(' 20 '), null);
  const e = validateStep(1, input({ expectedMembers: '2.5' }), Date.now());
  assert.match(e.expectedMembers as string, /2\.5/);
  assert.equal(
    validateStep(1, input({ expectedMembers: '25' }), Date.now()).expectedMembers,
    undefined,
  );
});

test('13C: incomplete drafts say "Recipient not selected"; invitations read well without a name', () => {
  assert.equal(recipientLabel(input({ recipientName: '  ' })), NO_RECIPIENT);
  assert.equal(recipientLabel(input({ recipientKind: 'self' })), 'Dorcas (you)');
  const nameless = recipientWho(input({ recipientName: '' }));
  assert.equal(nameless.who, 'the recipient');
  assert.equal(nameless.Who, 'The recipient');
  assert.equal(recipientWho(input()).who, 'Pastor Bello');
  const d = drafts.createDraft(input({ recipientName: '' }), 3);
  assert.equal(summaryFromDraft(d).recipient, NO_RECIPIENT);
});

test('13C: one collection can be organized, contributed to and received, and is listed once under All', () => {
  const seeds = seedSummaries();
  const wedding = seeds.find((s) => s.id === 'demo-wedding');
  assert.deepEqual(wedding?.roles, ['organizing', 'contributing']);
  assert.ok(filterCollections(seeds, 'organizing').includes(wedding!));
  assert.ok(filterCollections(seeds, 'contributing').includes(wedding!));
  assert.ok(!filterCollections(seeds, 'receiving').includes(wedding!));
  assert.equal(filterCollections(seeds, 'all').filter((s) => s.id === 'demo-wedding').length, 1);
  const self = drafts.createDraft(input({ recipientKind: 'self', recipientName: '' }), 4);
  assert.deepEqual(rolesForDraft(self, true), ['organizing', 'contributing', 'receiving']);
  const s = summaryFromDraft(self, true);
  const list = [s];
  for (const f of ['all', 'organizing', 'contributing', 'receiving'] as const)
    assert.equal(filterCollections(list, f).length, 1, f);
  assert.equal(filterCollections(list, 'drafts').length, 1);
});

// ----------------------------------------------------------------------- recipient journey
test('recipient: accept, confirm, revoke, expire and decline follow the lifecycle', async () => {
  const i = input();
  const res = await freezeTerms(i);
  assert.ok(res.ok);
  let d = drafts.createDraft(i, 4);
  d = drafts.saveDraft(
    {
      ...d,
      state: apply(d, 'send_invitation'),
      frozen: res.ok ? res.frozen : undefined,
      invitation: { sentAt: '', expiresAt: new Date(Date.now() + 5e6).toISOString(), round: 1 },
    },
    d.revision,
  );
  // decline is an application-level response: state stays pending, terms untouched
  const declined = drafts.saveDraft({ ...d, declinedAt: new Date().toISOString() }, d.revision);
  assert.equal(declined.state, 'invitation_pending');
  d = drafts.saveDraft({ ...declined, declinedAt: undefined }, declined.revision); // re-invited
  assert.equal(
    statusView(declined.state, { self: false, recipient: 'Bello', declined: true }).label,
    'Declined',
  );
  assert.throws(() => apply(declined, 'acceptance_confirmed'), KeoError);
  // accept: pending until the network confirms
  let s = apply(d, 'submit_acceptance');
  assert.equal(s, 'acceptance_pending');
  d = drafts.saveDraft({ ...d, state: s, acceptedAt: 'x' }, d.revision);
  s = apply(d, 'acceptance_confirmed');
  d = drafts.saveDraft({ ...d, state: s }, d.revision);
  assert.equal(d.state, 'accepted');
  // revoke: still live until confirmed (D34), then revoked and re-invitable
  s = apply(d, 'submit_revocation');
  assert.equal(s, 'revocation_pending');
  d = drafts.saveDraft({ ...d, state: s }, d.revision);
  assert.equal(apply(d, 'revocation_failed'), 'accepted');
  d = drafts.saveDraft({ ...d, state: apply(d, 'revocation_confirmed') }, d.revision);
  assert.equal(d.state, 'revoked');
  assert.equal(apply(d, 'send_invitation'), 'invitation_pending');
  // acceptance can never be revoked once active; terms stay locked throughout
  assert.throws(
    () => drafts.saveDraft({ ...d, input: { ...d.input, amount: '1' } }, d.revision),
    KeoError,
  );
  // expiry
  const pending: Draft = {
    ...d,
    state: 'invitation_pending',
    invitation: { sentAt: '', expiresAt: new Date(Date.now() - 1000).toISOString(), round: 1 },
  };
  assert.equal(reconcile(pending, Date.now()).state, 'approval_expired');
});

test('recipient: a self-collection has no invitation and needs no check code', async () => {
  const d = drafts.createDraft(input({ recipientKind: 'self', recipientName: '' }), 4);
  assert.throws(() => apply(d, 'send_invitation'), KeoError);
  assert.equal(apply(d, 'submit_acceptance'), 'acceptance_pending');
  const { ctx } = await activeCtx({ recipientKind: 'self', recipientName: '' });
  assert.equal(ctx.recipientIsOrganizer, true);
  assert.equal(ctx.recipient, 'Dorcas');
});

// -------------------------------------------------------------------------- wedding fixture
test('wedding fixture reconciles: 33.75 USDC, ₦54,000, 20 payments, 19 contributors', () => {
  const ctx = ctxForWedding();
  const acc = accountingFor(ctx, emptyPart());
  assert.equal(acc.collectedBase, 337_500_000n);
  assert.equal(estimateText(acc.collectedBase, 'NGN'), '₦54,000');
  assert.equal(acc.transactionCount, 20);
  assert.equal(acc.contributorCount, 19);
  assert.equal(acc.meetingRuleCount, 18);
  assert.equal(ctx.organizerMember, '1', 'Dorcas is member 1');
  assert.equal(estimateText(paidBy(acc, '1'), 'NGN'), '₦3,000');
});

test('organizer contributing: reuses their member number, counts once, headcount unchanged', () => {
  const ctx = ctxForWedding();
  let part = emptyPart();
  const j = joinMember(ctx, part, 'organizer', 'ignored', '2026-12-17T10:00:00Z');
  assert.equal(j.number, '1'); // Dorcas already is member 1: no second number
  part = j.part;
  for (const amount of [12_500_000n, 5_000_000n]) part = pay(ctx, part, '1', amount).part;
  const acc = accountingFor(ctx, part);
  assert.equal(acc.contributorCount, 19, 'Dorcas is counted once');
  assert.equal(acc.transactionCount, 22);
  assert.equal(acc.expectedMembers, 20, 'headcount is never changed');
  assert.equal(acc.collectedBase, 337_500_000n + 17_500_000n);
  assert.equal(
    accountingFor(ctx, emptyPart()).collectedBase,
    337_500_000n,
    'base fixture untouched',
  );
});

test('organizer in a new collection gets one number, reused for every payment', async () => {
  const { ctx } = await activeCtx();
  let part = emptyPart();
  const a = joinMember(ctx, part, 'organizer', 'Dorcas', '2026-12-17T10:00:00Z');
  part = a.part;
  assert.equal(a.number, '1');
  const again = joinMember(ctx, part, 'organizer', 'Dorcas', '2026-12-17T10:00:00Z');
  assert.equal(again.created, false);
  assert.equal(again.number, '1');
  part = pay(ctx, part, '1', 12_500_000n).part;
  part = pay(ctx, part, '1', 12_500_000n).part;
  const acc = accountingFor(ctx, part);
  assert.equal(acc.contributorCount, 1);
  assert.equal(acc.expectedMembers, 10);
  const c = join(ctx, part, 'Tolu');
  assert.equal(c.number, '2');
});

test('returning contributors are recognised and keep one member number', () => {
  const ctx = ctxForWedding();
  let part = continueAs(ctx, emptyPart(), 'contributor', '4'); // Yusuf, paid twice already
  assert.equal(joinMember(ctx, part, 'contributor', 'Someone', '').number, '4');
  assert.equal(accountingFor(ctx, part).members.find((m) => m.memberNumber === '4')?.payments, 2);
  part = pay(ctx, part, '4', 5_000_000n).part;
  assert.equal(accountingFor(ctx, part).members.find((m) => m.memberNumber === '4')?.payments, 3);
  assert.equal(accountingFor(ctx, part).contributorCount, 19);
  assert.throws(() => continueAs(ctx, part, 'contributor', '99'), KeoError);
  const fresh = join(ctx, emptyPart(), 'Tolu');
  assert.equal(fresh.number, '21');
});

// ------------------------------------------------------------------------ contribution types
const typed = (text: string): Selection => ({ kind: 'typed', text });

test('Fixed: only the exact outstanding amount; nothing once paid', async () => {
  const { ctx } = await activeCtx({ type: 'fixed', amount: '5000' });
  const exact = planContribution(ctx, 0n, { kind: 'exact' }, 'NGN');
  assert.ok(exact.ok && exact.base === ctx.terms.amountBase);
  assert.equal(planContribution(ctx, 0n, typed('10'), 'NGN').ok, false);
  const done = planContribution(ctx, ctx.terms.amountBase as bigint, { kind: 'exact' }, 'NGN');
  assert.ok(!done.ok && done.field === 'closed');
  const j = join(ctx, emptyPart());
  const part = pay(ctx, j.part, j.number, ctx.terms.amountBase as bigint).part;
  assert.equal(accountingFor(ctx, part).members[0]?.status, 'complete');
  assert.throws(() => pay(ctx, part, j.number, ctx.terms.amountBase as bigint), KeoError);
  assert.throws(() => pay(ctx, join(ctx, emptyPart()).part, '1', 1n), KeoError, 'wrong amount');
});

test('Minimum: below the minimum is refused with the exact figure; more is welcome; cumulative', async () => {
  const { ctx } = await activeCtx(); // ₦2,000 minimum = 1.25 test USDC
  const low = planContribution(ctx, 0n, typed('1000'), 'NGN');
  assert.ok(!low.ok && /1\.25 test USDC/.test(low.message));
  const exact = planContribution(ctx, 0n, { kind: 'exact' }, 'NGN');
  assert.ok(exact.ok && exact.base === 12_500_000n);
  assert.ok(planContribution(ctx, 0n, typed('5000'), 'NGN').ok);
  // cumulative: after paying 0.75, only 0.50 more is needed
  const paid = 7_500_000n;
  const need = planContribution(ctx, paid, { kind: 'exact' }, 'NGN');
  assert.ok(need.ok && need.base === 5_000_000n);
  const tooLow = planContribution(ctx, paid, typed('400'), 'NGN');
  assert.ok(!tooLow.ok && /so far/.test(tooLow.message));
  // after the minimum is met any positive amount is allowed
  assert.ok(planContribution(ctx, 12_500_000n, typed('100'), 'NGN').ok);
  assert.equal(planContribution(ctx, 12_500_000n, { kind: 'exact' }, 'NGN').ok, false);
  // A partial amount can only arrive from outside the app (guided payments never start below the
  // minimum); it is classified, never rejected, and the guided top-up is exactly what is missing.
  const outside = {
    ...ctx,
    baseMembers: [{ memberNumber: '1', name: 'Early' }],
    baseTransfers: [
      {
        id: 'ext-1',
        name: 'transfer',
        to: POT,
        contractId: ASSET.contractId,
        asset: sep11(ASSET),
        muxed: { type: 'ScValU64', value: '1' },
        amount: 7_500_000n,
      },
    ],
  };
  let part = emptyPart();
  assert.equal(accountingFor(outside, part).members[0]?.status, 'below-minimum');
  part = pay(outside, part, '1', 5_000_000n).part;
  assert.equal(accountingFor(outside, part).members[0]?.status, 'complete');
  assert.equal(accountingFor(outside, part).contributorCount, 1, 'one person, two payments');
  assert.throws(() => pay(outside, part, '1', 1n), KeoError, 'below the floor');
});

test('Flexible: any positive amount, no minimum, goal is informational', async () => {
  const { ctx } = await activeCtx({ type: 'flexible', amount: '', goal: '500000' });
  assert.ok(ctx.terms.goalBase !== null);
  const tiny = planContribution(ctx, 0n, typed('10'), 'NGN');
  assert.ok(!tiny.ok && /smallest/.test(tiny.message));
  for (const t of ['500', '20', '12345.67'])
    assert.ok(planContribution(ctx, 0n, typed(t), 'NGN').ok, t);
  for (const t of ['', '0', '-5', '1,50', '2e3', 'abc', '99999999999'])
    assert.equal(planContribution(ctx, 0n, typed(t), 'NGN').ok, false, t);
  assert.equal(planContribution(ctx, 0n, { kind: 'exact' }, 'NGN').ok, false);
  const j = join(ctx, emptyPart());
  const part = pay(ctx, j.part, j.number, 1_000_000n).part;
  const acc = accountingFor(ctx, part);
  assert.equal(acc.members[0]?.status, 'contributed');
  assert.equal(acc.collectedBase, 1_000_000n, 'a goal never blocks or alters contributions');
});

// ----------------------------------------------------------------------------- currency
test('display currency never changes what is owed; conversions keep the same USDC amount', async () => {
  const { ctx } = await activeCtx();
  const bases = (['NGN', 'GBP', 'USD', 'EUR'] as const).map((c) => {
    const p = planContribution(ctx, 0n, { kind: 'exact' }, c);
    assert.ok(p.ok);
    return p.ok ? p.base : 0n;
  });
  assert.deepEqual(new Set(bases.map(String)), new Set(['12500000']));
  assert.equal(convertTyped('2000', 'NGN', 'NGN'), '2000');
  assert.equal(convertTyped('2000', 'NGN', 'GBP'), '1');
  assert.equal(convertTyped('1', 'GBP', 'NGN'), '2000');
  assert.equal(convertTyped('abc', 'NGN', 'GBP'), '');
  assert.equal(estimateText(12_500_000n, 'USD'), '$1.25');
});

// ------------------------------------------------------- duplicates, uncertainty, failure
test('duplicate submissions never create a second payment', async () => {
  const { ctx } = await activeCtx({ type: 'flexible', amount: '' });
  const j = join(ctx, emptyPart());
  const first = pay(ctx, j.part, j.number, 1_000_000n, 'confirm', 'same-key');
  const second = pay(ctx, first.part, j.number, 1_000_000n, 'confirm', 'same-key');
  assert.equal(second.duplicate, true);
  assert.equal(second.part.attempts.length, 1);
  assert.equal(accountingFor(ctx, second.part).transactionCount, 1);
});

test('pending and uncertain payments are not counted and block paying again', async () => {
  const { ctx } = await activeCtx({ type: 'flexible', amount: '' });
  const j = join(ctx, emptyPart());
  for (const outcome of ['pending', 'uncertain'] as const) {
    const r = pay(ctx, j.part, j.number, 1_000_000n, outcome);
    const acc = accountingFor(ctx, r.part);
    assert.equal(acc.collectedBase, 0n);
    assert.equal(acc.contributorCount, 0);
    assert.ok(openAttempt(r.part, j.number));
    assert.throws(() => pay(ctx, r.part, j.number, 1_000_000n), /still being checked/);
    const settled = resolveAttempt(r.part, r.attempt.id, 'confirmed', '2026-12-17T11:00:00Z');
    assert.equal(accountingFor(ctx, settled).collectedBase, 1_000_000n);
    assert.throws(() => resolveAttempt(settled, r.attempt.id, 'failed', ''), KeoError);
    const failed = resolveAttempt(r.part, r.attempt.id, 'failed', '2026-12-17T11:00:00Z');
    assert.equal(accountingFor(ctx, failed).collectedBase, 0n);
    assert.ok(pay(ctx, failed, j.number, 1_000_000n).attempt, 'a failed payment can be retried');
  }
});

test('a failed payment counts for nothing; a collection that is not open takes nothing', async () => {
  const { ctx } = await activeCtx({ type: 'flexible', amount: '' });
  const j = join(ctx, emptyPart());
  const f = pay(ctx, j.part, j.number, 1_000_000n, 'fail');
  assert.equal(accountingFor(ctx, f.part).transactionCount, 0);
  assert.throws(() => pay({ ...ctx, active: false }, j.part, j.number, 1_000_000n), /not open/);
});

// ----------------------------------------------------------------------------- privacy
test('public and contributor views never expose other people’s amounts or names', () => {
  const ctx = ctxForWedding();
  const acc = accountingFor(ctx, emptyPart());
  const pub = projectCollection('public', acc, null);
  assert.deepEqual(Object.keys(pub.aggregate).sort(), [
    'collectedBase',
    'heldBase',
    'releasedBase',
    'transactionCount',
    'type',
  ]);
  assert.ok(!('own' in pub) && !('accounting' in pub));
  const mine = projectCollection('contributor', acc, '4');
  assert.equal(mine.role === 'contributor' && mine.own?.name, 'Yusuf');
  const json = JSON.stringify(mine, (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
  assert.ok(!/Benard|Assad|Hauwa/.test(json));
  const rec = projectCollection('recipient', acc, null);
  assert.ok(!('own' in rec) && !('accounting' in rec));
});

test('names are validated and the store holds no secrets or hashes', () => {
  const ctx = ctxForWedding();
  assert.throws(() => joinMember(ctx, emptyPart(), 'contributor', '   ', ''), KeoError);
  assert.throws(() => joinMember(ctx, emptyPart(), 'contributor', 'a'.repeat(41), ''), KeoError);
  assert.throws(() => joinMember(ctx, emptyPart(), 'contributor', 'bad\u0000name', ''), KeoError);
  const out = ps.updatePart('demo-wedding', (p) => {
    const j = join(ctx, p, 'Tolu');
    return { part: pay(ctx, j.part, j.number, 12_500_000n).part, result: j.number };
  });
  assert.equal(out, '21');
  const text = storage.getItem(ps.PARTICIPATION_KEY) as string;
  assert.ok(!/hash|secret|token|private|G[A-Z2-7]{55}/i.test(text));
});

// -------------------------------------------------------------------------- persistence
test('participation survives reload; corrupt or foreign storage is ignored', () => {
  const ctx = ctxForWedding();
  ps.updatePart('demo-wedding', (p) => {
    const j = join(ctx, p, 'Tolu');
    return { part: pay(ctx, j.part, j.number, 12_500_000n).part, result: null };
  });
  const again = ps.decode(storage.getItem(ps.PARTICIPATION_KEY) as string);
  assert.equal(again.byCode['demo-wedding']?.device.contributor, '21');
  assert.equal(again.byCode['demo-wedding']?.attempts.length, 1);
  assert.deepEqual(ps.decode('{nope').byCode, {});
  assert.deepEqual(
    ps.decode(
      JSON.stringify({ v: 1, byCode: { '../x': { members: [], attempts: [], device: {} } } }),
    ).byCode,
    {},
  );
  const bad = JSON.stringify({
    v: 1,
    byCode: { 'demo-wedding': { members: [], attempts: [{ id: 'x', base: '-5' }], device: {} } },
  });
  assert.deepEqual(ps.decode(bad).byCode, {});
  assert.throws(() => ps.updatePart('not a code', (p) => ({ part: p, result: null })), KeoError);
});

test('draft restoration keeps raw expected-contributors text for correction', () => {
  const d = drafts.createDraft(input({ expectedMembers: '2.5' }), 1);
  const back = drafts.getDraft(d.id) as Draft;
  assert.equal(back.input.expectedMembers, '2.5');
  assert.ok(validateStep(1, back.input, Date.now()).expectedMembers);
});
