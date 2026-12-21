// Chooses the database for a process (Prompt 18, D55). Hosted mode needs a valid DATABASE_URL and
// fails closed: it never falls back to a local PGlite directory. Tests pick real PostgreSQL when
// KEO_TEST_DATABASE_URL is set (a throwaway database per test, dropped on close), otherwise
// in-memory PGlite.
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { KeoError, type ServerEnv } from '@keo/shared';
import type { SqlClient } from './client';
import { openPglite } from './client';
import { openPostgres, type DatabaseTls } from './pg';

export const databaseTls = (env: ServerEnv): DatabaseTls => env.KEO_DATABASE_TLS ?? 'verify';

/** The hosted database, or CONFIG_INVALID. Callers apply migrations. */
export async function openHostedDatabase(env: ServerEnv): Promise<SqlClient> {
  if (!env.DATABASE_URL) throw new KeoError('CONFIG_INVALID', 'DATABASE_URL is required');
  return openPostgres({
    url: env.DATABASE_URL,
    tls: databaseTls(env),
    max: env.KEO_DATABASE_POOL_MAX ?? 5,
  });
}

/** Which engine tests use, for reports. */
export const testDatabaseKind = () => (process.env.KEO_TEST_DATABASE_URL ? 'postgres' : 'pglite');

const testDbs = new WeakMap<SqlClient, string>();
const testTls = (): DatabaseTls =>
  process.env.KEO_TEST_DATABASE_TLS === 'verify' ? 'verify' : 'off';

async function admin<T>(url: string, fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({
    connectionString: url,
    ssl: testTls() === 'verify' ? { rejectUnauthorized: true } : false,
  });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}

const withDb = (url: string, name: string) => {
  const u = new URL(url);
  u.pathname = `/${name}`;
  return u.toString();
};

/** An isolated, empty database for one test (unmigrated). Closing a PostgreSQL one drops it. */
export async function openTestDatabase(): Promise<SqlClient> {
  const url = process.env.KEO_TEST_DATABASE_URL;
  if (!url) return openPglite();
  const name = `keo_t_${randomBytes(8).toString('hex')}`;
  await admin(url, (c) => c.query(`create database ${name}`));
  const db = await openPostgres({ url: withDb(url, name), tls: testTls(), max: 4 });
  testDbs.set(db, name);
  const close = db.close.bind(db);
  db.close = async () => {
    await close();
    await admin(url, (c) => c.query(`drop database if exists ${name} with (force)`)).catch(
      () => undefined,
    );
  };
  return db;
}

/** A second, independent connection pool to the same test database (another "process"). */
export async function openPeerDatabase(of: SqlClient): Promise<SqlClient> {
  const url = process.env.KEO_TEST_DATABASE_URL;
  const name = testDbs.get(of);
  if (!url || !name) throw new KeoError('CONFIG_INVALID', 'peer databases need PostgreSQL');
  return openPostgres({ url: withDb(url, name), tls: testTls(), max: 4 });
}
