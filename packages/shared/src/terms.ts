// D24 canonical terms. Version 1 is frozen (read and verify only); version 2 (D39) is what new
// collections use. Version 1: byte-compatible with the deployed factory fixtures from
// Prompt 11 (experiments/e4/terms.mjs) and docs/architecture.md. Node-only (sha256, randomness):
// import from '@keo/shared/server', never from browser code.
//
// Canonical form: every key present; keys sorted by code point; no whitespace; every value a
// string; integers as decimal strings without leading zeros; 32-byte values as 64-character
// lowercase hex; other strings NFC-normalised. terms_hash = sha256(UTF-8 of that JSON).
// `salt` is the PUBLIC deployment salt (also in the on-chain offer). `blinding` is PRIVATE
// commitment randomness, never on-chain, in events or in shared summaries. No member data.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { KeoError } from './errors';
import {
  DISPLAY_CURRENCIES,
  MAX_ENTERED_MINOR,
  MINOR_DECIMALS,
  RATE_SCALE,
  ROUNDING_POLICY,
  requiredBaseFromEntered,
  wholeRate,
  type DisplayCurrency,
  type RateSnapshot,
} from './currency';
import { I128_MAX, type Network } from './money';
import type { CollectionType } from './accounting';

export const TERMS_VERSION = '1';
export const TERMS_KEYS = [
  'amount_base',
  'blinding',
  'deadline',
  'demo_rate',
  'entered_amount',
  'entered_currency',
  'expected_members',
  'factory',
  'goal_base',
  'network',
  'salt',
  'title',
  'token',
  'type',
  'v',
] as const;
export type TermsKey = (typeof TERMS_KEYS)[number];
export type TermsV1 = Record<TermsKey, string>;

const INTEGER = new Set<string>([
  'amount_base',
  'deadline',
  'demo_rate',
  'entered_amount',
  'expected_members',
  'goal_base',
]);
const HEX32 = new Set<string>(['blinding', 'salt']);
const TYPES = new Set<string>(['fixed', 'minimum', 'flexible']);
const HEX64 = /^[0-9a-f]{64}$/;
const STRKEY_C = /^C[A-Z2-7]{55}$/;

/** Canonical JSON text of a terms document. Throws INVALID_TERMS on any deviation. */
export function canonicalTerms(doc: Record<string, unknown>): string {
  const keys = Object.keys(doc).sort();
  if (keys.join(',') !== TERMS_KEYS.join(','))
    throw new KeoError('INVALID_TERMS', `terms keys: ${keys.join(',')}`);
  const out: Record<string, string> = {};
  for (const k of TERMS_KEYS) {
    const v = doc[k];
    if (typeof v !== 'string') throw new KeoError('INVALID_TERMS', `terms.${k} must be a string`);
    if (INTEGER.has(k) && !/^(0|[1-9]\d*)$/.test(v))
      throw new KeoError('INVALID_TERMS', `terms.${k}: integer`);
    if (HEX32.has(k) && !HEX64.test(v))
      throw new KeoError('INVALID_TERMS', `terms.${k}: 32-byte hex`);
    out[k] = INTEGER.has(k) || HEX32.has(k) ? v : v.normalize('NFC');
  }
  if (out.v !== TERMS_VERSION) throw new KeoError('INVALID_TERMS', 'terms.v must be "1"');
  if (!TYPES.has(out.type as string)) throw new KeoError('INVALID_TERMS', `terms.type ${out.type}`);
  return JSON.stringify(out); // keys inserted in sorted order; no whitespace
}

export const termsHashBytes = (doc: Record<string, unknown>): Buffer =>
  createHash('sha256').update(canonicalTerms(doc), 'utf8').digest();
export const termsHashHex = (doc: Record<string, unknown>): string =>
  termsHashBytes(doc).toString('hex');

