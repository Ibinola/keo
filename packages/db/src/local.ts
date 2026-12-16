import { resolve, sep } from 'node:path';
import { KeoError, type ServerEnv } from '@keo/shared';

/**
 * Migration, reset and seed commands run only against an explicit LOCAL development database: a
 * PGlite directory under `<repo>/.local/`, with no hosted DATABASE_URL and KEO_APP_ENV=local.
 * Hosted databases are migrated by their own, separately approved procedure.
 */
export function resolveLocalDatabase(env: ServerEnv, repoRoot: string): string {
  if (env.KEO_APP_ENV !== 'local' || env.DATABASE_URL)
    throw new KeoError('DB_RESET_REFUSED', 'hosted configuration present');
  const root = resolve(repoRoot, '.local');
  const dir = resolve(repoRoot, env.KEO_PGLITE_DIR ?? '.local/pglite');
  if (dir !== root && !dir.startsWith(root + sep))
    throw new KeoError('DB_RESET_REFUSED', 'path outside .local');
  return dir;
}
