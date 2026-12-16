// Deterministic JSON for identity checks (idempotency contexts, terms-like documents): object keys
// sorted by code point, no whitespace, strings NFC-normalised. Numbers must be safe integers and
// money is passed as decimal strings (never floats or bigint literals).
import { KeoError } from './errors';

function walk(v: unknown, depth: number): unknown {
  if (depth > 8) throw new KeoError('INVALID_AMOUNT', 'canonical JSON too deep');
  if (v === null || typeof v === 'boolean') return v;
  if (typeof v === 'string') return v.normalize('NFC');
  if (typeof v === 'number') {
    if (!Number.isSafeInteger(v)) throw new KeoError('INVALID_AMOUNT', 'canonical JSON number');
    return v;
  }
  if (Array.isArray(v)) return v.map((x) => walk(x, depth + 1));
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(o).sort()) {
      if (o[k] === undefined) continue;
      out[k.normalize('NFC')] = walk(o[k], depth + 1);
    }
    return out;
  }
  throw new KeoError('INVALID_AMOUNT', 'canonical JSON value');
}

export const canonicalJson = (v: unknown): string => JSON.stringify(walk(v, 0));
