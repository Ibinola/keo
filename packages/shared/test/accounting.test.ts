import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  computeAccounting,
  classifyTransfer,
  guidedContributionBounds,
  validateGuidedContribution,
  KeoError,
  CIRCLE_TESTNET_USDC,
  keotestAsset,
  sep11,
  type AccountingTerms,
  type NormalizedTransfer,
  type MemberRef,
  projectCollection,
  can,
  resolveRole,
} from '../src/index';
// E3's validated experiment code: the parity test proves one classification rule, not two.
import {
  classify as e3Classify,
  accumulate as e3Accumulate,
  summarize as e3Summarize,
  POT,
  TOKEN,
  ASSET,
} from '../../../experiments/e3/lib.mjs';

const U = CIRCLE_TESTNET_USDC;
const POTX = 'CPOT';
const members: MemberRef[] = ['1', '2', '3', '4'].map((n) => ({ memberNumber: n, name: `M${n}` }));
let seq = 0;
const tx = (
  member: string | null,
  amount: bigint,
  o: Partial<NormalizedTransfer> = {},
): NormalizedTransfer => ({
  id: `e${++seq}`,
  name: 'transfer',
  to: POTX,
  contractId: U.contractId,
  asset: sep11(U),
  muxed: member === null ? null : { type: 'ScValU64', value: member },
  amount,
  ...o,
});
const terms = (
  type: AccountingTerms['type'],
  amountBase: bigint | null,
  goalBase: bigint | null = null,
): AccountingTerms => ({ type, asset: U, amountBase, goalBase, expectedMembers: 4 });
const run = (t: AccountingTerms, transfers: NormalizedTransfer[], extra = {}) =>
  computeAccounting({ terms: t, pot: POTX, members, transfers, ...extra });
const code = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return (e as KeoError).code;
  }
  return null;
};
const st = (a: ReturnType<typeof run>, n: string) =>
  a.members.find((m) => m.memberNumber === n)!.status;

test('Fixed: partial, complete, excessive and awaiting are separate; overpayment is preserved', () => {
  const a = run(terms('fixed', 100n), [tx('1', 40n), tx('1', 60n), tx('2', 30n), tx('3', 150n)]);
  assert.deepEqual(
    ['1', '2', '3', '4'].map((n) => st(a, n)),
    ['complete', 'partial', 'excessive', 'awaiting'],
  );
  assert.equal(a.members[2]!.overpaidBase, 50n);
  assert.equal(a.members[1]!.outstandingBase, 70n);
  assert.equal(a.meetingRuleCount, 2); // complete + excessive
  assert.equal(a.collectedBase, 280n); // overpayment is held, not assumed refunded
  assert.equal(a.baselineBase, 400n);
});

test('Minimum: cumulative payments reach the minimum; higher is fine; below-minimum is separate', () => {
  const a = run(terms('minimum', 100n), [tx('1', 60n), tx('1', 40n), tx('2', 99n), tx('3', 500n)]);
  assert.deepEqual(
    ['1', '2', '3', '4'].map((n) => st(a, n)),
    ['complete', 'below-minimum', 'complete', 'awaiting'],
  );
  assert.equal(a.meetingRuleCount, 2);
  assert.equal(a.contributorCount, 3);
  assert.equal(a.memberPaymentCount, 4);
});

test('Flexible: no rule, no debt', () => {
  const a = run(terms('flexible', null, 1000n), [tx('1', 1n), tx('2', 500n)]);
  assert.deepEqual(
    ['1', '2', '3'].map((n) => st(a, n)),
    ['contributed', 'contributed', 'awaiting'],
  );
  assert.equal(
    a.members.every((m) => m.outstandingBase === null),
    true,
  );
  assert.equal(a.meetingRuleCount, null);
  assert.equal(a.ruleCompletionBps, null);
  assert.equal(a.baselineBase, null);
  assert.equal(a.goalProgressBps, 5010); // informational; may be anything
});

