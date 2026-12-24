// The real scripts/demo.mjs and the test harness around it, with a stand-in for Next.js, so that
// every way of ending can be tried in seconds. `npm run test:demo` covers the real app.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { withDemo } from '../../apps/web/e2e/demo-process.mjs';
import { freePort } from '../demo-env.mjs';

const REPO = resolve(import.meta.dirname, '../..');
const NEXT = `
const fs = require('node:fs'), path = require('node:path');
const root = path.resolve(process.cwd(), '../..'), mode = fs.readFileSync(root + '/mode', 'utf8');
if (process.argv[2] === 'build') process.exit(mode === 'build-fails' ? 1 : 0);
const db = path.resolve(root, process.env.KEO_PGLITE_DIR);
fs.mkdirSync(db, { recursive: true });
fs.writeFileSync(db + '/PG_VERSION', '17');
fs.writeFileSync(db + '.keo-dev-db', 'marker');
fs.writeFileSync(root + '/server.pid', String(process.pid));
if (mode === 'crashes') process.exit(3);
require('node:http').createServer((q, r) => r.end('ok')).listen(process.argv[4], '127.0.0.1');
`;

/** A tiny repository in which the port's old database name is already taken by somebody's data. */
async function setup(t, mode) {
  const root = mkdtempSync(join(tmpdir(), 'keo-demo-cmd-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const port = await freePort(null, 28_000 + Math.floor(Math.random() * 1_000));
  const bin = join(root, 'node_modules/next/dist/bin');
  for (const d of [bin, join(root, 'apps/web'), join(root, 'scripts')])
    mkdirSync(d, { recursive: true });
  for (const f of readdirSync(join(REPO, 'scripts')).filter((f) => f.startsWith('demo')))
    cpSync(join(REPO, 'scripts', f), join(root, 'scripts', f));
  cpSync(join(REPO, 'package.json'), join(root, 'package.json'));
  writeFileSync(join(bin, 'package.json'), '{"type":"commonjs"}');
  writeFileSync(join(bin, 'next'), NEXT);
  writeFileSync(join(root, 'mode'), mode);
  const old = join(root, '.local', `demo-${port}`);
  mkdirSync(old, { recursive: true });
  writeFileSync(join(old, 'mine.txt'), 'mine');
  writeFileSync(`${old}.keo-dev-db`, 'mine');
  const alive = () => {
    const file = join(root, 'server.pid');
    if (!existsSync(file)) return false;
    try {
      process.kill(Number(readFileSync(file, 'utf8')), 0);
      return true;
    } catch {
      return false;
    }
  };
  return {
    root,
    alive,
    options: { args: ['scripts/demo.mjs', '--port', String(port), '--no-open'], cwd: root },
    clean() {
      assert.ok(!alive(), 'the server is still running');
      assert.deepEqual(readdirSync(join(root, '.local')).sort(), [
        `demo-${port}`,
        `demo-${port}.keo-dev-db`,
      ]);
      assert.equal(readFileSync(join(old, 'mine.txt'), 'utf8'), 'mine');
      assert.equal(readFileSync(`${old}.keo-dev-db`, 'utf8'), 'mine');
    },
  };
}

test(
  'Ctrl+C: exit 0, own database removed, older data with the port’s name kept',
  { timeout: 20_000 },
  async (t) => {
    const s = await setup(t, 'ok');
    await withDemo(s.options, async (demo) => {
      assert.ok(s.alive());
      assert.equal(readdirSync(join(s.root, '.local')).length, 4);
      assert.equal(await demo.stop(), 0);
    });
    s.clean();
  },
);

test(
  'a failed build and a crashed server also remove only their own database',
  { timeout: 20_000 },
  async (t) => {
    for (const mode of ['build-fails', 'crashes']) {
      const s = await setup(t, mode);
      await assert.rejects(
        withDemo(s.options, () => assert.fail('must not become ready')),
        /the command stopped \([13]\)/,
      );
      s.clean();
    }
  },
);

test(
  'a browser that does not start still stops the server, and the error is reported',
  { timeout: 20_000 },
  async (t) => {
    const s = await setup(t, 'ok');
    await assert.rejects(
      withDemo(s.options, () => {
        assert.ok(s.alive());
        throw new Error('browser did not start');
      }),
      /browser did not start/,
    );
    s.clean();
  },
);

test('a demo that is not ready in time is stopped', { timeout: 20_000 }, async (t) => {
  const s = await setup(t, 'ok');
  await assert.rejects(
    withDemo({ ...s.options, ready: 'never printed', readyMs: 2_500 }, () => assert.fail()),
    /not ready after 2500 ms/,
  );
  s.clean();
});

test(
  'interrupting the test, or an error outside its steps, stops the server',
  { timeout: 20_000 },
  async (t) => {
    for (const how of ['signal', 'uncaught']) {
      const s = await setup(t, 'ok');
      const helper = JSON.stringify(join(REPO, 'apps/web/e2e/demo-process.mjs'));
      const code = `import { withDemo } from ${helper};
      await withDemo(${JSON.stringify(s.options)}, () => {
        console.log('running');
        ${how === 'uncaught' ? "setTimeout(() => { throw new Error('stray'); });" : ''}
        return new Promise((r) => setTimeout(r, 60_000));
      });`;
      const test = spawn(process.execPath, ['--input-type=module', '-e', code], {
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      const done = new Promise((r) => test.once('exit', r));
      const started = new Promise((r) => test.stdout.once('data', () => r('running')));
      assert.equal(await Promise.race([started, done]), 'running');
      if (how === 'signal') test.kill('SIGTERM');
      assert.notEqual(await done, 0);
      // After an uncaught error the demo finishes stopping by itself.
      for (let i = 0; i < 50; i++) {
        if (!s.alive() && readdirSync(join(s.root, '.local')).length === 2) break;
        await new Promise((r) => setTimeout(r, 100));
      }
      s.clean();
    }
  },
);
