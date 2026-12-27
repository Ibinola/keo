// Presentation helpers: plain-language labels and display strings over @keo/shared results.
// No money arithmetic happens here; amounts come from shared formatting and conversion helpers.
import {
  assetLabel,
  contributedText,
  DEMO_RATES_PER_UNIT,
  demoRate,
  DISPLAY_CURRENCIES,
  expectedText,
  formatDecimal,
  formatMinor,
  groupDigits,
  notCompleted,
  viewInCurrency,
  type Asset,
  type CollectionType,
  type ContributorFacts,
  type DisplayCurrency,
  type MemberStatus,
  type TxStatus,
} from '@keo/shared';

export type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'brand';

export const TYPE_COPY: Record<CollectionType, { name: string; rule: string; example: string }> = {
  fixed: {
    name: 'Fixed',
    rule: 'Everyone pays the same set amount.',
    example: 'Good for dues or shared bills.',
  },
  minimum: {
    name: 'Minimum',
    rule: 'Everyone pays at least the minimum. More is welcome.',
    example: 'Good for weddings and celebrations.',
  },
  flexible: {
    name: 'Flexible',
    rule: 'People give any amount they choose.',
    example: 'Good for support and community appeals.',
  },
};

/** What doing what was asked is called for each type (D78). Flexible asks for nothing. */
export const RULE_WORDS: Record<CollectionType, { done: string; left: string } | null> = {
  fixed: { done: 'Paid in full', left: 'still to pay in full' },
  minimum: { done: 'Reached the minimum', left: 'still below the minimum' },
  flexible: null,
};

/** The people line of a card: who contributed, how many were expected, and who is left (D78). */
export interface PeopleLine {
  people: string;
  expected?: string;
  /** Organizer only: "2 still below the minimum". */
  left?: string;
}

export function peopleLine(f: ContributorFacts, organizer: boolean): PeopleLine {
  const rule = RULE_WORDS[f.type];
  const left = notCompleted(f);
  return {
    people: contributedText(f.contributed),
    expected: expectedText(f.expected),
    ...(organizer && rule && left ? { left: `${left} ${rule.left}` } : {}),
  };
}

/** Status names from docs/product.md. Voluntary (Flexible) contributors are never described as owing. */
export function memberStatusView(
  type: CollectionType,
  status: MemberStatus,
): { label: string; tone: Tone } {
  switch (status) {
    case 'awaiting':
      return {
        label: type === 'flexible' ? 'Not yet contributed' : 'Awaiting contribution',
        tone: 'neutral',
      };
    case 'partial':
      return { label: 'Partially paid', tone: 'warning' };
    case 'below-minimum':
      return { label: 'Below minimum', tone: 'warning' };
    case 'complete':
      return { label: type === 'minimum' ? 'Reached the minimum' : 'Paid', tone: 'success' };
    case 'excessive':
      return { label: 'Overpaid', tone: 'info' };
    case 'contributed':
      return { label: 'Contributed', tone: 'success' };
  }
}

export interface TxView {
  label: string;
  detail: string;
  tone: Tone;
  /** True only for `confirmed`. Uncertain or submitted transactions are never shown as success. */
  succeeded: boolean;
  /** Whether the person may need to wait; drives a busy indicator and polite live region. */
  pending: boolean;
}

export function txStatusView(status: TxStatus): TxView {
  switch (status) {
    case 'prepared':
      return {
        label: 'Ready to confirm',
        detail: 'Check the details, then confirm.',
        tone: 'neutral',
        succeeded: false,
        pending: false,
      };
    case 'awaiting_authorization':
      return {
        label: 'Waiting for your approval',
        detail: 'Approve with your fingerprint, face or device PIN.',
        tone: 'info',
        succeeded: false,
        pending: true,
      };
    case 'submitting':
    case 'submitted':
      return {
        label: 'Sending',
        detail: 'Sent to the network. Waiting for confirmation.',
        tone: 'info',
        succeeded: false,
        pending: true,
      };
    case 'uncertain':
      return {
        label: 'Taking longer than usual',
        detail:
          'We have not seen a final result yet and are still checking. Please do not pay again.',
        tone: 'warning',
        succeeded: false,
        pending: true,
      };
    case 'confirmed':
      return {
        label: 'Confirmed',
        detail: 'Recorded on the Stellar test network.',
        tone: 'success',
        succeeded: true,
        pending: false,
      };
    case 'failed':
      return {
        label: 'Did not go through',
        detail: 'The network did not accept it, so nothing was sent. You can try again.',
        tone: 'danger',
        succeeded: false,
        pending: false,
      };
    case 'expired':
      return {
        label: 'Expired',
        detail: 'It was not sent in time, so nothing was sent. You can start again.',
        tone: 'neutral',
        succeeded: false,
        pending: false,
      };
    case 'cancelled':
      return {
        label: 'Cancelled',
        detail: 'You cancelled before anything was sent.',
        tone: 'neutral',
        succeeded: false,
        pending: false,
      };
  }
}

