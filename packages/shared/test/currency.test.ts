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
  parseMoneyInput,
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

test('strict money input (Prompt 12A): accepted values', () => {
  const ok: Array<[string, bigint]> = [
    ['2000', 200_000n],
    ['2,000', 200_000n],
    ['2,000.50', 200_050n],
    ['0.50', 50n],
    ['10.25', 1_025n],
    ['0.5', 50n],
    ['1,234,567.89', 123_456_789n],
    ['  75  ', 7_500n],
    ['999,999', 99_999_900n],
  ];
  for (const [s, v] of ok) assert.equal(parseMinor(s), v, s);
});

test('strict money input: malformed, ambiguous and unsafe text is refused', () => {
  const rejected = [
    '1,50', // a decimal comma, not a thousands group
    '2,,000',
    '10,00,00', // lakh-style grouping
    '1.2.3',
    '1e3',
    '1E3',
    '1,2345',
    ',500',
    '500,',
    '1,000,00',
    '0,500',
    '007',
    '00.50',
    '.50',
    '5.',
    '1 000',
    '1_000',
    '+5',
    '--5',
    '٣٤', // non-ASCII digits
    '1٬000',
    '1,000.505', // 3 decimals
    '0x10',
    'NaN',
    'Infinity',
    '₦2000',
    '',
    '   ',
    '1'.repeat(41),
  ];
  for (const s of rejected) {
    let c: string | null = null;
    try {
      parseMinor(s);
    } catch (e) {
      c = (e as KeoError).code;
    }
    assert.ok(c !== null, `should reject ${JSON.stringify(s)}`);
  }
  const codeOf = (s: string) => {
    try {
      parseMinor(s);
    } catch (e) {
      return (e as KeoError).code;
    }
    return null;
  };
  assert.equal(codeOf('-5'), 'AMOUNT_NEGATIVE');
  assert.equal(codeOf('1,000.505'), 'AMOUNT_PRECISION');
  assert.equal(codeOf('1,50'), 'INVALID_AMOUNT');
});

test('strict money input: zero, balance and range rules', () => {
  const codeOf = (f: () => unknown) => {
    try {
      f();
    } catch (e) {
      return (e as KeoError).code;
    }
    return null;
  };
  assert.equal(
    codeOf(() => parseMinor('0')),
    'INVALID_AMOUNT',
  ); // a required amount is positive
  assert.equal(
    codeOf(() => parseMinor('0.00')),
    'INVALID_AMOUNT',
  );
  assert.equal(parseMinor('0', { allowZero: true }), 0n);
  assert.equal(parseMinor('92,233,720,368,547,758.07'), 9_223_372_036_854_775_807n); // database bigint limit
  assert.equal(
    codeOf(() => parseMinor('92,233,720,368,547,758.08')),
    'AMOUNT_OUT_OF_RANGE',
  );
  assert.equal(parseMoneyInput('1,000.0000001', 7), (10_000_000_001n * 1000n) / 1000n); // 7-decimal asset input
  assert.equal(
    codeOf(() => parseMoneyInput('1.00000001', 7)),
    'AMOUNT_PRECISION',
  );
});
