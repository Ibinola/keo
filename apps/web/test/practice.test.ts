import { clothFor } from '@keo/shared';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyInput, validateAll, type Draft, type DraftInput } from '../src/lib/draft';
import { demoDay, demoDayText, DEMO_WEDDING_DAYS } from '../src/lib/demo-dates';
import { seedSummaries, summaryFromDraft, withLiveProgress } from '../src/lib/collections';
import {
  accountingFor,
  ctxForDraft,
  ctxForWedding,
  emptyPart,
  type Part,
} from '../src/lib/participation';
import { parsePart } from '../src/lib/participation-store';
import {
  balanceOf,
  exampleInput,
  friendPays,
  guideFor,
  nextFriend,
  payoutDecision,
  payOut,
  screenFor,
} from '../src/lib/practice';

const NOW = Date.parse('2026-12-22T10:00:00Z');
const DAY = 86_400_000;
const iso = new Date(NOW).toISOString();

const draft = (state: Draft['state'], input: Partial<DraftInput> = {}): Draft => {
  const i = { ...exampleInput('Africa/Lagos', NOW), ...input };
  return {
    v: 1,
    id: 'abcdef123',
    createdAt: iso,
    updatedAt: iso,
    revision: 1,
    state,
    step: 4,
    input: i,
    ...(state === 'draft'
      ? {}
      : {
          frozen: {
            amountBase: i.type === 'flexible' ? '0' : '12500000',
            goalBase: '0',
            deadlineUnix: (NOW + 14 * DAY) / 1000,
            termsHash: 'ab'.repeat(32),
          } as Draft['frozen'],
          invitation: { sentAt: iso, expiresAt: iso, round: 1 },
        }),
  };
};
const open = (input: Partial<DraftInput> = {}) => {
  const ctx = ctxForDraft(draft('active', input));
  assert.ok(ctx);
  return ctx;
};
const paidBy = (ctx: ReturnType<typeof open>, n: number) => {
  let part: Part = emptyPart();
  for (let i = 0; i < n; i++) part = friendPays(ctx, part, `f${i}`, iso);
  return part;
};

test('practice strips count confirmed members once, ignoring pending and unmatched money', () => {
  const ctx = open();
  const part = paidBy(ctx, 2);
  const [first, second] = part.attempts;
  assert.ok(first && second);
  const acc = accountingFor(ctx, {
    ...part,
    attempts: [
      first,
      { ...first, id: 'repeat', key: 'repeat', base: '50000000' },
      { ...second, status: 'pending' },
      { ...second, id: 'unknown', key: 'unknown', memberNumber: '999' },
    ],
  });
  const cloth = clothFor({
    people: acc.contributorCount,
    closed: false,
    sent: acc.releasedBase > 0n,
    own: false,
  });
  assert.equal(cloth.form, 'loom');
  assert.equal(cloth.visible, 1);
});

test('the filled-in example is valid as it stands', () => {
  const input = { ...exampleInput('Africa/Lagos', NOW), acknowledged: true };
  assert.equal(validateAll(input, NOW), null);
  assert.equal(input.deadlineLocal, '2027-01-05T18:00');
  assert.deepEqual(Object.keys(input).sort(), Object.keys(emptyInput()).sort());
});

test('friends follow the rule of each collection type and are counted once', () => {
  for (const type of ['fixed', 'minimum', 'flexible'] as const) {
    const ctx = open({ type });
    const part = paidBy(ctx, 4);
    const acc = accountingFor(ctx, part);
    assert.equal(acc.contributorCount, 4);
    assert.equal(acc.transactionCount, 4);
    if (type === 'fixed') assert.equal(acc.collectedBase, 50_000_000n);
    if (type === 'minimum') assert.equal(acc.meetingRuleCount, 4);
    assert.ok(acc.collectedBase > 0n);
  }
});

test('friends stop at the expected number and never share a name with someone involved', () => {
  const ctx = open({ expectedMembers: '2', recipientName: 'Tunde' });
  assert.equal(nextFriend(ctx, emptyPart()), 'Amina');
  const part = paidBy(ctx, 2);
  assert.equal(nextFriend(ctx, part), null);
  assert.throws(() => friendPays(ctx, part, 'x', iso));
});

test('a payout requires a fresh review after a late contribution or intervening payout', () => {
  const ctx = open();
  const part = paidBy(ctx, 1);
  const review = { balance: balanceOf(ctx, part), count: 0 };
  const more = friendPays(ctx, part, 'late', iso);
  const at = new Date(NOW);
  assert.throws(() => payOut(ctx, more, 'organizer', 'p1', at, review), /changed/);
  const paid = payOut(ctx, part, 'organizer', 'p2', at, review);
  assert.equal(paid.payouts?.[0]?.base, review.balance.toString());
  const again = friendPays(ctx, paid, 'again', iso);
  const balance = balanceOf(ctx, again);
  assert.throws(
    () => payOut(ctx, again, 'contributor', 'p3', at, { balance, count: 0 }),
    /changed/,
  );
  assert.equal(
    balanceOf(ctx, payOut(ctx, again, 'contributor', 'p4', at, { balance, count: 1 })),
    0n,
  );
});

