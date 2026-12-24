// Finished local currency estimates (F16, D73). The server works them out from its stored daily
// rate; a browser only ever receives this text and the date, never a rate.
import {
  CIRCLE_TESTNET_USDC,
  dailyRate,
  displayMinorFromBase,
  FX_MAX_AGE_MS,
  formatMinor,
  usdConvention,
  type DisplayCurrency,
  type FxObservation,
} from '@keo/shared';

export interface Estimate {
  /** "₦1,748.65" */
  text: string;
  /** The provider's rate date in West Africa Time, "24 Dec 2026". Null for dollars: no rate is used. */
  asOf: string | null;
}

/** The one way Keo writes a rate date: the provider's own update time, as a day in Lagos. */
export const rateDay = (iso: string): string =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Lagos',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(iso));

/** Null means "Estimate unavailable". Dollars always work: one test USDC is shown as one dollar. */
export function estimateOf(
  fx: FxObservation | null,
  base: bigint,
  currency: DisplayCurrency,
): Estimate | null {
  if (currency !== 'USD' && !fx) return null;
  const rate = currency === 'USD' ? usdConvention(new Date(0)) : dailyRate(fx!, currency);
  return {
    text: formatMinor(displayMinorFromBase(base, rate, CIRCLE_TESTNET_USDC.decimals), currency),
    asOf: currency === 'USD' ? null : rateDay(fx!.updatedAt),
  };
}

/** An estimate a browser may keep for a while, and for how much longer. */
export interface EstimateAnswer {
  estimate: Estimate | null;
  /** Milliseconds left of the rate's 48 hours when the server answered. Null: nothing to expire. */
  validForMs: number | null;
}

/** The answer for a payment amount. A rate past its 48 hours gives no estimate. */
export function estimateAnswer(
  fx: FxObservation | null,
  base: bigint,
  currency: DisplayCurrency,
  now: Date,
): EstimateAnswer {
  if (currency === 'USD') return { estimate: estimateOf(null, base, 'USD'), validForMs: null };
  const left = fx ? Date.parse(fx.updatedAt) + FX_MAX_AGE_MS - now.getTime() : -1;
  return left < 0
    ? { estimate: null, validForMs: null }
    : { estimate: estimateOf(fx, base, currency), validForMs: left };
}

export const ESTIMATE_UNAVAILABLE = 'Estimate unavailable';
