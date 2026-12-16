// Deterministic JSON for identity checks (idempotency contexts): keys NFC-normalised FIRST, then
// sorted, with any two keys that normalise to the same text REJECTED at every level (they would
// otherwise silently overwrite each other). Strings are NFC and well-formed. Numbers must be safe
// integers and money is passed as decimal strings. Only plain objects, arrays and primitives.
import { KeoError } from './errors';

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const bad = (m: string): never => {
  throw new KeoError('INVALID_AMOUNT', m);
};

function text(s: string): string {
  if (LONE_SURROGATE.test(s)) bad('canonical JSON: malformed text');
  return s.normalize('NFC');
}

function walk(v: unknown, depth: number): unknown {
  if (depth > 8) return bad('canonical JSON too deep');
  if (v === null || typeof v === 'boolean') return v;
  if (typeof v === 'string') return text(v);
  if (typeof v === 'number') {
    if (!Number.isSafeInteger(v)) bad('canonical JSON number');
    return v;
  }
  if (Array.isArray(v)) return v.map((x) => walk(x, depth + 1));
  if (typeof v === 'object') {
    const proto = Object.getPrototypeOf(v);
    if (proto !== Object.prototype && proto !== null) bad('canonical JSON: plain objects only');
    const entries = new Map<string, unknown>();
    for (const k of Object.keys(v as object)) {
      const val = (v as Record<string, unknown>)[k];
      if (val === undefined) continue;
      const nk = text(k);
      if (entries.has(nk)) bad('canonical JSON: duplicate key after normalisation');
      entries.set(nk, walk(val, depth + 1));
    }
    // A null-prototype target keeps "__proto__" an ordinary key.
    const out: Record<string, unknown> = Object.create(null);
    for (const k of [...entries.keys()].sort()) out[k] = entries.get(k);
    return out;
  }
  return bad('canonical JSON value');
}

export const canonicalJson = (v: unknown): string => JSON.stringify(walk(v, 0));

/**
 * Parses JSON text strictly: standard JSON only, and any repeated object key (compared after NFC
 * normalisation, so "é" and "é" collide) is rejected. JSON.parse alone would let the last
 * duplicate silently win.
 */
export function parseStrictJson(src: string): unknown {
  let i = 0;
  const fail = (m = 'malformed JSON'): never => {
    throw new KeoError('INVALID_TERMS', m);
  };
  const ws = () => {
    while (i < src.length && ' \t\n\r'.includes(src[i] as string)) i++;
  };
  const str = (): string => {
    const start = i;
    if (src[i] !== '"') fail();
    i++;
    while (i < src.length && src[i] !== '"') {
      if ((src.charCodeAt(i) as number) < 0x20) fail();
      i += src[i] === '\\' ? 2 : 1;
    }
    if (i >= src.length) fail();
    i++;
    return JSON.parse(src.slice(start, i)) as string;
  };
  const val = (d: number): unknown => {
    if (d > 8) fail('JSON too deep');
    ws();
    const c = src[i];
    if (c === '{') {
      i++;
      const seen = new Set<string>();
      const out: Record<string, unknown> = Object.create(null);
      ws();
      if (src[i] === '}') return (i++, out);
      for (;;) {
        ws();
        const k = str();
        const nk = text(k);
        if (seen.has(nk)) fail('duplicate key');
        seen.add(nk);
        ws();
        if (src[i++] !== ':') fail();
        out[k] = val(d + 1);
        ws();
        const n = src[i++];
        if (n === '}') return out;
        if (n !== ',') fail();
      }
    }
    if (c === '[') {
      i++;
      const out: unknown[] = [];
      ws();
      if (src[i] === ']') return (i++, out);
      for (;;) {
        out.push(val(d + 1));
        ws();
        const n = src[i++];
        if (n === ']') return out;
        if (n !== ',') fail();
      }
    }
    if (c === '"') return str();
    const m = /^(true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(src.slice(i));
    if (!m) return fail();
    i += (m[0] as string).length;
    return JSON.parse(m[0] as string);
  };
  const v = val(0);
  ws();
  if (i !== src.length) fail();
  return v;
}