/** Recompute and compare in constant time before showing stored terms (D24). */
export function verifyTermsCommitment(doc: Record<string, unknown>, expectedHashHex: string): void {
  if (!HEX64.test(expectedHashHex)) throw new KeoError('TERMS_MISMATCH', 'expected hash format');
  const actual = termsHashBytes(doc);
  const expected = Buffer.from(expectedHashHex, 'hex');
  if (!timingSafeEqual(actual, expected)) throw new KeoError('TERMS_MISMATCH');
}

/** 32 fresh random bytes as lowercase hex. Used for salt and blinding, always generated separately. */
export const randomHex32 = (): string => randomBytes(32).toString('hex');

export interface TermsInput {
  network: string;
  factory: string;
  token: string;
  type: CollectionType;
  /** Settlement amount fixed at activation (Fixed amount, Minimum floor); 0 for Flexible. */
  amountBase: bigint;
  /** The organizer's original entry, whole currency units (v1 limitation, see D36). */
  enteredWhole: bigint;
  enteredCurrency: DisplayCurrency;
  rate: RateSnapshot;
  expectedMembers: number;
  goalBase: bigint;
  deadline: number;
  title: string;
  salt: string;
  blinding: string;
}

/**
 * Builds a v1 terms document. v1 carries `entered_amount` and `demo_rate` as whole numbers, so a
 * fractional rate (GBP 0.80, EUR 0.92) cannot be committed under v1: the caller must use NGN or
 * USD entry until a maintainer-approved v2 exists (docs/decisions.md D36). Nothing is rounded here.
 */
export function buildTermsV1(i: TermsInput): TermsV1 {
  const rate = wholeRate(i.rate);
  if (rate === null) throw new KeoError('INVALID_TERMS', 'terms v1 needs a whole-number rate');
  if (!STRKEY_C.test(i.factory) || !STRKEY_C.test(i.token))
    throw new KeoError('INVALID_TERMS', 'factory and token must be contract IDs');
  if (!Number.isSafeInteger(i.expectedMembers) || i.expectedMembers < 1)
    throw new KeoError('INVALID_TERMS', 'expected members');
  if (!Number.isSafeInteger(i.deadline) || i.deadline <= 0)
    throw new KeoError('INVALID_TERMS', 'deadline');
  if (i.title.trim().length === 0 || i.title.length > 120)
    throw new KeoError('INVALID_TERMS', 'title');
  if (i.salt === i.blinding) throw new KeoError('INVALID_TERMS', 'salt and blinding must differ');
  const doc: TermsV1 = {
    v: TERMS_VERSION,
    network: i.network,
    factory: i.factory,
    token: i.token,
    salt: i.salt,
    type: i.type,
    amount_base: i.amountBase.toString(),
    entered_amount: i.enteredWhole.toString(),
    entered_currency: i.enteredCurrency,
    demo_rate: rate.toString(),
    expected_members: String(i.expectedMembers),
    goal_base: i.goalBase.toString(),
    deadline: String(i.deadline),
    title: i.title,
    blinding: i.blinding,
  };
  canonicalTerms(doc); // validates field shapes
  return doc;
}

/** What an invitee or the public may see of terms: everything except the private blinding. */
export function publicTermsView<T extends { blinding: string }>(doc: T): Omit<T, 'blinding'> {
  const { blinding, ...rest } = doc;
  void blinding; // deliberately dropped: private commitment randomness
  return rest;
}

/** The on-chain offer struct fields (factory `Offer`), validated without the Stellar SDK. */
export interface Offer {
  organizer: string;
  recipient: string;
  token: string;
  deadline: bigint;
  expires_at: bigint;
  salt: string;
  terms_hash: string;
}

export const MAX_OFFER_SECONDS = 30 * 86_400; // factory: expires_at <= now + 30 days
export const MAX_DEADLINE_SECONDS = 5 * 365 * 86_400; // factory: deadline <= now + 5 years

