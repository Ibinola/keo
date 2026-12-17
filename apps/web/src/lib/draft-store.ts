'use client';

// LOCAL DEMONSTRATION DRAFT ADAPTER (Prompt 13C). Keo has no authentication yet, so the app cannot
// safely write drafts to shared server records without exposing one visitor's data to another.
// Drafts therefore live in this browser's localStorage, versioned and validated on read. Only
// non-secret draft facts are stored: titles, amounts, names, lifecycle state and public terms
// fingerprints. Never put keys, signed envelopes, credentials or real invitation secrets here.
// When sign-in lands, replace this module with server calls backed by @keo/db; the shape of
// `Draft` (lib/draft.ts) is the integration boundary.
import { useSyncExternalStore } from 'react';
import { areTermsEditable, KeoError, type CollectionState } from '@keo/shared';
import {
  DRAFT_VERSION,
  emptyInput,
  OCCASIONS,
  reconcile,
  type Draft,
  type DraftInput,
  type StepNumber,
} from './draft';

export const STORAGE_KEY = 'keo.demo.drafts.v1';
const MAX_DRAFTS = 50;

interface Envelope {
  version: typeof DRAFT_VERSION;
  drafts: Draft[];
}

const STATES: readonly CollectionState[] = [
  'draft',
  'invitation_pending',
  'acceptance_pending',
  'accepted',
  'revocation_pending',
  'revoked',
  'approval_expired',
  'activation_pending',
  'active',
  'abandoned',
];

const str = (v: unknown, max = 2000): v is string => typeof v === 'string' && v.length <= max;

/** Shape-checks a stored record. Anything unexpected is dropped, never trusted. */
export function parseDraft(raw: unknown): Draft | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const d = raw as Record<string, unknown>;
  const i = d.input as Record<string, unknown> | undefined;
  if (
    d.v !== DRAFT_VERSION ||
    !str(d.id, 24) ||
    !/^[a-z0-9]{6,24}$/.test(d.id) ||
    !str(d.createdAt, 40) ||
    !str(d.updatedAt, 40) ||
    typeof d.revision !== 'number' ||
    !STATES.includes(d.state as CollectionState) ||
    ![1, 2, 3, 4].includes(d.step as number) ||
    typeof i !== 'object' ||
    i === null
  )
    return null;
  const base = emptyInput();
  for (const k of Object.keys(base) as (keyof DraftInput)[]) {
    if (typeof base[k] !== typeof i[k]) return null;
    if (typeof i[k] === 'string' && (i[k] as string).length > 2000) return null;
  }
  if (!['fixed', 'minimum', 'flexible'].includes(i.type as string)) return null;
  if (!['NGN', 'GBP', 'USD', 'EUR'].includes(i.currency as string)) return null;
  if (!['other', 'self'].includes(i.recipientKind as string)) return null;
  if (i.occasion !== '' && !(OCCASIONS as readonly string[]).includes(i.occasion as string))
    return null;
  return d as unknown as Draft;
}

function readRaw(): string {
  try {
    return window.localStorage.getItem(STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

function decode(raw: string): Draft[] {
  if (!raw) return [];
  try {
    const env = JSON.parse(raw) as Partial<Envelope>;
    if (env.version !== DRAFT_VERSION || !Array.isArray(env.drafts)) return [];
    return env.drafts.map(parseDraft).filter((d): d is Draft => d !== null);
  } catch {
    return [];
  }
}

// ------------------------------------------------------------------------- external store
let cachedRaw: string | null = null;
let cached: Draft[] = [];
const serverSnapshot = (): Draft[] | undefined => undefined;
const listeners = new Set<() => void>();

function snapshot(): Draft[] {
  const raw = readRaw();
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cached = decode(raw);
  }
  return cached;
}

function emit() {
  for (const l of listeners) l();
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY || e.key === null) cb();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener('storage', onStorage);
  };
}

function write(drafts: Draft[]) {
  const env: Envelope = { version: DRAFT_VERSION, drafts };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(env));
  } catch {
    throw new KeoError('INVALID_TRANSITION', 'Your browser would not save the draft.');
  }
  emit();
}

/** All local drafts (newest first). `undefined` until the browser has loaded them. */
export function useDrafts(): Draft[] | undefined {
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}

export function useDraft(id: string): Draft | null | undefined {
  const all = useDrafts();
  if (all === undefined) return undefined;
  const found = all.find((d) => d.id === id);
  return found ? reconcile(found, Date.now()) : null;
}

// ------------------------------------------------------------------------------ mutations
function newId(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return (
    Array.from(bytes, (b) => (b % 36).toString(36)).join('') + Date.now().toString(36).slice(-3)
  );
}

export function listDrafts(): Draft[] {
  return [...snapshot()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getDraft(id: string): Draft | null {
  const d = snapshot().find((x) => x.id === id);
  return d ? reconcile(d, Date.now()) : null;
}

export function createDraft(input: DraftInput, step: StepNumber = 1): Draft {
  const all = snapshot();
  if (all.length >= MAX_DRAFTS)
    throw new KeoError('INVALID_TRANSITION', 'Too many drafts. Discard one first.');
  const now = new Date().toISOString();
  const d: Draft = {
    v: DRAFT_VERSION,
    id: newId(),
    createdAt: now,
    updatedAt: now,
    revision: 1,
    state: 'draft',
    step,
    input,
  };
  write([d, ...all]);
  return d;
}

/**
 * Writes a changed draft. `expectedRevision` is the revision the caller last read; a different one
 * means another tab or an earlier click already changed it, and the write is refused.
 */
export function saveDraft(next: Draft, expectedRevision: number): Draft {
  const all = snapshot();
  const cur = all.find((d) => d.id === next.id);
  if (!cur) throw new KeoError('INVALID_TRANSITION', 'This draft no longer exists.');
  if (cur.revision !== expectedRevision)
    throw new KeoError('INVALID_TRANSITION', 'This draft changed in another tab. Reload it first.');
  // Terms and recipient freeze when the draft leaves the editable state (lifecycle: areTermsEditable).
  if (!areTermsEditable(cur.state)) {
    if (JSON.stringify(next.input) !== JSON.stringify(cur.input))
      throw new KeoError('TERMS_LOCKED', 'These terms are locked and cannot be changed.');
    if (cur.frozen && JSON.stringify(next.frozen) !== JSON.stringify(cur.frozen))
      throw new KeoError('TERMS_LOCKED', 'These terms are locked and cannot be changed.');
  }
  const saved: Draft = { ...next, revision: cur.revision + 1, updatedAt: new Date().toISOString() };
  write(all.map((d) => (d.id === saved.id ? saved : d)));
  return saved;
}

/** Only an editable draft (nothing sent, nothing signed) can be discarded. */
export function discardDraft(id: string): void {
  const all = snapshot();
  const cur = all.find((d) => d.id === id);
  if (!cur) return;
  if (cur.state !== 'draft')
    throw new KeoError(
      'TERMS_LOCKED',
      'Only a draft can be discarded. Cancel the collection instead.',
    );
  write(all.filter((d) => d.id !== id));
}

/** Test and demo reset: removes every local draft. */
export function clearAllDrafts(): void {
  write([]);
}
