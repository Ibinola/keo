'use client';

// LOCAL DEMONSTRATION STORE for the contribution journey (Prompt 13D). Same boundary as
// draft-store.ts: no authentication or server records exist yet, so participation (joined members,
// payment attempts, which member this device is) lives in this browser's localStorage, versioned
// and shape-checked on read. It holds display names, member numbers and amounts only: no keys,
// secrets, invitation tokens or transaction hashes (none exist). Replace with @keo/db and the
// indexer when sign-in lands; `Part` in participation.ts is the integration boundary.
import { useEffect, useReducer, useSyncExternalStore } from 'react';
import { KeoError } from '@keo/shared';
import {
  emptyData,
  emptyPart,
  PARTICIPATION_VERSION,
  type Attempt,
  type LocalMember,
  type Part,
  type Payout,
  type ParticipationData,
} from './participation';

export const PARTICIPATION_KEY = 'keo.demo.participation.v1';
const MAX_COLLECTIONS = 60;
const MAX_ROWS = 500;
const CODE_RE = /^(demo-wedding|new-[a-z0-9]{6,24})$/;
const NUM_RE = /^[1-9]\d{0,8}$/;
const STATUS = ['pending', 'uncertain', 'confirmed', 'failed'];

const isStr = (v: unknown, max = 200): v is string => typeof v === 'string' && v.length <= max;

function parseMember(m: unknown): LocalMember | null {
  const r = m as Record<string, unknown>;
  if (typeof r !== 'object' || r === null) return null;
  if (!isStr(r.number, 9) || !NUM_RE.test(r.number)) return null;
  if (!isStr(r.name, 200) || r.name.length === 0) return null;
  if (r.kind !== 'contributor' && r.kind !== 'organizer') return null;
  if (!isStr(r.joinedAt, 40)) return null;
  return r as unknown as LocalMember;
}

function parseAttempt(a: unknown): Attempt | null {
  const r = a as Record<string, unknown>;
  if (typeof r !== 'object' || r === null) return null;
  if (!isStr(r.id, 40) || !isStr(r.key, 80) || !isStr(r.memberNumber, 9)) return null;
  if (!NUM_RE.test(r.memberNumber)) return null;
  if (!isStr(r.base, 40) || !/^[1-9]\d{0,38}$/.test(r.base)) return null;
  if (r.enteredMinor !== null && !(isStr(r.enteredMinor, 40) && /^\d+$/.test(r.enteredMinor)))
    return null;
  if (!['NGN', 'GBP', 'USD', 'EUR'].includes(r.currency as string)) return null;
  if (!STATUS.includes(r.status as string)) return null;
  if (!isStr(r.createdAt, 40) || !isStr(r.updatedAt, 40)) return null;
  return r as unknown as Attempt;
}

function parsePayout(p: unknown): Payout | null {
  const r = p as Record<string, unknown>;
  if (typeof r !== 'object' || r === null) return null;
  if (!isStr(r.id, 40) || !isStr(r.base, 40) || !/^[1-9]\d{0,38}$/.test(r.base)) return null;
  if (!['organizer', 'recipient', 'contributor'].includes(r.by as string)) return null;
  if (!isStr(r.createdAt, 40)) return null;
  return r as unknown as Payout;
}

/** Anything unexpected is dropped, never trusted. */
export function parsePart(raw: unknown): Part | null {
  const r = raw as Record<string, unknown>;
  if (typeof r !== 'object' || r === null) return null;
  if (!Array.isArray(r.members) || !Array.isArray(r.attempts)) return null;
  const members = r.members.slice(0, MAX_ROWS).map(parseMember);
  const attempts = r.attempts.slice(0, MAX_ROWS).map(parseAttempt);
  if (members.includes(null) || attempts.includes(null)) return null;
  const dev = (r.device ?? {}) as Record<string, unknown>;
  const device: Part['device'] = {};
  for (const k of ['contributor', 'organizer'] as const) {
    const v = dev[k];
    if (v === undefined) continue;
    if (!isStr(v, 9) || !NUM_RE.test(v)) return null;
    device[k] = v;
  }
  if (r.payouts !== undefined && !Array.isArray(r.payouts)) return null;
  const payouts = (r.payouts ?? []).slice(0, MAX_ROWS).map(parsePayout);
  if (payouts.includes(null)) return null;
  return {
    members: members as LocalMember[],
    attempts: attempts as Attempt[],
    device,
    ...(payouts.length > 0 ? { payouts: payouts as Payout[] } : {}),
    ...(r.closed === true ? { closed: true } : {}),
  };
}