/** Same rules as the sponsor's `checkOffer` (experiments/e4/factory-policy.mjs), shape-level. */
export function validateOffer(o: Offer, now: number, approvedToken: string): void {
  for (const k of ['organizer', 'recipient'] as const)
    if (!STRKEY_C.test(o[k])) throw new KeoError('INVALID_TERMS', `${k} must be a smart account`);
  if (o.token !== approvedToken) throw new KeoError('INVALID_TERMS', 'token is not approved');
  if (!HEX64.test(o.salt) || !HEX64.test(o.terms_hash))
    throw new KeoError('INVALID_TERMS', 'offer hashes');
  const t = BigInt(now);
  if (o.expires_at <= t || o.expires_at > t + BigInt(MAX_OFFER_SECONDS))
    throw new KeoError('INVALID_TERMS', 'offer expiry outside 30 days');
  if (o.deadline <= t || o.deadline > t + BigInt(MAX_DEADLINE_SECONDS))
    throw new KeoError('INVALID_TERMS', 'deadline outside 5 years');
}

// ======================================================================= Terms version 2 (D39)
//
// Same commitment mechanics as v1: terms_hash = sha256(UTF-8 canonical JSON), a 32-byte value, so
// the deployed factory (`terms_hash: BytesN<32>`, opaque to the contract) accepts it unchanged.
// v2 differs only in WHAT is committed for the organizer's entry and the exchange rate, so GBP and
// EUR (and any six-decimal rate) are exact:
//   entered_minor    organizer entry in integer minor units of `entered_currency` (kobo, pence, cents)
//   entered_decimals minor-unit exponent of that currency (always 2)
//   rate_micro       integer; `rate_micro / 10^rate_decimals` units of `entered_currency` per ONE
//                    settlement unit (direction is explicit in `rate_direction`)
//   rate_source, rate_captured_at, rounding   the creation-time snapshot identity and D08 policy
//   settlement_decimals   the settlement asset's precision (7 for Circle testnet USDC and KEOTEST)
// `amount_base` is DERIVED from entry and rate (ceil, D08) and must reproduce exactly; no rate or
// amount field is ever trusted on its own. `salt` is the public deployment salt; `blinding` is
// private commitment randomness and never leaves the server. No member personal data.

export const TERMS_VERSION_V2 = '2';
export const RATE_DIRECTION = 'entered_currency_per_settlement_unit';
export const NETWORK_PASSPHRASE: Record<Network, string> = {
  testnet: 'Test SDF Network ; September 2015',
};
export const TERMS_V2_KEYS = [
  'amount_base',
  'blinding',
  'deadline',
  'entered_currency',
  'entered_decimals',
  'entered_minor',
  'expected_members',
  'factory',
  'goal_base',
  'network',
  'rate_captured_at',
  'rate_decimals',
  'rate_direction',
  'rate_micro',
  'rate_source',
  'rounding',
  'salt',
  'settlement_decimals',
  'title',
  'token',
  'type',
  'v',
] as const;
export type TermsV2Key = (typeof TERMS_V2_KEYS)[number];
export type TermsV2 = Record<TermsV2Key, string>;
export type TermsDoc = TermsV1 | TermsV2;

const INTEGER_V2 = new Set<string>([
  'amount_base',
  'deadline',
  'entered_decimals',
  'entered_minor',
  'expected_members',
  'goal_base',
  'rate_decimals',
  'rate_micro',
  'settlement_decimals',
]);
const INT_RE = /^(0|[1-9]\d*)$/;
const ISO_MS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const RATE_DECIMALS_V2 = 6;
const INT64_MAX = 9_223_372_036_854_775_807n;
const MAX_TITLE_CODEPOINTS = 120;
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
const LONE_SURROGATE_RE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const bad = (m: string): never => {
  throw new KeoError('INVALID_TERMS', m);
};

/** The canonical v2 title: NFC, well-formed Unicode, no control characters, 1 to 120 characters. */
function canonicalTitle(raw: string): string {
  if (typeof raw !== 'string' || LONE_SURROGATE_RE.test(raw))
    return bad('title is not well-formed text');
  const t = raw.normalize('NFC');
  if (CONTROL_RE.test(t)) return bad('title has control characters');
  if (t.trim().length === 0 || [...t].length > MAX_TITLE_CODEPOINTS) return bad('title length');
  return t;
}

