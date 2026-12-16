import 'server-only';
import { resolve } from 'node:path';
import { KeoError } from '@keo/shared';
import { openPglite, resolveLocalDatabase, type SqlClient } from '@keo/db';
import { getEnv } from './env';

let db: Promise<SqlClient> | undefined;

/**
 * The only way the app reaches the database. Privileged and server-only: this module cannot be
 * bundled for the browser. Local PGlite only for now; a hosted driver arrives with the hosting
 * milestone, so a hosted DATABASE_URL is refused rather than half-supported.
 */
export function getDb(): Promise<SqlClient> {
  const env = getEnv();
  if (env.DATABASE_URL)
    throw new KeoError('CONFIG_INVALID', 'hosted database driver not implemented yet');
  db ??= openPglite(resolveLocalDatabase(env, resolve(process.cwd(), '..', '..')));
  return db;
}
