import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TX_STATUSES } from '@keo/shared';
import {
  amountErrorMessage,
  formatBps,
  initials,
  memberStatusView,
  txStatusView,
} from '../src/lib/present';
import { nextTabIndex } from '../src/lib/a11y';
import { checkAmount } from '../src/components/ui/Field';

test('only a confirmed transaction is ever presented as success', () => {
  for (const s of TX_STATUSES) {
    const v = txStatusView(s);
    assert.equal(v.succeeded, s === 'confirmed', s);
    if (s !== 'confirmed') assert.notEqual(v.tone, 'success', s);
  }
  const u = txStatusView('uncertain');
  assert.equal(u.tone, 'warning');
  assert.match(u.detail, /do not pay again/i);
  assert.equal(u.pending, true);
});

test('member status wording follows the product table; Flexible never implies a debt', () => {
  assert.equal(memberStatusView('minimum', 'complete').label, 'Reached the minimum');
  assert.equal(memberStatusView('minimum', 'below-minimum').label, 'Below minimum');
  assert.equal(memberStatusView('fixed', 'complete').label, 'Paid');
  assert.equal(memberStatusView('fixed', 'partial').label, 'Partially paid');
  assert.equal(memberStatusView('fixed', 'excessive').label, 'Overpaid');
  assert.equal(memberStatusView('flexible', 'awaiting').label, 'Not yet contributed');
  assert.equal(memberStatusView('flexible', 'contributed').label, 'Contributed');
});

test('percentages from basis points use integer maths', () => {
  assert.equal(formatBps(9000), '90%');
  assert.equal(formatBps(9500), '95%');
  assert.equal(formatBps(3333), '33.33%');
  assert.equal(formatBps(1250), '12.5%');
  assert.equal(formatBps(0), '0%');
  assert.throws(() => formatBps(12.5));
});

test('amount entry uses the shared strict parser and display-currency wording', () => {
  assert.deepEqual(checkAmount('2,000'), { ok: true, minor: 200000n });
  assert.deepEqual(checkAmount('2000.50'), { ok: true, minor: 200050n });
  for (const bad of ['1,50', '0', '-5', '1e3', '2,,000', 'abc']) {
    const r = checkAmount(bad);
    assert.equal(r.ok, false, bad);
  }
  const precision = checkAmount('1.234');
  assert.ok(!precision.ok && /2 decimal places/.test(precision.message));
  assert.doesNotMatch(amountErrorMessage('INVALID_AMOUNT'), /7 decimal/);
});

test('initials handle long, hyphenated and accented names', () => {
  assert.equal(initials('Obinna'), 'O');
  assert.equal(initials('Oluwatimilehin Chukwuemeka-Abdullahi'), 'OC');
  assert.equal(initials('  '), '?');
  assert.equal(initials('ọlá adé'), 'ỌA');
});

test('tabs keyboard model: arrows wrap, Home and End jump, other keys ignored', () => {
  assert.equal(nextTabIndex(0, 'ArrowRight', 4), 1);
  assert.equal(nextTabIndex(3, 'ArrowRight', 4), 0);
  assert.equal(nextTabIndex(0, 'ArrowLeft', 4), 3);
  assert.equal(nextTabIndex(2, 'Home', 4), 0);
  assert.equal(nextTabIndex(0, 'End', 4), 3);
  assert.equal(nextTabIndex(0, 'Enter', 4), null);
  assert.equal(nextTabIndex(0, 'ArrowDown', 4, 'vertical'), 1);
});