/** The settlement amount a v2 document's own entry and rate imply (D08, exact integers). */
function impliedAmountV2(o: Record<string, string>): bigint {
  const num = BigInt(o.entered_minor as string) * 10n ** BigInt(o.settlement_decimals as string);
  const den = 10n ** BigInt(o.entered_decimals as string);
  const rate = BigInt(o.rate_micro as string);
  const scale = 10n ** BigInt(o.rate_decimals as string);
  // ceil(entered_minor * 10^sd * scale / (10^ed * rate_micro)), required amounts round up.
  const n = num * scale;
  const d = den * rate;
  return (n + d - 1n) / d;
}

/** Canonical JSON text of a v2 terms document. Throws INVALID_TERMS on any deviation. */
export function canonicalTermsV2(doc: Record<string, unknown>): string {
  const keys = Object.keys(doc).sort();
  if (keys.join(',') !== TERMS_V2_KEYS.join(','))
    bad(`terms keys: ${keys.join(',').slice(0, 200)}`);
  const o: Record<string, string> = {};
  for (const k of TERMS_V2_KEYS) {
    const v = doc[k];
    if (typeof v !== 'string') bad(`terms.${k} must be a string`);
    o[k] = v as string;
  }
  for (const k of INTEGER_V2) if (!INT_RE.test(o[k] as string)) bad(`terms.${k}: integer`);
  for (const k of ['salt', 'blinding'] as const)
    if (!HEX64.test(o[k] as string)) bad(`terms.${k}: 32-byte hex`);
  if (o.salt === o.blinding) bad('salt and blinding must differ');
  if (o.v !== TERMS_VERSION_V2) bad('terms.v must be "2"');
  if (!TYPES.has(o.type as string)) bad(`terms.type ${o.type}`);
  if (!(DISPLAY_CURRENCIES as readonly string[]).includes(o.entered_currency as string))
    bad('terms.entered_currency');
  if (o.entered_decimals !== String(MINOR_DECIMALS)) bad('terms.entered_decimals must be 2');
  if (o.rate_decimals !== String(RATE_DECIMALS_V2)) bad('terms.rate_decimals must be 6');
  if (o.rate_direction !== RATE_DIRECTION) bad('terms.rate_direction');
  if (!['demo', 'manual', 'live'].includes(o.rate_source as string)) bad('terms.rate_source');
  if (o.rounding !== ROUNDING_POLICY) bad('terms.rounding');
  if (o.network !== NETWORK_PASSPHRASE.testnet) bad('terms.network');
  if (!STRKEY_C.test(o.factory as string) || !STRKEY_C.test(o.token as string))
    bad('factory and token must be contract IDs');
  const at = o.rate_captured_at as string;
  if (!ISO_MS_RE.test(at) || new Date(at).toISOString() !== at)
    bad('terms.rate_captured_at must be canonical UTC');
  const sd = Number(o.settlement_decimals);
  if (!Number.isInteger(sd) || sd > 18) bad('terms.settlement_decimals');
  const big = (k: string) => BigInt(o[k] as string);
  if (big('amount_base') > I128_MAX || big('goal_base') > I128_MAX) bad('amount out of range');
  if (big('entered_minor') > MAX_ENTERED_MINOR) bad('terms.entered_minor out of range');
  if (big('rate_micro') <= 0n || big('rate_micro') > INT64_MAX) bad('terms.rate_micro');
  const members = Number(o.expected_members);
  if (!Number.isSafeInteger(members) || members < 1 || members > 100_000) bad('expected members');
  if (big('deadline') <= 0n || big('deadline') > INT64_MAX) bad('deadline');
  o.title = canonicalTitle(o.title as string);
  // Entry, rate and settlement amount must agree (the defect Prompt 12A fixes at the root).
  if (o.type === 'flexible') {
    if (o.amount_base !== '0' || o.entered_minor !== '0')
      bad('a flexible collection has no required amount');
  } else {
    if (big('amount_base') === 0n) bad('a required amount must be above zero');
    if (impliedAmountV2(o) !== big('amount_base'))
      bad('settlement amount does not match entry and rate');
  }
  const out: Record<string, string> = {};
  for (const k of TERMS_V2_KEYS) out[k] = o[k] as string;
  return JSON.stringify(out);
}