export function decode(raw: string): ParticipationData {
  if (!raw) return emptyData();
  try {
    const env = JSON.parse(raw) as { v?: unknown; byCode?: Record<string, unknown> };
    if (env.v !== PARTICIPATION_VERSION || typeof env.byCode !== 'object' || env.byCode === null)
      return emptyData();
    const out = emptyData();
    for (const [code, p] of Object.entries(env.byCode).slice(0, MAX_COLLECTIONS)) {
      if (!CODE_RE.test(code)) continue;
      const part = parsePart(p);
      if (part) out.byCode[code] = part;
    }
    return out;
  } catch {
    return emptyData();
  }
}

function readRaw(): string {
  try {
    return window.localStorage.getItem(PARTICIPATION_KEY) ?? '';
  } catch {
    return '';
  }
}

let cachedRaw: string | null = null;
let cached: ParticipationData = emptyData();
const listeners = new Set<() => void>();
const serverSnapshot = (): ParticipationData | undefined => undefined;

function snapshot(): ParticipationData {
  const raw = readRaw();
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cached = decode(raw);
  }
  return cached;
}

const emit = () => listeners.forEach((l) => l());

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === PARTICIPATION_KEY || e.key === null) cb();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener('storage', onStorage);
  };
}

// Refresh a mounted practice screen when its real closing date arrives. The store also
// checks the current time on each write, including when the browser delays this timer.
export function usePracticeDeadline(deadlineMs?: number) {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (deadlineMs === undefined || !Number.isFinite(deadlineMs)) return;
    let timer: ReturnType<typeof setTimeout>;
    function schedule(end: number) {
      const left = end - Date.now();
      if (left <= 0) refresh();
      else timer = setTimeout(() => schedule(end), Math.min(left, 2147483647));
    }
    schedule(deadlineMs);
    return () => clearTimeout(timer);
  }, [deadlineMs]);
}

/** `undefined` until the browser has loaded the store. */
export function useParticipation(): ParticipationData | undefined {
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}

export const getParticipation = (): ParticipationData => snapshot();
export const getPart = (code: string): Part => snapshot().byCode[code] ?? emptyPart();

/**
 * Read-modify-write on the LATEST stored copy, so a second tab or a repeated tap builds on
 * whatever is already saved instead of overwriting it.
 */
export function updatePart<T>(code: string, fn: (p: Part) => { part: Part; result: T }): T {
  if (!CODE_RE.test(code)) throw new KeoError('INVALID_TRANSITION', 'Unknown collection.');
  const data = snapshot();
  if (!data.byCode[code] && Object.keys(data.byCode).length >= MAX_COLLECTIONS)
    throw new KeoError('INVALID_TRANSITION', 'Too many collections in this browser.');
  const { part, result } = fn(data.byCode[code] ?? emptyPart());
  const next: ParticipationData = {
    v: PARTICIPATION_VERSION,
    byCode: { ...data.byCode, [code]: part },
  };
  try {
    window.localStorage.setItem(PARTICIPATION_KEY, JSON.stringify(next));
  } catch {
    throw new KeoError('INVALID_TRANSITION', 'Your browser would not save this.');
  }
  emit();
  return result;
}

export function clearParticipation(): void {
  try {
    window.localStorage.removeItem(PARTICIPATION_KEY);
  } catch {
    /* nothing stored */
  }
  emit();
}

export function newAttemptId(): string {
  const b = new Uint8Array(5);
  crypto.getRandomValues(b);
  return (
    'r' +
    Array.from(b, (x) => x.toString(36).padStart(2, '0'))
      .join('')
      .slice(0, 9)
  );
}
