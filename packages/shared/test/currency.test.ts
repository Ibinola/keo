import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  demoRate,
  makeRate,
  requiredBaseFromEntered,
  contributionBaseFromEntered,
  displayMinorFromBase,
  enterRequiredAmount,
  viewInCurrency,
  parseMinor,
  formatMinor,
  wholeRate,
  KeoError,
  DEMO_RATE_LABEL,
} from '../src/index';

const AT = '2026-12-16T00:00:00.000Z';
const ngn = demoRate('NGN', AT);

test('demo rates are labelled and match D12', () => {
  assert.equal(ngn.source, 'demo');
  assert.equal(ngn.label, DEMO_RATE_LABEL);
  assert.equal(demoRate('GBP', AT).perUnitMicro, 800_000n);
  assert.equal(demoRate('EUR', AT).perUnitMicro, 920_000n);
  assert.equal(demoRate('USD', AT).perUnitMicro, 1_000_000n);
  assert.equal(wholeRate(ngn), 1600n);
  assert.equal(wholeRate(demoRate('GBP', AT)), null);
});

test('D08 examples: 2,500 naira at 1,600 is exactly 1.5625 units; 2,000 naira is 1.25', () => {
  assert.equal(requiredBaseFromEntered(250_000n, ngn, 7), 15_625_000n);
  assert.equal(requiredBaseFromEntered(200_000n, ngn, 7), 12_500_000n);
});

test('required amounts round UP, contributions round half-up', () => {
  const odd = makeRate('NGN', '1500', { source: 'manual', label: 'x', capturedAt: AT });
  // ₦100.01 at 1500 per unit = 0.0000666733… units = 666,733.33 base units
  assert.equal(requiredBaseFromEntered(10_001n, odd, 7), 666_734n);
  assert.equal(contributionBaseFromEntered(10_001n, odd, 7), 666_733n);
  // The rounded-up requirement always covers the entered value.
  const base = requiredBaseFromEntered(10_001n, odd, 7);
  assert.ok(displayMinorFromBase(base, odd, 7) >= 10_001n - 0n);
});

test('display estimates for each currency', () => {
  const base = 12_500_000n; // 1.25 units
  assert.equal(formatMinor(displayMinorFromBase(base, ngn, 7), 'NGN'), '₦2,000');
  assert.equal(formatMinor(displayMinorFromBase(base, demoRate('GBP', AT), 7), 'GBP'), '£1');
  assert.equal(formatMinor(displayMinorFromBase(base, demoRate('USD', AT), 7), 'USD'), '$1.25');
  assert.equal(formatMinor(displayMinorFromBase(base, demoRate('EUR', AT), 7), 'EUR'), '€1.15');
});

test('switching display currency never changes the settlement obligation or the entry', () => {
  const entered = enterRequiredAmount(parseMinor('2,000'), 'NGN', ngn, 7);
  const snap = () => JSON.stringify(entered, (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
  const before = snap();
  for (const c of ['GBP', 'USD', 'EUR', 'NGN'] as const)
    viewInCurrency(entered.settlementBase, demoRate(c, AT), 7);
  assert.equal(snap(), before);
  assert.equal(entered.settlementBase, 12_500_000n);
  assert.equal(entered.currency, 'NGN');
  assert.equal(entered.rate.source, 'demo');
  assert.equal(entered.rate.rounding, 'required-ceil-contribution-half-up-v1');
});

test('invalid rates and currencies are rejected', () => {
  const code = (f: () => unknown) => {
    try {
      f();
    } catch (e) {
      return (e as KeoError).code;
    }
    return null;
  };
  assert.equal(
    code(() => makeRate('NGN', '0', { source: 'demo', label: 'x', capturedAt: AT })),
    'INVALID_RATE',
  );
  assert.equal(
    code(() => makeRate('NGN', '1.0000001', { source: 'demo', label: 'x', capturedAt: AT })),
    'INVALID_RATE',
  );
  assert.equal(
    code(() => makeRate('JPY' as never, '1', { source: 'demo', label: 'x', capturedAt: AT })),
    'UNSUPPORTED_CURRENCY',
  );
  assert.equal(
    code(() => makeRate('NGN', '1', { source: 'demo', label: 'x', capturedAt: 'nope' })),
    'INVALID_RATE',
  );
  assert.equal(
    code(() => enterRequiredAmount(1n, 'GBP', ngn, 7)),
    'INVALID_RATE',
  );
});