test('transaction count, contributor count, members and rule-meeting members are distinct', () => {
  const a = run(terms('minimum', 10n), [
    tx('1', 5n),
    tx('1', 5n),
    tx('1', 5n),
    tx('2', 1n),
    tx(null, 7n),
    tx('99', 3n),
  ]);
  assert.equal(a.transactionCount, 6);
  assert.equal(a.memberPaymentCount, 4);
  assert.equal(a.contributorCount, 2);
  assert.equal(a.registeredMembers, 4);
  assert.equal(a.meetingRuleCount, 1);
  assert.deepEqual(a.unassigned, { payments: 1, totalBase: 7n });
  assert.deepEqual(a.unknownMembers, [{ memberNumber: '99', payments: 1, totalBase: 3n }]);
  assert.equal(a.collectedBase, 26n); // unassigned and unknown still sit in the pot
});

test('replays never double-count and assets stay isolated', () => {
  const k = keotestAsset('GK', 'CK');
  const base = [tx('1', 10n), tx('2', 20n)];
  const foreign = tx('1', 99_999n, { contractId: k.contractId, asset: sep11(k) });
  const a = run(terms('minimum', 10n), [...base, ...base, foreign, foreign]);
  assert.equal(a.duplicatesIgnored, 3);
  assert.equal(a.transactionCount, 2);
  assert.equal(a.collectedBase, 30n);
  assert.deepEqual(a.foreignAssets, [
    { contractId: 'CK', asset: sep11(k), payments: 1, rawAmount: 99_999n },
  ]);
  // Same code and issuer but another contract is a foreign asset, never settlement.
  const lookalike = tx('1', 5n, { contractId: 'COTHER' });
  assert.equal(run(terms('minimum', 10n), [lookalike]).collectedBase, 0n);
  // Transfers to other addresses are ignored entirely.
  assert.equal(run(terms('minimum', 10n), [tx('1', 5n, { to: 'CELSE' })]).transactionCount, 0);
});

test('collected, released and held stay distinct; multiple releases and late funds', () => {
  const t = terms('flexible', null);
  const a = run(t, [tx('1', 100n), tx('2', 50n), tx('3', 25n)], {
    releases: [
      { id: 'r1', amountBase: 150n },
      { id: 'r1', amountBase: 150n },
    ], // duplicate ignored
    onChainBalanceBase: 25n,
  });
  assert.deepEqual([a.collectedBase, a.releasedBase, a.heldBase], [175n, 150n, 25n]);
  assert.equal(a.balanceDiffers, false);
  const late = run(t, [tx('1', 100n), tx('2', 50n), tx('3', 25n), tx('4', 5n)], {
    releases: [
      { id: 'r1', amountBase: 150n },
      { id: 'r2', amountBase: 30n },
    ],
    onChainBalanceBase: 0n,
  });
  assert.deepEqual([late.collectedBase, late.releasedBase, late.heldBase], [180n, 180n, 0n]);
  const lagging = run(t, [tx('1', 100n)], { onChainBalanceBase: 90n });
  assert.equal(lagging.balanceDiffers, true); // projection never overrides the chain
  assert.equal(
    run(t, [tx('1', 1n)], { releases: [{ id: 'x', amountBase: 5n }] }).inconsistent,
    true,
  );
});

test('goals are informational: reaching or missing one changes nothing about accounting', () => {
  const none = run(terms('flexible', null, 1_000_000n), [tx('1', 1n)]);
  const over = run(terms('flexible', null, 1n), [tx('1', 10n)]);
  assert.equal(none.goalProgressBps, 0);
  assert.equal(over.goalProgressBps, 100_000);
  assert.equal(none.inconsistent || over.inconsistent, false);
});

test('guided contribution bounds per type (K09)', () => {
  const fx = terms('fixed', 100n),
    mn = terms('minimum', 100n),
    fl = terms('flexible', null);
  assert.deepEqual(guidedContributionBounds(fx, 40n), {
    minBase: 60n,
    maxBase: 60n,
    allowed: true,
  });
  assert.equal(guidedContributionBounds(fx, 100n).allowed, false);
  assert.equal(
    code(() => validateGuidedContribution(fx, 40n, 61n)),
    'CONTRIBUTION_TOO_HIGH',
  );
  assert.equal(
    code(() => validateGuidedContribution(fx, 40n, 59n)),
    'CONTRIBUTION_TOO_LOW',
  );
  assert.equal(validateGuidedContribution(fx, 40n, 60n), 60n);
  assert.equal(guidedContributionBounds(mn, 40n).minBase, 60n);
  assert.equal(guidedContributionBounds(mn, 40n).maxBase, null);
  assert.equal(validateGuidedContribution(mn, 40n, 9_999_999_999n), 9_999_999_999n);
  assert.equal(guidedContributionBounds(mn, 150n).minBase, 100_000n); // met: any further amount from 0.01
  assert.equal(
    code(() => validateGuidedContribution(fl, 0n, 99_999n)),
    'CONTRIBUTION_TOO_LOW',
  );
  assert.equal(validateGuidedContribution(fl, 0n, 100_000n), 100_000n);
});