/** Basis points (integer) to a percentage string without floating point: 9000 → "90%". */
export function formatBps(bps: number): string {
  if (!Number.isInteger(bps) || bps < 0)
    throw new RangeError('basis points must be a whole number');
  const whole = Math.trunc(bps / 100);
  const frac = bps % 100;
  if (frac === 0) return `${whole}%`;
  return `${whole}.${String(frac).padStart(2, '0').replace(/0$/, '')}%`;
}

/** "33.75 test USDC": exact settlement amount, never rounded for display. */
export function settlementText(base: bigint, asset: Asset): string {
  return `${groupDigits(formatDecimal(base, asset.decimals, 2))} ${assetLabel(asset)}`;
}

/** Labelled demo-rate estimates in every display currency (D12). Estimates only. */
export function estimatesFor(
  base: bigint,
  asset: Asset,
  capturedAt: string,
): Record<DisplayCurrency, string> {
  const out = {} as Record<DisplayCurrency, string>;
  for (const c of DISPLAY_CURRENCIES)
    out[c] = displayEstimate(
      viewInCurrency(base, demoRate(c, capturedAt), asset.decimals).minor,
      c,
    );
  return out;
}

/**
 * Display text for an estimate in minor units. Naira drops ".00" (₦2,000); pounds, dollars and
 * euros always show pence or cents (£1.00, $1.25) so figures line up. Integer formatting only.
 */
export function displayEstimate(minor: bigint, currency: DisplayCurrency): string {
  const text = formatMinor(minor, currency);
  return currency !== 'NGN' && !text.includes('.') ? `${text}.00` : text;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = [...parts[0]!][0] ?? '';
  const last = parts.length > 1 ? ([...parts[parts.length - 1]!][0] ?? '') : '';
  return (first + last).toLocaleUpperCase('en');
}

/**
 * Field-level wording for amount entry in a display currency (2 decimals). The shared
 * INVALID_AMOUNT message speaks of 7 settlement decimals, which is wrong for naira or pounds.
 */
export function amountErrorMessage(code: string): string {
  switch (code) {
    case 'AMOUNT_NEGATIVE':
      return 'Enter an amount above zero.';
    case 'AMOUNT_PRECISION':
      return 'Use at most 2 decimal places, for example 2,000.50.';
    case 'AMOUNT_OUT_OF_RANGE':
      return 'That amount is too large.';
    default:
      return 'Enter an amount using numbers only, for example 2,000 or 2000.50.';
  }
}

const RATE_TEXT: Record<DisplayCurrency, (r: string) => string> = {
  NGN: (r) => `₦${Number(r).toLocaleString('en-GB')}`,
  GBP: (r) => `£${r}`,
  USD: (r) => `$${r}`,
  EUR: (r) => `€${r}`,
};

const PLAIN: Record<DisplayCurrency, [string, string]> = {
  NGN: ['naira', 'naira'],
  GBP: ['pound', 'pounds'],
  USD: ['US dollar', 'dollars'],
  EUR: ['euro', 'euros'],
};

/**
 * Plain-language explanation behind every "Estimated value". The rate text comes from the shared
 * demo rates (D12), so the explanation can never disagree with the figures.
 */
export function estimateExplanation(currency: DisplayCurrency): {
  digitalDollars: string;
  rate: string;
  testnet: string;
} {
  const rate = RATE_TEXT[currency](DEMO_RATES_PER_UNIT[currency]);
  return {
    digitalDollars:
      'Keo collects in USDC, a digital dollar: one USDC is designed to be worth one US dollar. The exact amount in USDC is what the collection holds and what gets sent.',
    rate: `The ${PLAIN[currency][0]} figure is an estimate at a fixed example rate of 1 USDC = ${rate}. It is not a live exchange rate, and Keo does not exchange money or pay out ${PLAIN[currency][1]}.`,
    testnet:
      'This version runs on the Stellar test network. Test USDC has no real value and no real money moves.',
  };
}

export const CURRENCY_NAMES: Record<DisplayCurrency, string> = {
  NGN: 'Naira',
  GBP: 'Pound sterling',
  USD: 'US dollar',
  EUR: 'Euro',
};

/**
 * D04 release rule in everyday words, from the viewer's perspective. Only a successful payout of
 * more than zero unlocks release for everyone; the recipient can never be changed.
 */
export function releaseRule(o: {
  organizer: string;
  recipient: string;
  viewer: 'organizer' | 'recipient' | 'other';
  self?: boolean;
}): string {
  const org = o.viewer === 'organizer' ? 'you' : o.organizer;
  const rec =
    o.viewer === 'recipient' || (o.self && o.viewer === 'organizer') ? 'you' : o.recipient;
  const first = org === 'you' && rec === 'you' ? 'yourself' : rec;
  return `Before the closing date, only ${org} can send the first payout to ${first}. After the first payout or the closing date, anyone can send the remaining contributions to ${rec}. The recipient cannot be changed.`;
}

export const RELEASE_UNLOCK_NOTE =
  'Only a successful payout of more than zero unlocks this for everyone. An empty or failed payout unlocks nothing, and a goal never holds the money back.';
