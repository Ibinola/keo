import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAccounting,
  displayMinorFromBase,
  formatMinor,
  formatDecimal,
  demoRate,
  viewInCurrency,
  whatsappSummary,
  WEDDING_MEMBERS,
  WEDDING_TERMS,
  WEDDING_POT,
  WEDDING_RATE,
  weddingTransfers,
  CIRCLE_TESTNET_USDC,
} from '../src/index';

const acc = () =>
  computeAccounting({
    terms: WEDDING_TERMS,
    pot: WEDDING_POT,
    members: WEDDING_MEMBERS,
    transfers: weddingTransfers(),
  });

test('wedding fixture: every headline figure is computed from the rows', () => {
  const a = acc();
  assert.equal(a.registeredMembers, 20);
  assert.equal(a.contributorCount, 19);
  assert.equal(a.meetingRuleCount, 18);
  assert.equal(a.statusCounts['below-minimum'], 1);
  assert.equal(a.statusCounts.awaiting, 1);
  assert.equal(a.transactionCount, 20);
  assert.equal(a.collectedBase, 337_500_000n);
  assert.equal(formatDecimal(a.collectedBase, 7, 2), '33.75');
  assert.equal(
    formatMinor(displayMinorFromBase(a.collectedBase, WEDDING_RATE, 7), 'NGN'),
    '₦54,000',
  );
  assert.equal(a.baselineBase, 250_000_000n); // 20 x 1.25 = 25 units = ₦40,000
  assert.equal(
    formatMinor(displayMinorFromBase(a.baselineBase!, WEDDING_RATE, 7), 'NGN'),
    '₦40,000',
  );
  assert.equal(a.ruleCompletionBps, 9000);
  assert.equal(a.participationBps, 9500);
  const by = (name: string) => a.members.find((m) => m.name === name)!;
  assert.equal(by('Obinna').status, 'below-minimum');
  assert.equal(by('Hauwa').status, 'awaiting');
  assert.deepEqual([by('Yusuf').payments, by('Yusuf').status], [2, 'complete']);
  assert.equal(by('Yusuf').paidBase, 31_250_000n);
});

test('changing the display currency changes the estimate, never the settlement obligation', () => {
  const a = acc();
  const min = WEDDING_TERMS.amountBase!;
  const gbp = viewInCurrency(min, demoRate('GBP', '2026-12-16T00:00:00.000Z'), 7);
  assert.equal(gbp.text, '£1'); // 1.25 units x 0.80
  assert.equal(
    viewInCurrency(a.collectedBase, demoRate('EUR', '2026-12-16T00:00:00.000Z'), 7).text,
    '€31.05',
  );
  assert.equal(min, 12_500_000n); // unchanged
  assert.equal(CIRCLE_TESTNET_USDC.decimals, 7);
});

test('Minimum summary has no individual amounts or names; figures equal the dashboard', () => {
  const a = acc();
  const text = whatsappSummary({
    title: "Nafiu's Wedding",
    accounting: a,
    asset: CIRCLE_TESTNET_USDC,
    rate: WEDDING_RATE,
    recipientName: 'Nafiu',
    closes: '15 Jun 2027, 18:00 WAT',
    closed: false,
    checked: '23 Dec 2026, 14:05 WAT',
    stale: false,
  });
  assert.match(text, /19 members have contributed so far, out of 20/);
  assert.match(text, /18 members have reached the minimum/);
  assert.match(text, /33\.75 test USDC \(about ₦54,000, an estimate at a demo rate\)/);
  for (const m of WEDDING_MEMBERS) assert.ok(!text.includes(m.name), `${m.name} leaked`);
  assert.ok(!/1\.25|0\.625|₦2,000|₦1,000/.test(text));
});