test('role-based visibility: each role receives only its projection', () => {
  const a = run(terms('minimum', 10n), [tx('1', 10n), tx('2', 3n), tx(null, 7n)]);
  const facts = { organizerId: 'o', recipientId: 'r', memberUserIds: ['u1', 'u2'] };
  assert.equal(resolveRole({ ...facts, userId: null }), 'public');
  assert.equal(resolveRole({ ...facts, userId: 'o' }), 'organizer');
  assert.equal(resolveRole({ ...facts, userId: 'r' }), 'recipient');
  assert.equal(resolveRole({ ...facts, userId: 'u1' }), 'contributor');
  assert.equal(resolveRole({ ...facts, userId: 'stranger' }), 'public');
  assert.equal(
    resolveRole({ organizerId: 'o', recipientId: 'o', memberUserIds: [], userId: 'o' }),
    'organizer',
  );
  const pub = projectCollection('public', a, null);
  assert.deepEqual(Object.keys(pub.aggregate).sort(), [
    'collectedBase',
    'heldBase',
    'releasedBase',
    'transactionCount',
    'type',
  ]);
  assert.ok(!('accounting' in pub) && !('own' in pub));
  const rec = projectCollection('recipient', a, null);
  assert.ok(!('own' in rec) && !('accounting' in rec));
  const con = projectCollection('contributor', a, '2');
  assert.equal(con.role === 'contributor' && con.own?.paidBase, 3n);
  assert.equal(
    con.role === 'contributor' && projectCollection('contributor', a, '99').role === 'contributor'
      ? true
      : false,
    true,
  );
  const org = projectCollection('organizer', a, null);
  assert.equal(org.role === 'organizer' && org.accounting.unassigned.totalBase, 7n);
  assert.equal(can('public', 'members.view_all_amounts'), false);
  assert.equal(can('contributor', 'unassigned.view'), false);
  assert.equal(can('organizer', 'unassigned.view'), true);
});

// ---- Parity with E3 (experiments/e3/lib.mjs) ----
const e3Events = JSON.parse(
  readFileSync(new URL('../../../experiments/e3/events.sample.json', import.meta.url), 'utf8'),
) as NormalizedTransfer[];
const synthetic = [
  { ...e3Events[0]!, id: 'p1', muxed: { type: 'ScValU64', value: '2' } },
  { ...e3Events[0]!, id: 'p2', muxed: { type: 'ScValU64', value: '77' } },
  { ...e3Events[0]!, id: 'p3', muxed: { type: 'ScValString', value: 'x' } },
  { ...e3Events[0]!, id: 'p4', contractId: 'CFOREIGN', asset: 'native' },
  { ...e3Events[0]!, id: 'p5', to: 'CELSE' },
  { ...e3Events[0]!, id: 'p6', name: 'mint' },
];
test('classification equals the E3 experiment on its real events and on edge cases', () => {
  const known = new Set(['1', '2', '3']);
  const asset = { ...U, contractId: TOKEN, issuer: ASSET.split(':')[1] };
  for (const ev of [...e3Events, ...synthetic]) {
    assert.deepEqual(
      classifyTransfer(ev, known, { asset, pot: POT }),
      e3Classify(ev, known),
      ev.id,
    );
  }
  // Totals agree with E3's own summary of the real events.
  const e3 = e3Summarize(e3Accumulate(e3Events, known));
  const mine = computeAccounting({
    terms: { type: 'flexible', asset, amountBase: null, goalBase: null, expectedMembers: 3 },
    pot: POT,
    members: ['1', '2', '3'].map((n) => ({ memberNumber: n, name: n })),
    transfers: e3Events,
  });
  assert.equal(String(mine.collectedBase), e3.settlement.total);
  assert.equal(mine.transactionCount, e3.settlement.payments);
  assert.equal(String(mine.unassigned.totalBase), e3.settlement.unassigned.total);
});
