// D24 canonical terms, version 1: byte-compatible with the deployed factory fixtures from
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
import { wholeRate, type DisplayCurrency, type RateSnapshot } from './currency';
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
export function publicTermsView(doc: TermsV1): Omit<TermsV1, 'blinding'> {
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
