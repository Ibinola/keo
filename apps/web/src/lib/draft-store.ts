'use client';

// DRAFT ADAPTER (Prompt 13C, account mode Prompt 14). One synchronous API, two backends:
//
// - Signed out ("local"): the browser-only DEMONSTRATION store in localStorage, unchanged from
//   13C. Versioned, shape-checked on read, revision-checked on write. Never imported into an
//   account and never sent to the server.
// - Signed in ("account"): drafts belong to the account and live in the database (@keo/db
//   account_drafts) through /api/drafts. The browser keeps an in-memory copy only (never
//   localStorage), writes are queued in order with the revision they replace, and the copy is
//   dropped when the account changes or the page reloads after sign-out.
//
// `Draft` (lib/draft.ts) is the boundary. Only unsent drafts live here in account mode: locking
// the terms turns a draft into a real collection record owned by the account (server-side).
import { useSyncExternalStore } from 'react';
import { areTermsEditable, KeoError } from '@keo/shared';
import {
  DRAFT_VERSION,
  parseDraft,
  reconcile,
  type Draft,
  type DraftInput,
  type StepNumber,
} from './draft';
import { api, ApiError } from './api';

export { parseDraft };
export const STORAGE_KEY = 'keo.demo.drafts.v1';
const MAX_DRAFTS = 50;

interface Envelope {
  version: typeof DRAFT_VERSION;
  drafts: Draft[];
}

// ------------------------------------------------------------------------- mode
type Sync = { status: 'idle' | 'saving' | 'error'; message: string | null };
interface AccountState {
  accountId: string;
  drafts: Draft[] | undefined;
  sync: Sync;
  queue: Promise<void>;
  pending: number;
}
let account: AccountState | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

/** Called by AccountProvider. Switching accounts drops every cached draft of the previous one. */
export function configureDraftStore(accountId: string | null): void {
  if ((account?.accountId ?? null) === accountId) return;
  if (accountId === null) {
    account = null;
    emit();
    return;
  }
  const state: AccountState = {
    accountId,
    drafts: undefined,
    sync: { status: 'idle', message: null },
    queue: Promise.resolve(),
    pending: 0,
  };
  account = state;
  guardUnload();
  void reloadAccountDrafts(state);
}

let unloadGuarded = false;
/** Asks the browser to warn before leaving while an account save is still on its way. */
function guardUnload() {
  if (unloadGuarded || typeof window === 'undefined') return;
  unloadGuarded = true;
  window.addEventListener('beforeunload', (e) => {
    if (account && account.pending > 0) e.preventDefault();
  });
}

async function reloadAccountDrafts(state: AccountState) {
  try {
    const r = await api<{ drafts: unknown[] }>('/api/drafts');
    if (account !== state) return; // the account changed while loading
    state.drafts = r.drafts.map(parseDraft).filter((d): d is Draft => d !== null);
  } catch (e) {
    if (account !== state) return;
    state.drafts = state.drafts ?? [];
    state.sync = {
      status: 'error',
      message: e instanceof ApiError ? e.message : 'Could not load your drafts.',
    };
  }
  emit();
}

export const isAccountMode = () => account !== null;

// ------------------------------------------------------------------------- local backend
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

let cachedRaw: string | null = null;
let cached: Draft[] = [];
const serverSnapshot = (): Draft[] | undefined => undefined;

function localSnapshot(): Draft[] {
  const raw = readRaw();
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cached = decode(raw);
  }
  return cached;
}

function snapshot(): Draft[] | undefined {
  return account ? account.drafts : localSnapshot();
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (!account && (e.key === STORAGE_KEY || e.key === null)) cb();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener('storage', onStorage);
  };
}

function writeLocal(drafts: Draft[]) {
  const env: Envelope = { version: DRAFT_VERSION, drafts };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(env));
  } catch {
    throw new KeoError('INVALID_TRANSITION', 'Your browser would not save the draft.');
  }
  emit();
}

// ------------------------------------------------------------------------- account backend
function enqueue(state: AccountState, op: () => Promise<void>) {
  state.pending += 1;
  state.sync = { status: 'saving', message: null };
  emit();
  state.queue = state.queue
    .then(op)
    .then(() => {
      if (account !== state) return;
      state.pending -= 1;
      if (state.pending === 0 && state.sync.status !== 'error')
        state.sync = { status: 'idle', message: null };
      emit();
    })
    .catch((e: unknown) => {
      if (account !== state) return;
      state.pending -= 1;
      state.sync = {
        status: 'error',
        message:
          e instanceof ApiError && e.code === 'CONFLICT'
            ? 'This draft changed on another device or tab. Your latest saved version is shown.'
            : e instanceof ApiError && e.status === 401
              ? 'You were signed out. Sign in again to keep saving.'
              : 'Your last change was not saved. Check your connection and try again.',
      };
      emit();
      void reloadAccountDrafts(state);
    });
}

