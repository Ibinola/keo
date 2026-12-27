// D78: who contributed, who did what was asked, who joined and how many were expected are separate
// facts. The reviewer saw "20 of 20 contributed" while somebody who had joined had paid nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CIRCLE_TESTNET_USDC,
  computeAccounting,
  contributedText,
  contributorFacts,
  expectedText,
  notCompleted,
  progressBps,
  sep11,
  type CollectionType,
} from '../src/index';

const POT = `C${'A'.repeat(55)}`;
const U = 10_000_000n;

/** What each person who joined has paid, in the order they joined. The amount asked is 2 USDC. */
function facts(type: CollectionType, paid: bigint[], expected: number) {
  const acc = computeAccounting({
    terms: {
      type,
      asset: CIRCLE_TESTNET_USDC,
      amountBase: type === 'flexible' ? null : 2n * U,
      goalBase: null,
      expectedMembers: expected,
    },
    pot: POT,
    members: paid.map((_, i) => ({ memberNumber: String(i + 1), name: `P${i + 1}` })),
    transfers: paid.flatMap((amount, i) =>
      amount === 0n
        ? []
        : [
            {
              id: `e${i}`,
              name: 'transfer',
              to: POT,
              contractId: CIRCLE_TESTNET_USDC.contractId,
              asset: sep11(CIRCLE_TESTNET_USDC),
              muxed: { type: 'ScValU64', value: String(i + 1) },
              amount,
            },
          ],
    ),
  });
  return { acc, f: contributorFacts(acc) };
}

const RULE = ['fixed', 'minimum'] as const;

test('the words never set a count against the expected number', () => {
  assert.deepEqual([0, 1, 20].map(contributedText), [
    '0 people contributed',
    '1 person contributed',
    '20 people contributed',
  ]);
  assert.deepEqual([1, 20].map(expectedText), [
    '1 contributor expected',
    '20 contributors expected',
  ]);
});

test('fewer than expected: the bar shows who did what was asked, out of everyone expected', () => {
  for (const type of RULE) {
    const { f } = facts(type, [2n * U, 2n * U], 4);
    assert.deepEqual([f.contributed, f.completed, f.joined, f.expected], [2, 2, 2, 4]);
    assert.equal(notCompleted(f), 0);
    assert.equal(progressBps(f), 5000);
  }
  assert.equal(progressBps(facts('flexible', [U], 4).f), 2500);
});

test('exactly as many as expected: full only if everyone who joined did what was asked', () => {
  for (const type of RULE) {
    assert.equal(progressBps(facts(type, [2n * U, 2n * U], 2).f), 10_000);

    // As many people paid as were expected, and one more joined without paying.
    const { acc, f } = facts(type, [2n * U, 2n * U, 0n], 2);
    assert.equal(f.contributed, f.expected);
    assert.equal(acc.participationBps, 10_000, 'the accounting is unchanged');
    assert.equal(notCompleted(f), 1);
    assert.equal(progressBps(f), 6666);
  }
  assert.equal(progressBps(facts('flexible', [U, U, 0n], 2).f), 6666);
});

test('more than expected: nobody is turned away and the bar never passes full', () => {
  for (const type of ['fixed', 'minimum', 'flexible'] as const) {
    const { acc, f } = facts(type, [2n * U, 2n * U, 2n * U], 2);
    assert.deepEqual([f.contributed, f.joined, f.expected], [3, 3, 2]);
    assert.equal(acc.collectedBase, 6n * U);
    assert.equal(progressBps(f), 10_000);
  }
});

test('joined and paid nothing: counted as joined, never as having contributed', () => {
  for (const type of RULE) {
    const { f } = facts(type, [2n * U, 0n, 0n], 3);
    assert.deepEqual([f.contributed, f.joined, notCompleted(f)], [1, 3, 2]);
  }
  const { f } = facts('flexible', [2n * U, 0n, 0n], 3);
  assert.deepEqual([f.contributed, f.joined], [1, 3]);
  assert.equal(notCompleted(f), null, 'nobody owes in a Flexible collection');
});

test('part payments: contributed, but not done with what was asked', () => {
  for (const type of RULE) {
    const { f } = facts(type, [2n * U, U, 1n], 3);
    assert.deepEqual([f.contributed, f.completed, notCompleted(f)], [3, 1, 2]);
    assert.equal(progressBps(f), 3333);
  }
});

test('nobody has joined, or nobody was expected: an empty bar, not a crash', () => {
  assert.equal(progressBps(facts('fixed', [], 3).f), 0);
  assert.equal(
    progressBps({ type: 'fixed', expected: 0, joined: 0, contributed: 0, completed: 0 }),
    0,
  );
});
