// Hosted PostgreSQL adapter (Prompt 18, D55) behind the same SqlClient surface PGlite implements.
// node-postgres (`pg`) with a small bounded pool, explicit timeouts and explicit TLS. Values are
// parsed like PGlite so repositories behave identically: int8 becomes a number when it is a safe
// integer and stays an exact string otherwise (money is always rebuilt with `big()`).
import pg from 'pg';
import { KeoError } from '@keo/shared';
import type { SqlClient } from './client';

const INT8_OID = 20;
const parseInt8 = (v: string): number | string => {
  const n = Number(v);
  return Number.isSafeInteger(n) ? n : v;
};

/**
 * `verify`: TLS with full certificate and host verification (external connections).
 * `off`: no TLS, accepted only for a private-network host (Render's internal single-label host
 * name) or the loopback interface. Certificate checks are never disabled.
 */
export type DatabaseTls = 'verify' | 'off';

export interface PostgresOptions {
  url: string;
  tls: DatabaseTls;
  /** Pool size (default 5: one Render instance with 0.5 CPU, Basic-256MB allows ~100 connections). */
  max?: number;
  /** Server-side statement timeout (default 15 s). */
  statementTimeoutMs?: number;
  /** Lock wait timeout inside the database (default 10 s). */
  lockTimeoutMs?: number;
  /** Connection attempt timeout (default 5 s). */
  connectTimeoutMs?: number;
  applicationName?: string;
}

const isLoopback = (h: string) => h === 'localhost' || h === '127.0.0.1' || h === '::1';
/** Render internal hosts look like `dpg-abc123-a`: one label, no dots, private network only. */
const isPrivateSingleLabel = (h: string) => /^[a-z0-9][a-z0-9-]{1,62}$/.test(h);

/** Validates a database URL and TLS choice. Errors name the problem, never the URL. */
export function checkDatabaseUrl(url: string, tls: DatabaseTls): URL {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new KeoError('CONFIG_INVALID', 'DATABASE_URL is not a URL');
  }
  if (u.protocol !== 'postgres:' && u.protocol !== 'postgresql:')
    throw new KeoError('CONFIG_INVALID', 'DATABASE_URL must be postgres://');
  if (!u.hostname || !u.pathname || u.pathname === '/')
    throw new KeoError('CONFIG_INVALID', 'DATABASE_URL needs a host and a database name');
  // TLS is decided by KEO_DATABASE_TLS only; URL parameters would silently override it in pg.
  for (const k of u.searchParams.keys())
    if (/^ssl/i.test(k))
      throw new KeoError('CONFIG_INVALID', 'remove ssl parameters from DATABASE_URL');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (tls === 'off' && !isLoopback(host) && !isPrivateSingleLabel(host))
    throw new KeoError('CONFIG_INVALID', 'TLS can be off only for a private-network host');
  return u;
}

function wrapClient(conn: pg.PoolClient): SqlClient {
  const c: SqlClient = {
    async query<T>(sql: string, params: unknown[] = []) {
      return (await conn.query(sql, params as unknown[])).rows as T[];
    },
    transaction: (fn) => fn(c), // already inside a transaction
    exec: async (sql) => {
      await conn.query(sql);
    },
    close: async () => {},
  };
  return c;
}

/** Opens a pooled hosted database. Fails closed on any invalid configuration or connection. */
export async function openPostgres(o: PostgresOptions): Promise<SqlClient> {
  checkDatabaseUrl(o.url, o.tls);
  const types = {
    getTypeParser: ((oid: number, format?: 'text' | 'binary') =>
      oid === INT8_OID && format !== 'binary'
        ? parseInt8
        : pg.types.getTypeParser(oid, format as 'text')) as typeof pg.types.getTypeParser,
  };
  const pool = new pg.Pool({
    connectionString: o.url,
    ssl: o.tls === 'verify' ? { rejectUnauthorized: true } : false,
    max: o.max ?? 5,
    connectionTimeoutMillis: o.connectTimeoutMs ?? 5_000,
    idleTimeoutMillis: 30_000,
    statement_timeout: o.statementTimeoutMs ?? 15_000,
    lock_timeout: o.lockTimeoutMs ?? 10_000,
    // A transaction left open by a crashed request is ended by the server, releasing its locks.
    idle_in_transaction_session_timeout: 30_000,
    application_name: o.applicationName ?? 'keo-web',
    types,
  });
  // An idle client losing its connection must not crash the process; the next query reconnects.
  pool.on('error', () => undefined);
  // Fail fast at startup rather than on the first request.
  try {
    await pool.query('select 1');
  } catch {
    await pool.end().catch(() => undefined);
    throw new KeoError('CONFIG_INVALID', 'database unreachable');
  }

  const client: SqlClient = {
    async query<T>(sql: string, params: unknown[] = []) {
      return (await pool.query(sql, params as unknown[])).rows as T[];
    },
    async transaction<T>(fn: (tx: SqlClient) => Promise<T>) {
      const conn = await pool.connect();
      let broken = false;
      try {
        await conn.query('begin');
        const out = await fn(wrapClient(conn));
        await conn.query('commit');
        return out;
      } catch (e) {
        try {
          await conn.query('rollback');
        } catch {
          broken = true; // the connection is unusable: discard it instead of returning it
        }
        throw e;
      } finally {
        conn.release(broken);
      }
    },
    async exec(sql) {
      await pool.query(sql);
    },
    async close() {
      await pool.end();
    },
  };
  return client;
}
