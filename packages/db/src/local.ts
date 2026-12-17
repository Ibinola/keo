import {
  closeSync,
  constants,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeSync,
} from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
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
  const st = lstatSync(/*turbopackIgnore: true*/ p);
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
  if (existsSync(/*turbopackIgnore: true*/ local) && !isRealDir(local))
    refuse('.local is a link or not a directory');
  if (existsSync(/*turbopackIgnore: true*/ dir) && !isRealDir(dir))
    refuse('the database path is a link or not a directory');
  return dir;
}

export const markerPath = (dir: string): string => dir + DEV_DB_MARKER_SUFFIX;

/** A marker is valid only if it is a regular file (never a link) with exactly Keo's text. */
function markerState(dir: string): 'absent' | 'valid' | 'invalid' {
  let st;
  try {
    st = lstatSync(markerPath(dir));
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'ENOENT' ? 'absent' : 'invalid';
  }
  if (!st.isFile() || st.isSymbolicLink() || st.size !== MARKER_TEXT.length) return 'invalid';
  try {
    const fd = openSync(markerPath(dir), constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      return readFileSync(fd, 'utf8') === MARKER_TEXT ? 'valid' : 'invalid';
    } finally {
      closeSync(fd);
    }
  } catch {
    return 'invalid';
  }
}

const hasMarker = (dir: string): boolean => markerState(dir) === 'valid';

/**
 * Creates the marker exclusively (O_EXCL fails on any existing path, including a symlink or a
 * dangling one, and O_NOFOLLOW is set as well), so nothing a link points at is ever written.
 * An existing valid marker is kept; anything else at that path is refused, never replaced.
 */
function writeMarker(dir: string): void {
  const parent = dirname(dir);
  if (!existsSync(parent) || !isRealDir(parent)) refuse('unsafe marker location');
  let fd: number;
  try {
    fd = openSync(
      markerPath(dir),
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
      0o600,
    );
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST' && hasMarker(dir)) return;
    return refuse('the marker path is occupied by something else');
  }
  try {
    writeSync(fd, MARKER_TEXT);
  } finally {
    closeSync(fd);
  }
}

/** A directory is PGlite's own when it holds a PostgreSQL data directory root. */
const looksLikePglite = (dir: string): boolean => existsSync(resolve(dir, 'PG_VERSION'));

/** Claim a directory that does not exist yet or is empty. Anything else needs `adoptLocalDatabase`. */
export function markNewLocalDatabase(dir: string): void {
  if (existsSync(dir) && (!isRealDir(dir) || readdirSync(dir).length > 0)) return; // existing contents are never claimed implicitly
  writeMarker(dir);
}

/** Explicitly register an existing PGlite directory as a dedicated Keo development database. */
export function adoptLocalDatabase(dir: string): void {
  if (!existsSync(dir)) refuse('nothing to adopt');
  if (!isRealDir(dir)) refuse('the database path is a link or not a directory');
  if (!looksLikePglite(dir)) refuse('not a PGlite data directory');
  writeMarker(dir);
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
  // Only Keo's own marker file is removed; a link or foreign file at that path is left alone.
  const m = markerState(dir);
  if (m === 'invalid') refuse('the marker path is occupied by something else');
  if (m === 'valid') rmSync(markerPath(dir));
}

/** Bootstrap the parent only after validating the local environment, root and path. */
export function prepareLocalDatabase(env: ServerEnv, root: string): string {
  const dir = resolveLocalDatabase(env, root);
  try {
    mkdirSync(dirname(dir), { mode: 0o700 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    if (!isRealDir(dirname(dir))) refuse('invalid database parent');
  }
  return resolveLocalDatabase(env, root);
}
