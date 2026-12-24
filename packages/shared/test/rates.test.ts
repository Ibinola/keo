// F16, D73: reading a provider answer and working out amounts from one snapshot. All numbers here
// are made up; the shape is ExchangeRate-API's documented Open Access answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  crossMinor,
  dailyRate,
  FX_MAX_AGE_MS,
  fxDue,
  fxUsable,
  KeoError,
  parseProviderRates,
  requiredBaseFromEntered,
  usdConvention,
} from '../src/index';

const UPDATED = 1_798_070_551; // 2026-12-24T00:02:31Z
const NOW = new Date((UPDATED + 3600) * 1000);
const answer = (over: Record<string, unknown> = {}, rates: Record<string, unknown> = {}) => ({
  result: 'success',
  time_last_update_unix: UPDATED,
  time_next_update_unix: UPDATED + 86_400,
  base_code: 'USD',
  rates: { USD: 1, NGN: 1500.5, GBP: 0.75, EUR: 0.9, AED: 3.67, ...rates },
  ...over,
});
const read = (v: unknown) => parseProviderRates(typeof v === 'string' ? v : JSON.stringify(v), NOW);

test('a provider answer becomes integer rates with the provider’s own times', () => {
  assert.deepEqual(read(answer()), {
    updatedAt: new Date(UPDATED * 1000).toISOString(),
    nextUpdateAt: new Date((UPDATED + 86_400) * 1000).toISOString(),
    perUsdMicro: { USD: 1_000_000n, NGN: 1_500_500_000n, GBP: 750_000n, EUR: 900_000n },
  });
  // Sixth decimal, half up, from the printed number and never through float arithmetic.
  const r = read(answer({}, { NGN: 1623.1234565, GBP: 0.7654324, EUR: 1 })).perUsdMicro;
  assert.deepEqual([r.NGN, r.GBP, r.EUR], [1_623_123_457n, 765_432n, 1_000_000n]);
});

test('a missing, malformed or impossible answer is refused whole', () => {
  const refused: [string, unknown][] = [
    ['not JSON', '<html>'],
    ['empty', ''],
    ['null', 'null'],
    ['a list', '[]'],
    ['provider error', { result: 'error', 'error-type': 'unsupported-code' }],
    ['other base', answer({ base_code: 'EUR' })],
    ['no times', answer({ time_last_update_unix: undefined })],
    ['text time', answer({ time_last_update_unix: '1798070551' })],
    ['next before last', answer({ time_next_update_unix: UPDATED })],
    ['two hours ahead', answer({ time_last_update_unix: UPDATED + 3 * 3600 })],
    ['no rates', answer({ rates: null })],
    ['dollar is not one', answer({}, { USD: 1.01 })],
    ...(['NGN', 'EUR', 'GBP', 'USD'] as const).flatMap((c): [string, unknown][] => [
      [`${c} missing`, answer({}, { [c]: undefined })],
      [`${c} zero`, answer({}, { [c]: 0 })],
      [`${c} negative`, answer({}, { [c]: -3 })],
      [`${c} text`, answer({}, { [c]: '1500' })],
      [`${c} null`, answer({}, { [c]: null })],
      [`${c} tiny`, answer({}, { [c]: 1e-9 })],
      [`${c} huge`, answer({}, { [c]: 1e30 })],
    ]),
    ['infinite', JSON.stringify(answer()).replace('1500.5', '1e999')],
  ];
  for (const [name, body] of refused)
    assert.throws(
      () => read(body),
      (e: unknown) => e instanceof KeoError && e.code === 'INVALID_RATE',
      name,
    );
});

test('EUR to NGN is one cross rate from one snapshot, rounded once', () => {
  const fx = read(answer());
  // €10.00 × 1500.5 / 0.9 = ₦16,672.2222…
  assert.equal(crossMinor(1000n, fx, 'EUR', 'NGN'), 1_667_222n);
  // Through a dollar amount rounded to cents ($11.11) it would be ₦16,670.56.
  assert.equal(crossMinor(crossMinor(1000n, fx, 'EUR', 'USD'), fx, 'USD', 'NGN'), 1_667_056n);
  assert.equal(crossMinor(1_667_222n, fx, 'NGN', 'EUR'), 1000n);
  assert.equal(crossMinor(5n, fx, 'NGN', 'GBP'), 0n, 'too small to show in pounds');
  assert.equal(crossMinor(5n, fx, 'NGN', 'NGN'), 5n);
  assert.throws(() => crossMinor(-1n, fx, 'NGN', 'GBP'));
});

test('a required amount is rounded up to the next base unit, and dollars are the convention', () => {
  const fx = read(answer());
  // ₦2,000 / 1500.5 = 1.33288903698767… test USDC
  assert.equal(requiredBaseFromEntered(200_000n, dailyRate(fx, 'NGN'), 7), 13_328_891n);
  const rate = dailyRate(fx, 'NGN');
  assert.deepEqual([rate.source, rate.capturedAt], ['live', fx.updatedAt]);
  const usd = usdConvention(NOW);
  assert.equal(requiredBaseFromEntered(125n, usd, 7), 12_500_000n);
  assert.equal(usd.source, 'manual');
});

test('a snapshot is due at the provider’s next update and usable for 48 hours', () => {
  const fx = read(answer());
  const at = (ms: number) => new Date(Date.parse(fx.updatedAt) + ms);
  assert.equal(fxDue(fx, at(86_400_000 - 1)), false);
  assert.equal(fxDue(fx, at(86_400_000)), true);
  assert.equal(fxUsable(fx, at(FX_MAX_AGE_MS)), true);
  assert.equal(fxUsable(fx, at(FX_MAX_AGE_MS + 1)), false);
  const slow = { ...fx, nextUpdateAt: at(10 * 86_400_000).toISOString() };
  assert.equal(fxDue(slow, at(FX_MAX_AGE_MS + 1)), true, 'a far next update never extends it');
});