function writeAccount(state: AccountState, drafts: Draft[]) {
  state.drafts = drafts;
  emit();
}

function requireLoaded(state: AccountState): Draft[] {
  if (!state.drafts) throw new KeoError('INVALID_TRANSITION', 'Your drafts are still loading.');
  return state.drafts;
}

/** Saving status for account drafts (always idle in the demonstration store). */
export function useDraftSync(): Sync & { account: boolean } {
  const get = () => account?.sync ?? IDLE;
  const s = useSyncExternalStore(subscribe, get, () => IDLE);
  return { ...s, account: account !== null };
}
const IDLE: Sync = { status: 'idle', message: null };

/** Resolves once every queued account write has reached the server (or failed). */
export async function flushDrafts(): Promise<void> {
  if (!account) return;
  await account.queue;
  if (account.sync.status === 'error')
    throw new KeoError('INVALID_TRANSITION', account.sync.message ?? '');
}

/** Forgets a locked draft locally (the server already moved it to a collection record). */
export function forgetDraft(id: string): void {
  if (!account?.drafts) return;
  writeAccount(
    account,
    account.drafts.filter((d) => d.id !== id),
  );
}

// ------------------------------------------------------------------------- shared API
/** All drafts (newest first). `undefined` until loaded. */
export function useDrafts(): Draft[] | undefined {
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}

export function useDraft(id: string): Draft | null | undefined {
  const all = useDrafts();
  if (all === undefined) return undefined;
  const found = all.find((d) => d.id === id);
  return found ? reconcile(found, Date.now()) : null;
}

/** A fresh random draft id. */
export function newId(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return (
    Array.from(bytes, (b) => (b % 36).toString(36)).join('') + Date.now().toString(36).slice(-3)
  );
}

export function listDrafts(): Draft[] {
  return [...(snapshot() ?? [])].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getDraft(id: string): Draft | null {
  const d = (snapshot() ?? []).find((x) => x.id === id);
  return d ? reconcile(d, Date.now()) : null;
}

export function createDraft(input: DraftInput, step: StepNumber = 1): Draft {
  const all = account ? requireLoaded(account) : localSnapshot();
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
  if (account) {
    const state = account;
    writeAccount(state, [d, ...all]);
    enqueue(state, async () => {
      await api('/api/drafts', { method: 'POST', body: { draft: d } });
    });
  } else writeLocal([d, ...all]);
  return d;
}

/**
 * Writes a changed draft. `expectedRevision` is the revision the caller last read; a different one
 * means another tab or an earlier click already changed it, and the write is refused.
 */
export function saveDraft(next: Draft, expectedRevision: number): Draft {
  const all = account ? requireLoaded(account) : localSnapshot();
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
  if (account) {
    // Account drafts only change while unsent; lifecycle steps happen on the server.
    if (saved.state !== 'draft')
      throw new KeoError('INVALID_TRANSITION', 'Use “Lock terms” to continue.');
    const state = account;
    writeAccount(
      state,
      all.map((d) => (d.id === saved.id ? saved : d)),
    );
    enqueue(state, async () => {
      await api(`/api/drafts/${saved.id}`, {
        method: 'PUT',
        body: { draft: saved, expectedRevision },
      });
    });
  } else writeLocal(all.map((d) => (d.id === saved.id ? saved : d)));
  return saved;
}

/** Only an editable draft (nothing sent, nothing signed) can be discarded. */
export function discardDraft(id: string): void {
  const all = account ? requireLoaded(account) : localSnapshot();
  const cur = all.find((d) => d.id === id);
  if (!cur) return;
  if (cur.state !== 'draft')
    throw new KeoError(
      'TERMS_LOCKED',
      'Only a draft can be discarded. Cancel the collection instead.',
    );
  if (account) {
    const state = account;
    writeAccount(
      state,
      all.filter((d) => d.id !== id),
    );
    enqueue(state, async () => {
      await api(`/api/drafts/${id}`, { method: 'DELETE' });
    });
  } else writeLocal(all.filter((d) => d.id !== id));
}

/** Loads the account's drafts again after the server created one (a duplicated collection). */
export async function refreshDrafts(): Promise<void> {
  if (account) await reloadAccountDrafts(account);
}

/** Test and demo reset: removes every local (demonstration) draft. Never touches an account. */
export function clearAllDrafts(): void {
  if (account) return;
  writeLocal([]);
}
