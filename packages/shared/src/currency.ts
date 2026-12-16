// Display currencies and labelled demo rates (D12). Rates never touch the chain: the settlement
// amount is fixed in base units at activation; display values are estimates (AGENTS.md).
import { KeoError } from './errors';
import {
  assertBaseUnits,
  ceilDiv,
  parseDecimal,
  parseMoneyInput,
  roundHalfUpDiv,
  type MoneyInputOptions,
} from './money';

export const DISPLAY_CURRENCIES = ['NGN', 'GBP', 'USD', 'EUR'] as const;
export type DisplayCurrency = (typeof DISPLAY_CURRENCIES)[number];

export const isDisplayCurrency = (c: unknown): c is DisplayCurrency =>
  typeof c === 'string' && (DISPLAY_CURRENCIES as readonly string[]).includes(c);

export function assertCurrency(c: unknown): DisplayCurrency {
  if (!isDisplayCurrency(c)) throw new KeoError('UNSUPPORTED_CURRENCY', String(c).slice(0, 10));
  return c;
}

/** All four supported currencies use 2 minor-unit decimals (kobo, pence, cents). */
export const MINOR_DECIMALS = 2;
export const CURRENCY_SYMBOL: Record<DisplayCurrency, string> = {
  NGN: '₦',
  GBP: '£',
  USD: '$',
  EUR: '€',
};

/** Rates carry 6 decimals: `perUnitMicro` is display-currency units per 1 settlement unit × 10^6. */
export const RATE_SCALE = 1_000_000n;
const RATE_DECIMALS = 6;

export type RoundingPolicy = 'required-ceil-contribution-half-up-v1';
export const ROUNDING_POLICY: RoundingPolicy = 'required-ceil-contribution-half-up-v1';

/** A stored, immutable rate observation. Demo rates are labelled as such and carry no market claim. */
export interface RateSnapshot {
  readonly currency: DisplayCurrency;
  readonly perUnitMicro: bigint;
  readonly source: 'demo' | 'manual' | 'live';
  readonly label: string;
  /** ISO-8601 UTC. */
  readonly capturedAt: string;
  readonly rounding: RoundingPolicy;
}

export const DEMO_RATE_LABEL = 'Demo rate (illustrative, not a market rate)';

/** D12: 1,600 naira, 0.80 GBP, 0.92 EUR per USDC (USD at parity). Fixed, versioned, labelled. */
export const DEMO_RATES_PER_UNIT: Record<DisplayCurrency, string> = {
  NGN: '1600',
  GBP: '0.80',
  USD: '1',
  EUR: '0.92',
};

export function makeRate(
  currency: DisplayCurrency,
  perUnit: string,
  meta: { source: RateSnapshot['source']; label: string; capturedAt: string },
): RateSnapshot {
  assertCurrency(currency);
  let micro: bigint;
  try {
    micro = parseDecimal(perUnit, RATE_DECIMALS);
  } catch {
    throw new KeoError('INVALID_RATE', perUnit.slice(0, 20));
  }
  if (micro <= 0n) throw new KeoError('INVALID_RATE', 'rate must be positive');
  if (Number.isNaN(Date.parse(meta.capturedAt))) throw new KeoError('INVALID_RATE', 'capturedAt');
  return { currency, perUnitMicro: micro, rounding: ROUNDING_POLICY, ...meta };
}

export function demoRate(currency: DisplayCurrency, capturedAt: string): RateSnapshot {
  return makeRate(currency, DEMO_RATES_PER_UNIT[currency], {
    source: 'demo',
    label: DEMO_RATE_LABEL,
    capturedAt,
  });
}

/** The integer, whole-currency-units rate D24 terms v1 can carry, or null if not representable. */
export function wholeRate(rate: RateSnapshot): bigint | null {
  return rate.perUnitMicro % RATE_SCALE === 0n ? rate.perUnitMicro / RATE_SCALE : null;
}