export const termsHashBytesV2 = (doc: Record<string, unknown>): Buffer =>
  createHash('sha256').update(canonicalTermsV2(doc), 'utf8').digest();

/** The canonical text of whichever supported version the document declares. */
export function canonicalTermsAny(doc: Record<string, unknown>): string {
  if (doc.v === TERMS_VERSION) return canonicalTerms(doc);
  if (doc.v === TERMS_VERSION_V2) return canonicalTermsV2(doc);
  return bad(`unsupported terms version ${String(doc.v).slice(0, 10)}`);
}
export const termsHashAnyHex = (doc: Record<string, unknown>): string =>
  createHash('sha256').update(canonicalTermsAny(doc), 'utf8').digest('hex');

/**
 * Verifies stored canonical text against its commitment, for either version: the text must parse,
 * re-canonicalise to the SAME bytes (no reordering, spacing or un-normalised text), and hash to
 * the expected value. Returns the parsed document.
 */
export function verifyCanonicalText(canonical: string, expectedHashHex: string): TermsDoc {
  if (!HEX64.test(expectedHashHex)) throw new KeoError('TERMS_MISMATCH', 'expected hash format');
  let doc: Record<string, unknown>;
  try {
    doc = JSON.parse(canonical) as Record<string, unknown>;
    if (canonicalTermsAny(doc) !== canonical) throw new KeoError('TERMS_MISMATCH', 'not canonical');
  } catch (e) {
    throw e instanceof KeoError && e.code === 'TERMS_MISMATCH'
      ? e
      : new KeoError('TERMS_MISMATCH', 'stored terms are not valid');
  }
  const actual = createHash('sha256').update(canonical, 'utf8').digest();
  if (!timingSafeEqual(actual, Buffer.from(expectedHashHex, 'hex')))
    throw new KeoError('TERMS_MISMATCH');
  return doc as unknown as TermsDoc;
}

/** The persisted facts about a collection from which terms are derived, never the other way round. */
export interface TermsSource {
  network: Network;
  type: CollectionType;
  title: string;
  /** Fixed amount or Minimum floor in settlement base units; null for Flexible. */
  amountBase: bigint | null;
  goalBase: bigint | null;
  expectedMembers: number;
  deadlineUnix: number;
  tokenContract: string;
  tokenDecimals: number;
  factoryContract: string;
  /** Organizer entry in minor units of `enteredCurrency`; null or 0 for Flexible. */
  enteredMinor: bigint | null;
  enteredCurrency: DisplayCurrency;
  /** The rate snapshot persisted for this collection at creation. */
  rate: RateSnapshot;
}

function assertAmountMatchesEntry(src: TermsSource): void {
  if (src.rate.currency !== src.enteredCurrency) bad('rate currency differs from entry currency');
  if (src.type === 'flexible') {
    if (src.amountBase !== null || (src.enteredMinor ?? 0n) !== 0n)
      bad('a flexible collection has no required amount');
    return;
  }
  if (src.amountBase === null || src.enteredMinor === null) bad('a required amount is missing');
  const implied = requiredBaseFromEntered(src.enteredMinor as bigint, src.rate, src.tokenDecimals);
  if (implied !== src.amountBase) bad('settlement amount does not match entry and rate');
}

