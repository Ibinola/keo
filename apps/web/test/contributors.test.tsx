// D78: the reviewer's finding on the example wedding, end to end. One more person joined and paid,
// so 20 people had contributed where 20 were expected, while Hauwa had joined and paid nothing. The
// pages said "20 of 20 contributed" over a full bar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup as html } from 'react-dom/server';
import { contributorFacts, projectCollection, type CollectionType } from '@keo/shared';
import { friendPays, payOut } from '../src/lib/practice';
import { settle } from '../src/lib/draft';
import { Progress } from '../src/components/contribute/Journey';
import { CollectionCard } from '../src/components/organizer/Collections';
import { PracticeMoney } from '../src/components/practice/PracticeMoney';
import { ContributionProgress } from '../src/components/ui/Keo';
import { seedSummaries, withLiveProgress } from '../src/lib/collections';
import {
  accountingFor,
  ctxForWedding,
  emptyPart,
  joinMember,
  submitAttempt,
  type Ctx,
  type Part,
} from '../src/lib/participation';

const NOW = '2026-12-27T10:00:00.000Z';
const text = (s: string) =>
  s
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const bar = (s: string) => Number(/aria-valuenow="(\d+)"/.exec(s)![1]);

/** Bola opens the link, joins and pays ₦2,500, as the reviewer did. */
function bolaPays(ctx: Ctx): Part {
  const joined = joinMember(ctx, emptyPart(), 'contributor', 'Bola', NOW);
  return submitAttempt(ctx, joined.part, {
    id: 'bola-1',
    key: 'bola-1',
    memberNumber: joined.number,
    base: 15_625_000n,
    enteredMinor: 250_000n,
    currency: 'NGN',
    outcome: 'confirm',
    nowIso: NOW,
  }).part;
}

test('as many people paid as were expected while one who joined has not: no screen says all have', () => {
  const ctx = ctxForWedding();
  const part = bolaPays(ctx);
  const acc = accountingFor(ctx, part);
  // The accounting was right and is unchanged: it is what the screens made of it that was wrong.
  assert.deepEqual(
    [acc.contributorCount, acc.expectedMembers, acc.registeredMembers, acc.meetingRuleCount],
    [20, 20, 21, 19],
  );
  assert.equal(acc.participationBps, 10_000);
  assert.equal(acc.members.find((m) => m.name === 'Hauwa')!.paidBase, 0n);

  const seed = seedSummaries().find((s) => s.id === 'demo-wedding')!;
  const card = html(
    <CollectionCard c={withLiveProgress(seed, null, { v: 1, byCode: { 'demo-wedding': part } })} />,
  );
  const organizer = html(<Progress ctx={ctx} part={part} number="1" organizer />);
  const contributor = html(<Progress ctx={ctx} part={part} number="4" />);
  const visitor = html(<Progress ctx={ctx} part={part} number={undefined} />);
  const money = html(<PracticeMoney ctx={ctx} part={part} as="organizer" />);

  for (const page of [card, organizer, contributor, visitor, money])
    assert.ok(!/20 of (the )?20|everyone|all paid/i.test(page), text(page));

  assert.match(
    text(card),
    /20 people contributed 20 contributors expected 2 still below the minimum/,
  );
  assert.match(
    text(organizer),
    /20 people contributed Reached the minimum 19 Based on people who joined Joined 21 Joined, still below the minimum 2 Contributors expected 20/,
  );
  assert.equal(bar(organizer), 90);
  assert.match(text(money), /People who contributed 20 Contributors expected 20/);

  // A contributor sees the counts their role allows, without how many are left.
  assert.match(
    text(contributor),
    /20 people contributed Reached the minimum 19 Based on people who joined Joined 21 Contributors expected 20/,
  );
  // Somebody who only has the link sees totals: no count of people at all (D59).
  assert.ok(!/people contributed|Joined|expected|progressbar/.test(visitor), text(visitor));
});

test('each role: the counts it may see, and never a name or an amount', () => {
  const ctx = ctxForWedding();
  const acc = accountingFor(ctx, emptyPart());
  for (const role of ['organizer', 'recipient', 'contributor'] as const) {
    const { aggregate } = projectCollection(role, acc, '4');
    assert.ok('contributorCount' in aggregate);
    const out = text(
      html(
        <ContributionProgress
          facts={contributorFacts({ ...aggregate, expectedMembers: acc.expectedMembers })}
          organizer={role === 'organizer'}
        />,
      ),
    );
    assert.equal(/still below the minimum 2/.test(out), role === 'organizer', role);
    assert.ok(!/Hauwa|Obinna|USDC|₦/.test(out), out);
  }
});

test('Flexible: nobody is described as owing, whoever is looking', () => {
  const facts = {
    type: 'flexible' as CollectionType,
    expected: 3,
    joined: 4,
    contributed: 3,
    completed: null,
  };
  const out = html(<ContributionProgress facts={facts} organizer />);
  assert.equal(
    text(out),
    '3 people contributed Based on people who joined Joined 4 Contributors expected 3',
  );
  assert.equal(bar(out), 75, 'and the bar is not full while someone who joined has not given');
});

test('bar and spoken progress use the same basis, including empty collections', () => {
  for (const [joined, completed, percent, spoken, caption] of [
    [0, 0, 0, 'Nobody has joined yet', 'Nobody has joined yet'],
    [5, 5, 25, '25%. Based on expected contributors (20)', 'Based on expected contributors'],
    [20, 10, 50, '50%. Based on people who joined (20)', 'Based on people who joined'],
    [25, 20, 80, '80%. Based on people who joined (25)', 'Based on people who joined'],
  ] as const) {
    const out = html(
      <ContributionProgress
        facts={{ type: 'fixed', expected: 20, joined, contributed: completed, completed }}
      />,
    );
    assert.equal(bar(out), percent);
    assert.ok(out.includes(`aria-valuetext="${spoken}"`), out);
    assert.ok(text(out).includes(caption));
  }
});

test('a late gift separates waiting and sent amounts without revealing other people', () => {
  const ctx: Ctx = {
    ...ctxForWedding(),
    kind: 'local',
    code: 'new-practice',
    baseMembers: [],
    baseTransfers: [],
    lastMemberNumber: 0,
    organizerMember: null,
  };
  const view = (part: Part, role: 'recipient' | 'organizer' | 'contributor') =>
    html(<PracticeMoney ctx={ctx} part={part} as={role} />);
  const paid = bolaPays(ctx);
  assert.match(text(view(paid, 'recipient')), /All of it is waiting for you/);
  const sent = payOut(ctx, paid, 'organizer', 'first', new Date(NOW));
  assert.match(text(view(sent, 'organizer')), /All of it has been sent to Nafiu/);
  const late = friendPays(ctx, sent, 'late', NOW);
  const acc = accountingFor(ctx, late);
  const organizer = view(late, 'organizer');
  assert.match(organizer, /Bola/);
  for (const role of ['contributor', 'recipient'] as const) {
    const markup = view(late, role);
    assert.doesNotMatch(markup, /Bola|k-person__who/);
    assert.match(markup, /k-loom-gift/);
    const who = role === 'recipient' ? 'you' : 'Nafiu';
    const lines = text(markup).split('Sent to ' + who);
    assert.ok(lines[0]?.includes(settle(acc.collectedBase)));
    const [out, waiting] = lines[1]!.split('Waiting for ' + who);
    assert.ok(out?.includes(settle(acc.releasedBase)));
    assert.ok(waiting?.includes(settle(acc.heldBase)));
  }
});
