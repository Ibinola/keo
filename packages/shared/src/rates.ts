// Daily reference rates for display and draft conversion (F16, D73). One provider answer holds
// every currency against the US dollar; a cross rate is always worked out inside one snapshot.
// Integers only: a rate is display-currency units per dollar × 10^6 (RATE_SCALE).
import { KeoError } from './errors';
import { roundHalfUpDiv } from './money';
import {
  assertCurrency,
  DISPLAY_CURRENCIES,
  RATE_SCALE,
  ROUNDING_POLICY,
  type DisplayCurrency,
  type RateSnapshot,
} from './currency';

/** ExchangeRate-API Open Access. The link text is the one its documentation asks for. */
export const RATE_PROVIDER = {
  id: 'exchangerate-api',
  name: 'ExchangeRate-API',
  url: 'https://www.exchangerate-api.com',
  attribution: 'Rates By Exchange Rate API',
  endpoint: 'https://open.er-api.com/v6/latest/USD',
} as const;

/** A snapshot may be used for at most 48 hours after the provider's own time (D73). */
export const FX_MAX_AGE_MS = 48 * 3_600_000;
/** A provider time further ahead than this is wrong, not a clock difference. */
const FX_MAX_AHEAD_MS = 3_600_000;
/** Far beyond any real rate, and safely inside a 64-bit column. */
const MAX_RATE_MICRO = 10n ** 15n;

export type FxRates = Readonly<Record<DisplayCurrency, bigint>>;

/** What the provider published at one moment. */
export interface FxObservation {
  /** The provider's own update time and its next planned one, ISO-8601 UTC. */
  readonly updatedAt: string;
  readonly nextUpdateAt: string;
  readonly perUsdMicro: FxRates;
}
export interface FxSnapshot extends FxObservation {
  readonly id: string;
}

const bad = (why: string): never => {
  throw new KeoError('INVALID_RATE', why);
};

/**
 * A JSON number as an integer rate, without float arithmetic: JavaScript prints the shortest text
 * that identifies the number, and that text is parsed by hand. Rounds half up at the sixth decimal.
 */
function rateMicro(v: unknown, currency: string): bigint {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return bad(`${currency} rate`);
  const m = /^(\d+)(?:\.(\d+))?$/.exec(String(v));
  if (!m) return bad(`${currency} rate`); // an exponent: far too small or too large
  const frac = (m[2] ?? '').padEnd(7, '0');
  const micro = BigInt(m[1]! + frac.slice(0, 6)) + (frac[6]! >= '5' ? 1n : 0n);
  return micro > 0n && micro <= MAX_RATE_MICRO ? micro : bad(`${currency} rate`);
}

const unixIso = (v: unknown, what: string): string =>
  typeof v === 'number' && Number.isSafeInteger(v) && v > 0 && v < 1e11
    ? new Date(v * 1000).toISOString()
    : bad(what);

/** Reads a provider answer. Anything missing, malformed or impossible refuses the whole answer. */
export function parseProviderRates(body: string, now: Date): FxObservation {
  let d: Record<string, unknown>;
  try {
    const parsed = JSON.parse(body) as unknown;
    if (typeof parsed !== 'object' || parsed === null) return bad('answer');
    d = parsed as Record<string, unknown>;
  } catch {
    return bad('answer is not JSON');
  }
  if (d.result !== 'success') return bad('provider reported an error');
  if (d.base_code !== 'USD') return bad('base currency');
  const updatedAt = unixIso(d.time_last_update_unix, 'update time');
  const nextUpdateAt = unixIso(d.time_next_update_unix, 'next update time');
  if (nextUpdateAt <= updatedAt) return bad('next update time');
  if (Date.parse(updatedAt) > now.getTime() + FX_MAX_AHEAD_MS) return bad('update time');
  const rates = d.rates;
  if (typeof rates !== 'object' || rates === null) return bad('rates');
  const perUsdMicro = Object.fromEntries(
    DISPLAY_CURRENCIES.map((c) => [
      c,
      rateMicro(Object.hasOwn(rates, c) ? (rates as Record<string, unknown>)[c] : undefined, c),
    ]),
  ) as Record<DisplayCurrency, bigint>;
  if (perUsdMicro.USD !== RATE_SCALE) return bad('USD rate');
  return { updatedAt, nextUpdateAt, perUsdMicro };
}

/** Recent enough to work with: at most 48 hours after the provider's time. */
export const fxUsable = (fx: Pick<FxObservation, 'updatedAt'>, now: Date): boolean =>
  now.getTime() - Date.parse(fx.updatedAt) <= FX_MAX_AGE_MS;

/** The provider planned a newer answer by now, or this one may no longer be used. */
export const fxDue = (fx: FxObservation, now: Date): boolean =>
  now.getTime() >= Date.parse(fx.nextUpdateAt) || !fxUsable(fx, now);

export const DAILY_RATE_LABEL = 'ExchangeRate-API daily rate';
export const USD_CONVENTION_LABEL = 'Display convention: 1 test USDC = 1 US dollar';

/** The rate of one currency per test USDC, taking one test USDC as one US dollar for display. */
export const dailyRate = (fx: FxObservation, currency: DisplayCurrency): RateSnapshot => ({
  currency: assertCurrency(currency),
  perUnitMicro: fx.perUsdMicro[currency],
  source: 'live',
  label: DAILY_RATE_LABEL,
  capturedAt: fx.updatedAt,
  rounding: ROUNDING_POLICY,
});

/** Dollar figures need no provider: the convention itself, dated when it was applied. */
export const usdConvention = (at: Date): RateSnapshot => ({
  currency: 'USD',
  perUnitMicro: RATE_SCALE,
  source: 'manual',
  label: USD_CONVENTION_LABEL,
  capturedAt: at.toISOString(),
  rounding: ROUNDING_POLICY,
});

/**
 * An entered amount in another currency, from one snapshot. Rounded once, half up, to the new
 * currency's minor unit; nothing in between is rounded. 0 means it is too small to be shown there.
 */
export function crossMinor(
  minor: bigint,
  fx: Pick<FxObservation, 'perUsdMicro'>,
  from: DisplayCurrency,
  to: DisplayCurrency,
): bigint {
  if (minor < 0n) throw new KeoError('AMOUNT_NEGATIVE');
  return from === to ? minor : roundHalfUpDiv(minor * fx.perUsdMicro[to], fx.perUsdMicro[from]);
}