/** Every non-secret v2 field, derived from persisted data. Throws if the data is inconsistent. */
export function expectedTermsV2(src: TermsSource): Omit<TermsV2, 'salt' | 'blinding'> {
  assertAmountMatchesEntry(src);
  return {
    v: TERMS_VERSION_V2,
    network: NETWORK_PASSPHRASE[src.network],
    factory: src.factoryContract,
    token: src.tokenContract,
    type: src.type,
    amount_base: (src.amountBase ?? 0n).toString(),
    goal_base: (src.goalBase ?? 0n).toString(),
    expected_members: String(src.expectedMembers),
    deadline: String(src.deadlineUnix),
    title: canonicalTitle(src.title),
    settlement_decimals: String(src.tokenDecimals),
    entered_minor: (src.enteredMinor ?? 0n).toString(),
    entered_decimals: String(MINOR_DECIMALS),
    entered_currency: src.enteredCurrency,
    rate_micro: src.rate.perUnitMicro.toString(),
    rate_decimals: String(RATE_DECIMALS_V2),
    rate_direction: RATE_DIRECTION,
    rate_source: src.rate.source,
    rate_captured_at: new Date(src.rate.capturedAt).toISOString(),
    rounding: src.rate.rounding,
  };
}

/** Builds the v2 document for a collection. Only the two random values come from outside. */
export function deriveTermsV2(
  src: TermsSource,
  secrets: { salt: string; blinding: string },
): TermsV2 {
  const doc: TermsV2 = { ...expectedTermsV2(src), salt: secrets.salt, blinding: secrets.blinding };
  canonicalTermsV2(doc); // validates shapes, ranges and the amount/entry/rate agreement
  return doc;
}

/**
 * Checks any supported document against the persisted facts. Used before freezing a proposed
 * document and every time stored terms are read. v1 documents are verified, never produced.
 */
export function assertTermsMatchSource(
  doc: Record<string, unknown>,
  src: TermsSource,
  code: 'INVALID_TERMS' | 'TERMS_MISMATCH' = 'INVALID_TERMS',
): void {
  try {
    checkTermsAgainstSource(doc, src, code);
  } catch (e) {
    // Inconsistent persisted data or documents surface under the caller's chosen code.
    if (e instanceof KeoError && e.code === 'INVALID_TERMS') throw new KeoError(code, e.detail);
    throw e;
  }
}

function checkTermsAgainstSource(
  doc: Record<string, unknown>,
  src: TermsSource,
  code: 'INVALID_TERMS' | 'TERMS_MISMATCH',
): void {
  const fail = (m: string): never => {
    throw new KeoError(code, m);
  };
  canonicalTermsAny(doc); // shape, ranges and internal consistency
  if (doc.v === TERMS_VERSION_V2) {
    const want = expectedTermsV2(src) as Record<string, string>;
    for (const k of Object.keys(want))
      if (doc[k] !== want[k]) fail(`terms.${k} differs from the collection`);
    return;
  }
  // Version 1 (read-only): same persisted facts, whole-number entry and rate.
  assertAmountMatchesEntry(src);
  const d = doc as unknown as TermsV1;
  const checks: Array<[string, string, string]> = [
    ['network', d.network, NETWORK_PASSPHRASE[src.network]],
    ['factory', d.factory, src.factoryContract],
    ['token', d.token, src.tokenContract],
    ['type', d.type, src.type],
    ['amount_base', d.amount_base, (src.amountBase ?? 0n).toString()],
    ['goal_base', d.goal_base, (src.goalBase ?? 0n).toString()],
    ['expected_members', d.expected_members, String(src.expectedMembers)],
    ['deadline', d.deadline, String(src.deadlineUnix)],
    ['title', d.title, src.title.normalize('NFC')],
    ['entered_currency', d.entered_currency, src.enteredCurrency],
  ];
  for (const [k, got, want] of checks)
    if (got !== want) fail(`terms.${k} differs from the collection`);
  const entered = src.enteredMinor ?? 0n;
  const minorPer = 10n ** BigInt(MINOR_DECIMALS);
  if (entered % minorPer !== 0n || d.entered_amount !== (entered / minorPer).toString())
    fail('terms.entered_amount differs from the collection');
  if (
    src.rate.perUnitMicro % RATE_SCALE !== 0n ||
    d.demo_rate !== (src.rate.perUnitMicro / RATE_SCALE).toString()
  )
    fail('terms.demo_rate differs from the collection');
}
