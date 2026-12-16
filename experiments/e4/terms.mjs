// D24 version 1 terms commitment for the Prompt 11 test fixture. Interim harness copy: Prompt 12
// moves this into packages/shared with full test vectors. Canonical form (docs/architecture.md):
// every key present, keys sorted by code point, no whitespace, every value a string, integers as
// decimal strings without leading zeros, byte values as 64-character lowercase hex, other strings
// NFC-normalized. terms_hash = sha256(UTF-8 bytes of that JSON).
import { createHash } from 'node:crypto';

export const TERMS_KEYS = Object.freeze([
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
]);
const INTEGER = new Set([
  'amount_base',
  'deadline',
  'demo_rate',
  'entered_amount',
  'expected_members',
  'goal_base',
]);
const HEX32 = new Set(['blinding', 'salt']);
const TYPES = new Set(['fixed', 'minimum', 'flexible']);

export function canonicalTerms(doc) {
  const keys = Object.keys(doc).sort();
  if (keys.join(',') !== TERMS_KEYS.join(',')) throw new Error(`terms keys: ${keys}`);
  const out = {};
  for (const k of TERMS_KEYS) {
    const v = doc[k];
    if (typeof v !== 'string') throw new Error(`terms.${k} must be a string`);
    if (INTEGER.has(k) && !/^(0|[1-9]\d*)$/.test(v)) throw new Error(`terms.${k}: integer`);
    if (HEX32.has(k) && !/^[0-9a-f]{64}$/.test(v)) throw new Error(`terms.${k}: 32-byte hex`);
    out[k] = INTEGER.has(k) || HEX32.has(k) ? v : v.normalize('NFC');
  }
  if (out.v !== '1') throw new Error('terms.v must be "1"');
  if (!TYPES.has(out.type)) throw new Error(`terms.type ${out.type}`);
  return JSON.stringify(out); // keys inserted in sorted order; JSON.stringify adds no whitespace
}
export const termsHash = (doc) => createHash('sha256').update(canonicalTerms(doc), 'utf8').digest();

/**
 * Base units for an amount entered in local currency at the demo rate (local units per 1 token
 * unit). Required amounts round up (D08). Integers only: no floats anywhere.
 */
export function requiredBaseUnits(enteredLocal, ratePerToken, decimals = 7) {
  const n = BigInt(enteredLocal) * 10n ** BigInt(decimals);
  const d = BigInt(ratePerToken);
  if (d <= 0n) throw new Error('rate must be positive');
  return (n + d - 1n) / d;
}
