import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDemoDatabase } from '../demo-db.mjs';

function root(t) {
  const dir = mkdtempSync(join(tmpdir(), 'keo-demo-db-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const keep = (dir) => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'mine.txt'), 'mine');
};
const kept = (dir) => assert.equal(readFileSync(join(dir, 'mine.txt'), 'utf8'), 'mine');

test('each run has a new directory and removes only that one', (t) => {
  const r = root(t);
  keep(join(r, '.local/demo-4567')); // the name earlier versions deleted
  keep(join(r, '.local/live16'));
  writeFileSync(join(r, '.local/demo-4567.keo-dev-db'), 'marker');
  const a = createDemoDatabase(r, 4567);
  const b = createDemoDatabase(r, 4567);
  assert.notEqual(a.dir, b.dir);
  // The only shape the app accepts (packages/db/src/local.ts).
  for (const { dir } of [a, b]) assert.match(dir, /^\.local\/[a-z0-9][a-z0-9-]{0,40}$/);
  writeFileSync(join(r, a.dir, 'PG_VERSION'), '17');
  writeFileSync(join(r, `${a.dir}.keo-dev-db`), 'marker');
  a.remove();
  assert.ok(!existsSync(join(r, a.dir)) && !existsSync(join(r, `${a.dir}.keo-dev-db`)));
  assert.ok(existsSync(join(r, b.dir)), 'another run is untouched');
  b.remove();
  b.remove();
  assert.deepEqual(readdirSync(join(r, '.local')).sort(), [
    'demo-4567',
    'demo-4567.keo-dev-db',
    'live16',
  ]);
  kept(join(r, '.local/demo-4567'));
  kept(join(r, '.local/live16'));
});

test('a name that is taken, by data, a marker or a link, is never used or removed', (t) => {
  const r = root(t);
  keep(join(r, '.local/demo-1-data'));
  keep(join(r, 'elsewhere'));
  writeFileSync(join(r, '.local/demo-1-marker.keo-dev-db'), 'marker');
  symlinkSync(join(r, 'elsewhere'), join(r, '.local/demo-1-link'));
  const names = ['data', 'marker', 'link', 'free'];
  const d = createDemoDatabase(r, 1, () => names.shift());
  assert.equal(d.dir, '.local/demo-1-free');
  d.remove();
  kept(join(r, '.local/demo-1-data'));
  kept(join(r, '.local/demo-1-link'));
  assert.ok(existsSync(join(r, '.local/demo-1-marker.keo-dev-db')));
  assert.throws(() => createDemoDatabase(r, 1, () => 'data'), /new database folder/);
  kept(join(r, '.local/demo-1-data'));
});

test('a directory put in its place while the demo ran is kept', (t) => {
  const r = root(t);
  const d = createDemoDatabase(r, 1);
  renameSync(join(r, d.dir), join(r, '.local/moved'));
  keep(join(r, d.dir));
  d.remove();
  kept(join(r, d.dir));

  const l = createDemoDatabase(r, 1);
  keep(join(r, 'elsewhere'));
  renameSync(join(r, l.dir), join(r, '.local/moved-too'));
  symlinkSync(join(r, 'elsewhere'), join(r, l.dir));
  l.remove();
  kept(join(r, 'elsewhere'));
});

test('.local must be a real folder', (t) => {
  const r = root(t);
  keep(join(r, 'elsewhere'));
  symlinkSync(join(r, 'elsewhere'), join(r, '.local'));
  assert.throws(() => createDemoDatabase(r, 1), /link/);
  assert.deepEqual(readdirSync(join(r, 'elsewhere')), ['mine.txt']);
});
