// Integer money (D08, D25). Settlement amounts are bigint base units; no floating point anywhere.
// Decimal strings are parsed and printed by hand so no value ever passes through a Number.
import { KeoError } from './errors';

/** Stellar i128 settlement bounds: a transferable amount is 0 ..= 2^127 - 1 base units. */
export const I128_MAX = (1n << 127n) - 1n;
/** PostgreSQL `numeric(39,0)` holds every i128 (max 39 digits). */
export const NUMERIC_39_MAX = 10n ** 39n - 1n;

export type Network = 'testnet';

/** Explicit asset identity: code and issuer alone are not enough, the contract ID is included. */
export interface Asset {
  /** Stable key, unique per network and asset: `${network}:${code}:${issuer}:${contractId}`. */
  readonly key: string;
  readonly network: Network;
  readonly code: string;
  readonly issuer: string;
  readonly contractId: string;
  readonly decimals: number;
}

export const CIRCLE_TESTNET_USDC_CONTRACT =
  'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA';
export const CIRCLE_TESTNET_USDC_ISSUER =
  'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';

export function makeAsset(a: Omit<Asset, 'key'>): Asset {
  if (!Number.isInteger(a.decimals) || a.decimals < 0 || a.decimals > 18)
    throw new KeoError('INVALID_AMOUNT', 'asset decimals');
  return { ...a, key: `${a.network}:${a.code}:${a.issuer}:${a.contractId}` };
}

/** Circle testnet USDC, 7 decimals (confirmed on-chain by E1). */
export const CIRCLE_TESTNET_USDC: Asset = makeAsset({
  network: 'testnet',
  code: 'USDC',
  issuer: CIRCLE_TESTNET_USDC_ISSUER,
  contractId: CIRCLE_TESTNET_USDC_CONTRACT,
  decimals: 7,
});

/**
 * The hosted demo asset. Its issuer and contract are only known once it is created, so they are
 * supplied by the caller. It is never USDC: the code is KEOTEST and labels say so.
 */
export function keotestAsset(issuer: string, contractId: string): Asset {
  return makeAsset({ network: 'testnet', code: 'KEOTEST', issuer, contractId, decimals: 7 });
}

export const isCircleUsdc = (a: Asset) => a.key === CIRCLE_TESTNET_USDC.key;

/** Customer-facing asset name. KEOTEST is never presented as USDC. */
export function assetLabel(a: Asset): string {
  return isCircleUsdc(a) ? 'test USDC' : a.code === 'KEOTEST' ? 'KEOTEST (demo token)' : a.code;
}

export function assertBaseUnits(v: bigint, what = 'amount'): bigint {
  if (typeof v !== 'bigint') throw new KeoError('INVALID_AMOUNT', `${what} must be a bigint`);
  if (v < 0n) throw new KeoError('AMOUNT_NEGATIVE', what);
  if (v > I128_MAX) throw new KeoError('AMOUNT_OUT_OF_RANGE', what);
  return v;
}

const DECIMAL = /^(\d+)(?:\.(\d+))?$/;

/** Parse a non-negative decimal string into base units. Rejects anything not exactly representable. */
export function parseDecimal(input: string, decimals: number): bigint {
  if (typeof input !== 'string') throw new KeoError('INVALID_AMOUNT', 'not a string');
  const s = input.trim();
  if (s.startsWith('-')) throw new KeoError('AMOUNT_NEGATIVE', s.slice(0, 40));
  const m = DECIMAL.exec(s);
  if (!m) throw new KeoError('INVALID_AMOUNT', s.slice(0, 40));
  const whole = m[1] as string;
  const frac = m[2] ?? '';
  if (frac.length > decimals) throw new KeoError('AMOUNT_PRECISION', s.slice(0, 40));
  const v = BigInt(whole + frac.padEnd(decimals, '0'));
  return assertBaseUnits(v);
}

// Strict, locale-free input grammar for a human-typed amount (D08). One decimal point (".") is the
// only decimal separator. "," is accepted ONLY as a thousands separator in correct 3-digit groups,
// so "1,50" (a European decimal comma) is rejected rather than read as 150. No sign, exponent,
// spaces, underscores or non-ASCII digits. Leading zeros are refused except for the single "0".
const GROUPED_WHOLE = '(?:0|[1-9]\\d*|[1-9]\\d{0,2}(?:,\\d{3})+)';
export const MAX_INPUT_LENGTH = 40;

