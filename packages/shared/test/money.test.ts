import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  groupDigits,
  parseDecimal,
  formatDecimal,
  toTransport,
  fromTransport,
  I128_MAX,
  KeoError,
  addBase,
  subBase,
  ceilDiv,
  roundHalfUpDiv,
  assertBaseUnits,
  assetLabel,
  keotestAsset,
  CIRCLE_TESTNET_USDC,
  isCircleUsdc,
  ratioBps,
  makeAsset,
  NUMERIC_39_MAX,
} from '../src/index';

const code = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return (e as KeoError).code;
  }
  return null;
};

test('digits are grouped without touching the decimals', () => {
  assert.equal(groupDigits('123456.789'), '123,456.789');
  assert.equal(groupDigits('1000000.0000001'), '1,000,000.0000001');
  assert.equal(groupDigits('999'), '999');
  assert.equal(groupDigits('0.00'), '0.00');
});

test('decimal parsing is exact for 7 decimals', () => {
  assert.equal(parseDecimal('1.25', 7), 12_500_000n);
  assert.equal(parseDecimal('0.0000001', 7), 1n);
  assert.equal(parseDecimal('33.75', 7), 337_500_000n);
  assert.equal(parseDecimal(' 5 ', 7), 50_000_000n);
  assert.equal(parseDecimal('0', 7), 0n);
});

test('invalid, negative, excess precision and out-of-range values are rejected', () => {
  assert.equal(
    code(() => parseDecimal('1.00000001', 7)),
    'AMOUNT_PRECISION',
  );
  assert.equal(
    code(() => parseDecimal('-1', 7)),
    'AMOUNT_NEGATIVE',
  );
  for (const bad of ['', 'abc', '1e3', '1,5', '.5', '5.', '0x10', 'NaN', '1 2'])
    assert.equal(
      code(() => parseDecimal(bad, 7)),
      'INVALID_AMOUNT',
      bad,
    );
  assert.equal(
    code(() => parseDecimal('17014118346046923173168730371588.4105728', 7)),
    'AMOUNT_OUT_OF_RANGE',
  );
});

test('i128 bounds are enforced and every i128 fits numeric(39,0)', () => {
  assert.equal(I128_MAX, 2n ** 127n - 1n);
  assert.equal(assertBaseUnits(I128_MAX), I128_MAX);
  assert.equal(
    code(() => assertBaseUnits(I128_MAX + 1n)),
    'AMOUNT_OUT_OF_RANGE',
  );
  assert.equal(
    code(() => assertBaseUnits(-1n)),
    'AMOUNT_NEGATIVE',
  );
  assert.ok(I128_MAX <= NUMERIC_39_MAX);
  assert.equal(
    code(() => addBase(I128_MAX, 1n)),
    'AMOUNT_OUT_OF_RANGE',
  );
  assert.equal(
    code(() => subBase(1n, 2n)),
    'AMOUNT_NEGATIVE',
  );
});

test('format and parse round-trip; transport is a canonical integer string', () => {
  for (const v of [0n, 1n, 10_000_000n, 12_345_678n, I128_MAX]) {
    assert.equal(fromTransport(toTransport(v)), v);
  }
  assert.equal(formatDecimal(12_500_000n, 7), '1.25');
  assert.equal(formatDecimal(10_000_000n, 7, 2), '1.00');
  assert.equal(parseDecimal(formatDecimal(1n, 7), 7), 1n);
  assert.equal(
    code(() => fromTransport('01')),
    'INVALID_AMOUNT',
  );
  assert.equal(
    code(() => fromTransport('1.0')),
    'INVALID_AMOUNT',
  );
  assert.equal(JSON.stringify({ a: toTransport(5n) }), '{"a":"5"}'); // JSON-safe, no bigint
});

test('rounding helpers are deterministic', () => {
  assert.equal(ceilDiv(10n, 3n), 4n);
  assert.equal(ceilDiv(9n, 3n), 3n);
  assert.equal(roundHalfUpDiv(5n, 2n), 3n);
  assert.equal(roundHalfUpDiv(4n, 3n), 1n);
  assert.equal(ratioBps(18n, 20n), 9000);
  assert.equal(ratioBps(1n, 0n), 0);
});

test('KEOTEST is never presented as USDC and asset identity includes the contract', () => {
  const k = keotestAsset('GISSUER', 'CKEOTEST');
  assert.equal(assetLabel(k), 'KEOTEST (demo token)');
  assert.ok(!assetLabel(k).includes('USDC'));
  assert.equal(isCircleUsdc(k), false);
  assert.equal(isCircleUsdc(CIRCLE_TESTNET_USDC), true);
  const lookalike = makeAsset({ ...CIRCLE_TESTNET_USDC, contractId: 'COTHER' });
  assert.notEqual(lookalike.key, CIRCLE_TESTNET_USDC.key); // same code and issuer, different asset
});
