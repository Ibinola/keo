import 'server-only';
import { resolve } from 'node:path';
import { KeoError } from '@keo/shared';
import {
  loadMigrations,
  migrate,
  openHostedDatabase,
  openPglite,
  prepareLocalDatabase,
  type SqlClient,
} from '@keo/db';
import { getEnv } from './env';

// One database per server process. Next.js bundles route handlers and pages separately, so a
// module-level variable would exist once per bundle and open the same PGlite directory twice:
// pages would read a stale copy and two writers would corrupt the directory. The handle lives
// on globalThis under a registered symbol so every bundle shares it.
const KEY = Symbol.for('keo.web.db');
type Holder = { [KEY]?: Promise<SqlClient> | undefined };
const holder = globalThis as Holder;

/**
 * The only way the app reaches the database. Privileged and server-only: this module cannot be
 * bundled for the browser. Hosted (D55): PostgreSQL from DATABASE_URL, required and validated;
 * any problem fails closed and never falls back to PGlite. Local: a PGlite directory under
 * `.local/`, or PostgreSQL when DATABASE_URL is set explicitly.
 */
export function getDb(): Promise<SqlClient> {
  const env = getEnv();
  if (env.KEO_APP_ENV === 'hosted' && !env.DATABASE_URL)
    return Promise.reject(new KeoError('CONFIG_INVALID', 'DATABASE_URL is required when hosted'));
  // Forward-only migrations are applied on first use (checksummed, idempotent and serialised
  // across processes by an advisory lock), so a fresh clone needs no extra step and an existing
  // database is upgraded, never reset.
  const root = resolve(/*turbopackIgnore: true*/ process.cwd(), '..', '..');
  const open = () =>
    env.DATABASE_URL ? openHostedDatabase(env) : openPglite(prepareLocalDatabase(env, root));
  const db = (holder[KEY] ??= open().then(async (c) => {
    await migrate(
      c,
      loadMigrations(resolve(/*turbopackIgnore: true*/ root, 'packages', 'db', 'migrations')),
    );
    return c;
  }));
  db.catch(() => {
    if (holder[KEY] === db) holder[KEY] = undefined; // let a later request retry
  });
  return db;
}

/** Closes the shared database (graceful shutdown). */
export async function closeDb(): Promise<void> {
  const db = holder[KEY];
  holder[KEY] = undefined;
  if (db) await (await db.catch(() => null))?.close().catch(() => undefined);
}