export interface MoneyInputOptions {
  /** Accept 0. Default false: an entered amount is normally positive. */
  allowZero?: boolean;
}

/**
 * Parses what a person typed ("2000", "2,000", "2,000.50", "0.50") into integer minor/base units
 * with `decimals` fractional digits. Throws INVALID_AMOUNT for any malformed or ambiguous text,
 * AMOUNT_NEGATIVE for a minus sign, AMOUNT_PRECISION for too many decimals, AMOUNT_OUT_OF_RANGE
 * above the i128 bound, and INVALID_AMOUNT for zero unless `allowZero`.
 */
export function parseMoneyInput(
  input: string,
  decimals: number,
  opts: MoneyInputOptions = {},
): bigint {
  if (typeof input !== 'string') throw new KeoError('INVALID_AMOUNT', 'not a string');
  const s = input.trim();
  if (s.length === 0 || s.length > MAX_INPUT_LENGTH)
    throw new KeoError('INVALID_AMOUNT', s.slice(0, 40));
  if (s.startsWith('-')) throw new KeoError('AMOUNT_NEGATIVE', s.slice(0, 40));
  const m = new RegExp(`^(${GROUPED_WHOLE})(?:\\.(\\d+))?$`).exec(s);
  if (!m) throw new KeoError('INVALID_AMOUNT', s.slice(0, 40));
  const frac = m[2] ?? '';
  if (frac.length > decimals) throw new KeoError('AMOUNT_PRECISION', s.slice(0, 40));
  const v = assertBaseUnits(
    BigInt((m[1] as string).replaceAll(',', '') + frac.padEnd(decimals, '0')),
  );
  if (v === 0n && !opts.allowZero)
    throw new KeoError('INVALID_AMOUNT', 'amount must be above zero');
  return v;
}

/** Print base units as a plain decimal string with trailing zeros trimmed (at least `minFrac`). */
export function formatDecimal(base: bigint, decimals: number, minFrac = 0): string {
  assertBaseUnits(base);
  const scale = 10n ** BigInt(decimals);
  const whole = base / scale;
  let frac = (base % scale).toString().padStart(decimals, '0').replace(/0+$/, '');
  if (frac.length < minFrac) frac = frac.padEnd(minFrac, '0');
  return frac ? `${whole}.${frac}` : `${whole}`;
}

/** Display only: "123458.789" → "123,458.789". Never feed the result back into a calculation. */
export function groupDigits(decimal: string): string {
  const [whole = '', frac] = decimal.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return frac === undefined ? grouped : `${grouped}.${frac}`;
}

/** JSON-safe transport and PostgreSQL `numeric(39,0)` input: a base-10 integer string. */
export const toTransport = (base: bigint): string => assertBaseUnits(base).toString();

/** Inverse of toTransport. Accepts only canonical integer strings (as PostgreSQL returns). */
export function fromTransport(s: string): bigint {
  if (typeof s !== 'string' || !/^(0|[1-9]\d*)$/.test(s))
    throw new KeoError('INVALID_AMOUNT', 'transport');
  return assertBaseUnits(BigInt(s));
}

export function addBase(a: bigint, b: bigint): bigint {
  return assertBaseUnits(assertBaseUnits(a) + assertBaseUnits(b), 'sum');
}
export function subBase(a: bigint, b: bigint): bigint {
  return assertBaseUnits(assertBaseUnits(a) - assertBaseUnits(b), 'difference');
}

/** ceil(n / d) for non-negative n and positive d. */
export function ceilDiv(n: bigint, d: bigint): bigint {
  if (d <= 0n || n < 0n) throw new KeoError('INVALID_AMOUNT', 'ceilDiv');
  return (n + d - 1n) / d;
}
/** round-half-up(n / d) for non-negative n and positive d. */
export function roundHalfUpDiv(n: bigint, d: bigint): bigint {
  if (d <= 0n || n < 0n) throw new KeoError('INVALID_AMOUNT', 'roundHalfUpDiv');
  return (2n * n + d) / (2n * d);
}

/** Basis points (0..10000+) of part/whole, rounded half up. Whole 0 gives 0. */
export function ratioBps(part: bigint, whole: bigint): number {
  if (whole === 0n) return 0;
  return Number(roundHalfUpDiv(part * 10000n, whole));
}

/** The smallest contribution a guided payment may make: 0.01 of the settlement unit (D08). */
export const minimumGuidedContribution = (decimals: number): bigint =>
  10n ** BigInt(Math.max(decimals - 2, 0));