test('payout permission: organizer first, then anyone, never on an empty balance', () => {
  const ctx = open();
  const at = new Date(NOW);
  const may = (p: Part, who: 'organizer' | 'recipient' | 'contributor', now = NOW) =>
    payoutDecision(ctx, p, who, now).allowed;
  assert.equal(may(emptyPart(), 'organizer'), false);

  let part = paidBy(ctx, 2);
  assert.equal(may(part, 'organizer'), true);
  assert.equal(may(part, 'recipient'), false);
  assert.equal(may(part, 'contributor'), false);
  assert.throws(() => payOut(ctx, part, 'recipient', 'p0', at));
  // After closing, by the real date or by the demonstration control.
  assert.equal(may(part, 'recipient', NOW + 14 * DAY), true);
  assert.equal(may({ ...part, closed: true }, 'contributor'), true);

  const before = balanceOf(ctx, part);
  part = payOut(ctx, part, 'organizer', 'p1', at);
  assert.equal(balanceOf(ctx, part), 0n);
  assert.equal(accountingFor(ctx, part).releasedBase, before);
  assert.throws(() => payOut(ctx, part, 'organizer', 'p2', at), 'a repeated tap sends nothing');

  part = friendPays(ctx, part, 'late', iso);
  assert.equal(may(part, 'contributor'), true);
  part = payOut(ctx, part, 'contributor', 'p3', at);
  const acc = accountingFor(ctx, part);
  assert.equal(acc.releasedBase, acc.collectedBase);
  assert.equal(part.payouts!.length, 2);
});

test('stored payouts are checked on read; older saved data still loads', () => {
  const part = payOut(open(), paidBy(open(), 1), 'organizer', 'p1', new Date(NOW));
  assert.deepEqual(parsePart(JSON.parse(JSON.stringify(part))), part);
  assert.deepEqual(parsePart({ members: [], attempts: [], device: {} }), emptyPart());
  for (const bad of [
    { id: 'p', base: '-1', by: 'organizer', createdAt: iso },
    { id: 'p', base: '1', by: 'stranger', createdAt: iso },
    { id: 'p', base: 1, by: 'organizer', createdAt: iso },
  ])
    assert.equal(parsePart({ ...emptyPart(), payouts: [bad] }), null);
});

test('the guide always names a person who has a screen for the next step', () => {
  const states = [
    'draft',
    'invitation_pending',
    'acceptance_pending',
    'accepted',
    'active',
  ] as const;
  for (const state of states)
    for (const recipientKind of ['other', 'self'] as const) {
      if (recipientKind === 'self' && state === 'invitation_pending') continue; // no invitation
      const d = draft(state, { recipientKind });
      const g = guideFor(d, emptyPart());
      assert.ok(screenFor(d, g.who), `${state} (${recipientKind}): ${g.who}`);
    }
  const d = draft('active');
  const ctx = open();
  const steps: [Part, number, string][] = [
    [emptyPart(), 3, 'contributor'],
    [paidBy(ctx, 1), 4, 'organizer'],
    [payOut(ctx, paidBy(ctx, 1), 'organizer', 'p', new Date(NOW)), 5, 'contributor'],
  ];
  assert.equal(guideFor(d, emptyPart(), ctx.deadlineMs).done, 5);
  assert.equal(guideFor(d, { ...paidBy(ctx, 1), closed: true }, NOW).done, 4);
  for (const [part, done, who] of steps) {
    const g = guideFor(d, part, NOW);
    assert.deepEqual([g.done, g.who], [done, who]);
  }
});

test('open examples never show a closing date that has passed', () => {
  assert.equal(demoDayText(DEMO_WEDDING_DAYS, NOW), '5 Jan 2027');
  assert.equal(demoDay(0, NOW), Date.parse('2026-12-22T00:00:00Z'));
  assert.ok(ctxForWedding().deadlineMs > Date.now());
  for (const s of seedSummaries())
    if (s.state === 'active')
      assert.equal(Date.parse(s.closes) > Date.now(), s.closed !== true, `${s.title}: ${s.closes}`);
});

test('simulated money decides the tab: closed with a balance, paid out, archived, late money', () => {
  const d = draft('active', { deadlineLocal: '2027-01-05T18:00' });
  const ctx = ctxForDraft(d)!;
  const show = (part: Part, over: Partial<Draft> = {}) => {
    const x = { ...d, ...over };
    const s = withLiveProgress(summaryFromDraft(x), x, { v: 1, byCode: { [ctx.code]: part } });
    return [s.status.label, s.tab, s.tags.map((t) => t.label), s.mayArchive];
  };
  const paid = friendPays(ctx, emptyPart(), 'one', iso);
  assert.deepEqual(show(paid), ['Open', 'active', [], false]);
  const held = show({ ...paid, closed: true });
  assert.deepEqual([held[0], held[1], held[3]], ['Closed', 'active', false]);
  assert.match(String((held[2] as string[])[0]), /to send$/);
  const out = payOut(ctx, paid, 'organizer', 'p1', new Date(NOW));
  assert.deepEqual(show(out), ['Open', 'active', ['Paid out'], false]);
  const done = { ...out, closed: true };
  assert.deepEqual(show(done), ['Closed', 'history', ['Paid out'], true]);
  assert.deepEqual(show(done, { archivedAt: iso }), [
    'Closed',
    'history',
    ['Paid out', 'Archived'],
    false,
  ]);
  const late = friendPays(ctx, out, 'late', iso);
  assert.deepEqual(show(late), ['Open', 'active', ['2.50 test USDC to send'], false]);
  assert.deepEqual(show({ ...late, closed: true }, { archivedAt: iso }), [
    'Closed',
    'active',
    ['2.50 test USDC to send', 'Archived'],
    false,
  ]);
});
