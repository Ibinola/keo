// The demo's own database directory, also used by the browser tests. Each run creates one with a name
// nobody has used, and only that directory is ever deleted: never one that was already there,
// whatever it is called.
import { randomBytes } from 'node:crypto';
import { lstatSync, mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

/** Keo writes this next to the directory when the server first opens it (packages/db/src/local.ts). */
const MARKER = '.keo-dev-db';

const look = (path) => lstatSync(path, { throwIfNoEntry: false, bigint: true });

/**
 * Creates `<root>/.local/<prefix>-<port>-<random>` and returns its name and how to remove it.
 * `mkdir` fails on anything that already exists, a link included, so a returned directory is new.
 */
export function createDemoDatabase(
  root,
  port,
  random = () => randomBytes(6).toString('hex'),
  prefix = 'demo',
) {
  const local = resolve(root, '.local');
  mkdirSync(local, { recursive: true, mode: 0o700 });
  if (!look(local).isDirectory()) throw new Error('.local is a link. Keo needs a real folder.');
  for (let i = 0; i < 5; i++) {
    const name = `${prefix}-${port}-${random()}`;
    const path = resolve(local, name);
    if (look(path + MARKER)) continue; // left by another run: not ours
    try {
      mkdirSync(path, { mode: 0o700 });
    } catch (e) {
      if (e.code === 'EEXIST') continue;
      throw e;
    }
    const made = look(path);
    let removed = false;
    return {
      dir: `.local/${name}`,
      /** Safe to call twice. A directory that has since been replaced by another one is kept. */
      remove() {
        if (removed) return;
        removed = true;
        const now = look(path);
        if (now && (!now.isDirectory() || now.ino !== made.ino || now.dev !== made.dev)) return;
        rmSync(path, { recursive: true, force: true, maxRetries: 3 });
        if (look(path + MARKER)?.isFile()) rmSync(path + MARKER);
      },
    };
  }
  throw new Error('Could not create a new database folder in .local.');
}
