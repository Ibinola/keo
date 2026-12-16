import { existsSync, lstatSync, readFileSync, rmSync, writeFileSync, readdirSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { KeoError, type ServerEnv } from '@keo/shared';

// Local development database safety (Prompt 12A). Destructive commands are limited to a dedicated
// PGlite directory that Keo itself created, and every check fails closed.

/** The only accepted shape of KEO_PGLITE_DIR: a direct child of `<repo>/.local`, nothing nested. */
const DIR_RE = /^\.local\/[a-z0-9][a-z0-9-]{0,40}$/;
export const DEFAULT_DEV_DB = '.local/pglite';
/** Written next to (never inside) the database directory when Keo creates or adopts it. */
export const DEV_DB_MARKER_SUFFIX = '.keo-dev-db';
const MARKER_TEXT = 'keo-pglite-dev-database v1\n';

const refuse = (detail: string): never => {
  throw new KeoError('DB_RESET_REFUSED', detail);
};

const isRealDir = (p: string): boolean => {
  const st = lstatSync(p);
  return st.isDirectory() && !st.isSymbolicLink();
};

/**
 * Resolves the local database directory, or refuses. Requires: local environment, no hosted
 * DATABASE_URL, a repository root that really is Keo, a path of exactly the form `.local/<name>`
 * (no traversal, no absolute path, not `.local` itself, not the repository root), and no symlink
 * at `.local` or the database directory.
 */
export function resolveLocalDatabase(env: ServerEnv, repoRoot: string): string {
  if (env.KEO_APP_ENV !== 'local' || env.DATABASE_URL) refuse('hosted configuration present');
  const root = resolve(repoRoot);
  let pkgName: unknown;
  try {
    pkgName = (
      JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as { name?: unknown }
    ).name;
  } catch {
    return refuse('not a Keo repository root');
  }
  if (pkgName !== 'keo') refuse('not a Keo repository root');
  const raw = env.KEO_PGLITE_DIR ?? DEFAULT_DEV_DB;
  if (!DIR_RE.test(raw)) refuse('the database directory must be .local/<name>');
  const local = resolve(root, '.local');
  const dir = resolve(root, raw);
  if (dir === root || dir === local || !dir.startsWith(local + sep) || resolve(dir, '..') !== local)
    refuse('path outside the dedicated database location');
  if (existsSync(local) && !isRealDir(local)) refuse('.local is a link or not a directory');
  if (existsSync(dir) && !isRealDir(dir)) refuse('the database path is a link or not a directory');
  return dir;
}

export const markerPath = (dir: string): string => dir + DEV_DB_MARKER_SUFFIX;

const hasMarker = (dir: string): boolean => {
  try {
    const st = lstatSync(markerPath(dir));
    return (
      st.isFile() && !st.isSymbolicLink() && readFileSync(markerPath(dir), 'utf8') === MARKER_TEXT
    );
  } catch {
    return false;
  }
};

/** A directory is PGlite's own when it holds a PostgreSQL data directory root. */
const looksLikePglite = (dir: string): boolean => existsSync(resolve(dir, 'PG_VERSION'));

/** Claim a directory that does not exist yet or is empty. Anything else needs `adoptLocalDatabase`. */
export function markNewLocalDatabase(dir: string): void {
  if (existsSync(dir) && readdirSync(dir).length > 0) return; // existing contents are never claimed implicitly
  writeFileSync(markerPath(dir), MARKER_TEXT, { flag: 'w' });
}

/** Explicitly register an existing PGlite directory as a dedicated Keo development database. */
export function adoptLocalDatabase(dir: string): void {
  if (!existsSync(dir)) refuse('nothing to adopt');
  if (!looksLikePglite(dir)) refuse('not a PGlite data directory');
  writeFileSync(markerPath(dir), MARKER_TEXT, { flag: 'w' });
}

/**
 * Deletes the database directory. Only a directory that is empty/absent, or that is a PGlite data
 * directory carrying Keo's own marker, may be removed. Never recursive on anything else.
 */
export function resetLocalDatabase(dir: string): void {
  if (existsSync(dir)) {
    if (!isRealDir(dir)) refuse('the database path is a link or not a directory');
    const empty = readdirSync(dir).length === 0;
    if (!empty && !(looksLikePglite(dir) && hasMarker(dir)))
      refuse('this directory is not marked as a Keo development database (run db:adopt first)');
    rmSync(dir, { recursive: true });
  }
  rmSync(markerPath(dir), { force: true });
}
