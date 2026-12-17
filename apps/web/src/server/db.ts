import 'server-only';
import { resolve } from 'node:path';
import { KeoError } from '@keo/shared';
import { loadMigrations, migrate, openPglite, prepareLocalDatabase, type SqlClient } from '@keo/db';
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
 * bundled for the browser. Local PGlite only for now; a hosted driver arrives with the hosting
 * milestone, so a hosted DATABASE_URL is refused rather than half-supported.
 */
export function getDb(): Promise<SqlClient> {
  const env = getEnv();
  if (env.DATABASE_URL)
    throw new KeoError('CONFIG_INVALID', 'hosted database driver not implemented yet');
  // Forward-only migrations are applied on first use (checksummed and idempotent), so a fresh
  // clone needs no extra step and an existing local database is upgraded, never reset.
  const root = resolve(/*turbopackIgnore: true*/ process.cwd(), '..', '..');
  const db = (holder[KEY] ??= openPglite(prepareLocalDatabase(env, root)).then(async (c) => {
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
