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

/** Applies pending migrations in order, each in its own transaction. Refuses edited history. */
export async function migrate(db: SqlClient, migrations = loadMigrations()): Promise<string[]> {
  await db.exec(`create table if not exists keo_migrations (
    name text primary key, checksum text not null, applied_at timestamptz not null default now())`);
  const done = new Map(
    (
      await db.query<{ name: string; checksum: string }>(
        'select name, checksum from keo_migrations',
      )
    ).map((r) => [r.name, r.checksum]),
  );
  const applied: string[] = [];
  for (const m of migrations) {
    const prior = done.get(m.name);
    if (prior !== undefined) {
      if (prior !== m.checksum)
        throw new KeoError('CONFLICT', `migration ${m.name} was edited after it was applied`);
      continue;
    }
    await db.transaction(async (tx) => {
      await tx.exec(m.sql);
      await tx.query('insert into keo_migrations(name, checksum) values ($1, $2)', [
        m.name,
        m.checksum,
      ]);
    });
    applied.push(m.name);
  }
  return applied;
}