const minorPer = 10n ** BigInt(MINOR_DECIMALS);

/**
 * Settlement base units for a REQUIRED amount entered in minor units of a display currency.
 * Rounds UP so the requirement is always fully met (D08).
 */
export function requiredBaseFromEntered(
  enteredMinor: bigint,
  rate: RateSnapshot,
  decimals: number,
): bigint {
  if (enteredMinor < 0n) throw new KeoError('AMOUNT_NEGATIVE');
  const n = enteredMinor * 10n ** BigInt(decimals) * RATE_SCALE;
  return assertBaseUnits(ceilDiv(n, minorPer * rate.perUnitMicro));
}

/** Settlement base units for a CONTRIBUTION the member typed in a display currency (half-up, D08). */
export function contributionBaseFromEntered(
  enteredMinor: bigint,
  rate: RateSnapshot,
  decimals: number,
): bigint {
  if (enteredMinor < 0n) throw new KeoError('AMOUNT_NEGATIVE');
  const n = enteredMinor * 10n ** BigInt(decimals) * RATE_SCALE;
  return assertBaseUnits(roundHalfUpDiv(n, minorPer * rate.perUnitMicro));
}

/** Display estimate in minor units of the viewer's currency, rounded half up. Estimate only. */
export function displayMinorFromBase(base: bigint, rate: RateSnapshot, decimals: number): bigint {
  assertBaseUnits(base);
  return roundHalfUpDiv(base * rate.perUnitMicro * minorPer, 10n ** BigInt(decimals) * RATE_SCALE);
}

/** "₦2,000" / "£12.50": whole units shown without decimals when exact, else 2 decimals. */
export function formatMinor(minor: bigint, currency: DisplayCurrency): string {
  const whole = minor / minorPer;
  const frac = (minor % minorPer).toString().padStart(MINOR_DECIMALS, '0');
  const grouped = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${CURRENCY_SYMBOL[currency]}${grouped}${frac === '00' ? '' : `.${frac}`}`;
}

/** The largest entered amount in minor units: the database stores it as a signed 64-bit integer. */
export const MAX_ENTERED_MINOR = 9_223_372_036_854_775_807n;

/**
 * Parse a user-entered display amount ("2000", "2,000.50") into minor units. Strict (see
 * `parseMoneyInput`): "1,50", "2,,000", "10,00,00", "1.2.3" and "1e3" are all refused.
 */
export function parseMinor(input: string, opts: MoneyInputOptions = {}): bigint {
  const v = parseMoneyInput(input, MINOR_DECIMALS, opts);
  if (v > MAX_ENTERED_MINOR) throw new KeoError('AMOUNT_OUT_OF_RANGE', 'entered amount');
  return v;
}

/**
 * The organizer's original entry, preserved beside the activated settlement amount. Changing a
 * viewer's display currency never touches this record or `settlementBase`.
 */
export interface EnteredAmount {
  readonly enteredMinor: bigint;
  readonly currency: DisplayCurrency;
  readonly rate: RateSnapshot;
  readonly settlementBase: bigint;
}

export function enterRequiredAmount(
  enteredMinor: bigint,
  currency: DisplayCurrency,
  rate: RateSnapshot,
  decimals: number,
): EnteredAmount {
  if (rate.currency !== currency) throw new KeoError('INVALID_RATE', 'rate currency mismatch');
  return {
    enteredMinor,
    currency,
    rate,
    settlementBase: requiredBaseFromEntered(enteredMinor, rate, decimals),
  };
}

/** Viewer-specific estimate of a fixed settlement amount. Pure: never mutates the obligation. */
export function viewInCurrency(
  settlementBase: bigint,
  viewerRate: RateSnapshot,
  decimals: number,
): { minor: bigint; text: string; estimate: true } {
  const minor = displayMinorFromBase(settlementBase, viewerRate, decimals);
  return { minor, text: formatMinor(minor, viewerRate.currency), estimate: true };
}
