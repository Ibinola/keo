// Durable cross-process leases and rate windows (Prompt 18, D56). See migration 0009.
import { randomBytes } from 'node:crypto';
import { hostname } from 'node:os';
import { KeoError, RateLimitError } from '@keo/shared';
import type { Db } from './util';

/** Identifies this process in lease rows (diagnostics only; ownership is the holder + token). */
export const PROCESS_ID = `${hostname().slice(0, 40)}:${process.pid}:${randomBytes(4).toString('hex')}`;

export interface LeaseOptions {
  /** Lease lifetime without renewal (default 60 s). A crashed holder blocks others at most this long. */
  ttlMs?: number;
  /** How long to wait for a busy lease before giving up (default 90 s). 0 = try once. */
  waitMs?: number;
  /** Renewal interval (default ttl / 4). */
  renewMs?: number;
}

export interface Lease {
  name: string;
  token: string;
  /** Renews and confirms ownership. False means another process may now hold it: stop. */
  stillHeld(): Promise<boolean>;
}

let counter = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const secs = (ms: number) => Math.max(0.05, ms / 1000);

/** One atomic attempt. Returns the fencing token, or null while someone else holds it. */
export async function tryAcquireLease(
  db: Db,
  name: string,
  holder: string,
  ttlMs: number,
): Promise<string | null> {
  const rows = await db.query<{ token: unknown }>(
    `insert into coordination_leases(name, holder, token, expires_at)
       values ($1, $2, nextval('coordination_fence'), now() + make_interval(secs => $3))
     on conflict (name) do update
       set holder = excluded.holder, token = excluded.token,
           acquired_at = now(), expires_at = excluded.expires_at
       where coordination_leases.expires_at <= now()
     returning token`,
    [name, holder, secs(ttlMs)],
  );
  return rows[0] ? String(rows[0].token) : null;
}

export async function renewLease(
  db: Db,
  name: string,
  holder: string,
  token: string,
  ttlMs: number,
): Promise<boolean> {
  const rows = await db.query(
    `update coordination_leases set expires_at = now() + make_interval(secs => $4)
      where name = $1 and holder = $2 and token = $3::bigint and expires_at > now()
      returning 1`,
    [name, holder, token, secs(ttlMs)],
  );
  return rows.length === 1;
}

export async function releaseLease(db: Db, name: string, holder: string, token: string) {
  await db.query(
    'delete from coordination_leases where name = $1 and holder = $2 and token = $3::bigint',
    [name, holder, token],
  );
}

/** Runs `fn` only if the lease is free right now; otherwise does nothing. For short database work. */
export async function withFreeLease(
  db: Db,
  name: string,
  fn: () => Promise<void>,
  ttlMs = 60_000,
): Promise<boolean> {
  const holder = `${PROCESS_ID}:${(counter = (counter + 1) % 1e9)}`;
  const token = await tryAcquireLease(db, name, holder, ttlMs);
  if (token === null) return false;
  try {
    await fn();
    return true;
  } finally {
    await releaseLease(db, name, holder, token).catch(() => undefined);
  }
}

// In-process queues sit in front of the database lease so waiters in the same process neither
// poll the database nor overtake one another. One queue map per database handle (a process has
// exactly one; tests open two pools to act as two independent processes). Registered on
// globalThis: Next.js bundles route handlers separately and they must share the queues.
const QUEUES = Symbol.for('keo.db.lease.queues');
type QHolder = { [QUEUES]?: WeakMap<Db, Map<string, Promise<unknown>>> };
const allQueues = ((globalThis as QHolder)[QUEUES] ??= new WeakMap());
const queuesOf = (db: Db) => {
  let q = allQueues.get(db);
  if (!q) allQueues.set(db, (q = new Map()));
  return q;
};
const ACTIVE = Symbol.for('keo.db.lease.active');
type AHolder = { [ACTIVE]?: Set<Promise<unknown>> };
/** Leased sections running in this process (graceful shutdown waits for them). */
export const activeLeases = ((globalThis as AHolder)[ACTIVE] ??= new Set());

function inProcess<T>(db: Db, name: string, fn: () => Promise<T>): Promise<T> {
  const queues = queuesOf(db);
  const prev = queues.get(name) ?? Promise.resolve();
  const run = prev.then(fn, fn);
  const tail = run.catch(() => undefined);
  queues.set(name, tail);
  void tail.then(() => {
    if (queues.get(name) === tail) queues.delete(name);
  });
  return run;
}

/**
 * Runs `fn` while holding the named lease, across every process sharing the database. Waits (with
 * jittered polling) up to `waitMs`, then fails with TRANSACTION_UNCERTAIN ("still confirming an
 * earlier attempt") and nothing done. The lease is renewed in the background and released at the
 * end; if the process dies it simply expires. `fn` gets a Lease to re-confirm ownership right
 * before an irreversible step.
 */
export function withLease<T>(
  db: Db,
  name: string,
  fn: (lease: Lease) => Promise<T>,
  o: LeaseOptions = {},
): Promise<T> {
  const ttlMs = o.ttlMs ?? 60_000;
  const waitMs = o.waitMs ?? 90_000;
  const renewMs = o.renewMs ?? Math.max(50, Math.floor(ttlMs / 4));
  return inProcess(db, name, async () => {
    const holder = `${PROCESS_ID}:${(counter = (counter + 1) % 1e9)}`;
    const until = Date.now() + waitMs;
    let token: string | null;
    let pause = 100;
    for (;;) {
      token = await tryAcquireLease(db, name, holder, ttlMs);
      if (token !== null) break;
      if (Date.now() >= until) throw new KeoError('TRANSACTION_UNCERTAIN', `busy: ${name}`);
      await sleep(Math.min(pause + Math.floor(Math.random() * pause), until - Date.now() + 1));
      pause = Math.min(1_000, pause * 2);
    }
    const t = token;
    let lost = false;
    const timer = setInterval(() => {
      renewLease(db, name, holder, t, ttlMs).then(
        (ok) => {
          if (!ok) lost = true;
        },
        () => undefined, // a failed renewal is retried; expiry decides
      );
    }, renewMs);
    timer.unref?.();
    const lease: Lease = {
      name,
      token: t,
      async stillHeld() {
        if (lost) return false;
        const ok = await renewLease(db, name, holder, t, ttlMs).catch(() => false);
        if (!ok) lost = true;
        return ok;
      },
    };
    const running = fn(lease);
    activeLeases.add(running);
    try {
      return await running;
    } finally {
      activeLeases.delete(running);
      clearInterval(timer);
      await releaseLease(db, name, holder, t).catch(() => undefined);
    }
  });
}

/**
 * Durable fixed-window counter: refuses with RATE_LIMITED, saying when the window ends, once `limit`
 * hits are reached in the current window. Atomic across processes. Old windows are pruned now and then.
 */
export async function takeRate(db: Db, key: string, limit: number, windowMs: number) {
  const rows = await db.query<{ hits: unknown; ends: string | Date }>(
    `insert into rate_windows(key, window_start, hits)
       values ($1, to_timestamp(floor(extract(epoch from now()) * 1000 / $2) * $2 / 1000.0), 1)
     on conflict (key, window_start) do update set hits = rate_windows.hits + 1
     returning hits, window_start + $2 * interval '1 millisecond' as ends`,
    [key, windowMs],
  );
  if (Math.random() < 0.01)
    await db
      .query(`delete from rate_windows where window_start < now() - interval '2 days'`)
      .catch(() => undefined);
  if (Number(rows[0]?.hits ?? 0) > limit)
    throw new RateLimitError('short', new Date(rows[0]!.ends), limit);
}
