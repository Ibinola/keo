import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { KeoError } from '@keo/shared';
import type { SqlClient } from './client';

/**
 * The migrations folder beside this package. Bundlers (the Next.js server build) do not provide
 * `import.meta.dirname`, so the web app passes the folder explicitly (server/db.ts).
 */
export const migrationsDir = (): string => {
  if (!import.meta.dirname) throw new KeoError('CONFIG_INVALID', 'pass the migrations directory');
  return join(import.meta.dirname, '..', 'migrations');
};

export interface Migration {
  name: string;
  sql: string;
  checksum: string;
}

export function loadMigrations(dir = migrationsDir()): Migration[] {
  return readdirSync(/*turbopackIgnore: true*/ dir)
    .filter((f) => /^\d{4}_[a-z0-9_]+\.sql$/.test(f))
    .sort()
    .map((name) => {
      const sql = readFileSync(/*turbopackIgnore: true*/ join(dir, name), 'utf8');
      return { name, sql, checksum: createHash('sha256').update(sql).digest('hex') };
    });
}

/** Advisory lock key that serialises migrations across processes (any constant; "keo-migr"). */
export const MIGRATION_LOCK = 0x6b656f2d6d696772n;

/**
 * Applies pending migrations in order, each in its own transaction. Refuses edited history.
 * Safe when several processes start at once (Render runs old and new instances side by side, and
 * the pre-deploy command migrates too): every step holds a transaction-scoped advisory lock and
 * re-reads what is applied inside it, so each migration runs exactly once. Forward-only; nothing
 * is ever dropped or reset here.
 */
export async function migrate(db: SqlClient, migrations = loadMigrations()): Promise<string[]> {
  const lock = (tx: SqlClient) =>
    tx.query('select pg_advisory_xact_lock($1::bigint)', [MIGRATION_LOCK.toString()]);
  await db.transaction(async (tx) => {
    await lock(tx);
    await tx.exec(`create table if not exists keo_migrations (
    name text primary key, checksum text not null, applied_at timestamptz not null default now())`);
  });
  const applied: string[] = [];
  for (const m of migrations) {
    const ran = await db.transaction(async (tx) => {
      await lock(tx);
      const prior = (
        await tx.query<{ checksum: string }>(
          'select checksum from keo_migrations where name = $1',
          [m.name],
        )
      )[0]?.checksum;
      if (prior !== undefined) {
        if (prior !== m.checksum)
          throw new KeoError('CONFLICT', `migration ${m.name} was edited after it was applied`);
        return false;
      }
      await tx.exec(m.sql);
      await tx.query('insert into keo_migrations(name, checksum) values ($1, $2)', [
        m.name,
        m.checksum,
      ]);
      return true;
    });
    if (ran) applied.push(m.name);
  }
  return applied;
}
