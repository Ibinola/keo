// The real account and interface suites (apps/web/e2e/{auth,ui}.e2e.mjs) with stand-ins for Next.js,
// the seed and the browser, so that every way of ending can be tried in seconds. Somebody else's
// server and databases sit beside them each time and must still be there afterwards.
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
import { freePort } from '../demo-env.mjs';

const REPO = resolve(import.meta.dirname, '../..');
const SUITES = { auth: 'KEO_E2E_PORT', ui: 'KEO_UI_PORT' };
const COLLECTIONS = Object.fromEntries(
  [
    'minimum',
    'fixed',
    'flexible',
    'locked',
    'toInvite',
    'accepting',
    'waiting',
    'uninvited',
    'cancelled',
    'closed',
    'progress',
    'crowd',
  ].map((k) => [k, {}]),
);
const SERVE = `require('node:http').createServer((q, r) => r.end('ok'))`;

// Like `next start`: a server, plus a child of its own that outlives it unless its group is stopped.
const NEXT = `#!/usr/bin/env node
const fs = require('node:fs'), path = require('node:path');
const root = path.resolve(process.cwd(), '../..');
const mode = fs.readFileSync(root + '/mode', 'utf8');
const db = path.resolve(root, process.env.KEO_PGLITE_DIR);
fs.writeFileSync(db + '/PG_VERSION', '17');
fs.writeFileSync(db + '.keo-dev-db', 'marker');
const child = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
fs.appendFileSync(root + '/pids', process.pid + '\\n' + child.pid + '\\n');
if (mode === 'server-crashes') process.exit(3);
if (mode === 'server-ignores-sigterm') process.on('SIGTERM', () => {});
${SERVE}.listen(process.argv[4]);
`;
const PLAYWRIGHT = `
import { readFileSync } from 'node:fs';
const mode = readFileSync(process.cwd() + '/mode', 'utf8');
export const chromium = {
  async launch() {
    // Only once the server runs, so that there is something to leave behind.
    const until = Date.now() + 20_000;
    while (!(await fetch(process.env.SERVER).then((r) => r.ok, () => false))) {
      if (Date.now() > until) throw new Error('stand-in: the server never answered');
      await new Promise((r) => setTimeout(r, 50));
    }
    console.log('launching');
    if (mode === 'browser-fails') throw new Error('browser did not start');
    if (mode === 'stray-error') setTimeout(() => { throw new Error('stray'); });
    if (mode === 'hangs' || mode === 'stray-error' || mode === 'server-ignores-sigterm') await new Promise((r) => setTimeout(r, 60_000));
    // The first use of the browser fails, outside any step of the suite.
    return { newContext: async () => { throw new Error('test threw'); }, close: async () => console.log('browser closed') };
  },
};
`;

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

// The cases run side by side, and a suite binds its port well after checking it. So each case has its
// own 50 ports to look through, below 32768, from where Linux picks ports for everybody else.
let nextPorts = 20_000 + Math.floor(Math.random() * 100) * 50;

async function setup(t, mode) {
  const root = mkdtempSync(join(tmpdir(), 'keo-suites-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const first = nextPorts;
  nextPorts += 50;
  const port = await freePort(null, first);
  const put = (path, text, options) => {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text, options);
  };
  cpSync(join(REPO, 'apps/web/e2e'), join(root, 'apps/web/e2e'), { recursive: true });
  for (const f of ['demo-db.mjs', 'demo-env.mjs'])
    cpSync(join(REPO, 'scripts', f), join(root, 'scripts', f));
  cpSync(join(REPO, 'package.json'), join(root, 'package.json'));
  put('mode', mode);
  put('node_modules/.bin/next', NEXT, { mode: 0o755 });
  put('node_modules/.bin/package.json', '{"type":"commonjs"}');
  const stub = (name, text) => {
    put(`node_modules/${name}/package.json`, '{"type":"module","exports":"./index.mjs"}');
    put(`node_modules/${name}/index.mjs`, text);
  };
  stub('playwright-core', PLAYWRIGHT);
  stub(
    '@stellar/stellar-sdk',
    `export const Keypair = { random: () => ({ secret: () => 'none' }) };`,
  );
  stub('tsx', 'import ' + JSON.stringify(import.meta.resolve('tsx')) + ';');
  put('apps/web/test/tsconfig.json', '{}');
  stub('pg', `export { default } from ${JSON.stringify(import.meta.resolve('pg'))};`);
  put(
    'apps/web/test/ui-seed.ts',
    mode === 'seed-fails'
      ? 'process.exit(1);'
      : `console.log(JSON.stringify({ people: {}, collections: ${JSON.stringify(COLLECTIONS)} }));`,
  );
  // Somebody else's data: the names these suites used to delete, and another run's.
  const others = ['e2e', 'live16', `ui-e2e-${port}-someone`, `e2e-${port}-someone`];
  for (const name of others) {
    put(`.local/${name}/mine.txt`, 'mine');
    put(`.local/${name}.keo-dev-db`, 'mine');
  }
  const before = readdirSync(join(root, '.local')).sort();
  // Somebody else's server.
  const other = spawn(
    process.execPath,
    ['-e', `const s = ${SERVE}.listen(0, '127.0.0.1', () => console.log(s.address().port))`],
    { stdio: ['ignore', 'pipe', 'ignore'] },
  );
  t.after(() => other.kill());
  const otherPort = Number(await new Promise((r) => other.stdout.once('data', r)));

  return {
    port,
    otherPort,
    dirs: () => readdirSync(join(root, '.local')).sort(),
    /** Runs one suite; resolves with its exit code and output. `onLaunch` may interrupt it. */
    run(name, { env = {}, onLaunch } = {}) {
      const suite = spawn(process.execPath, [`apps/web/e2e/${name}.e2e.mjs`], {
        cwd: root,
        env: {
          ...process.env,
          [SUITES[name]]: String(port),
          SERVER: `http://localhost:${port}/`,
          KEO_E2E_DATABASE_URL: '',
          ...env,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      t.after(() => suite.kill('SIGKILL'));
      let output = '';
      for (const s of [suite.stdout, suite.stderr])
        s.on('data', (d) => {
          output += d;
          if (onLaunch && output.includes('launching')) {
            onLaunch(suite);
            onLaunch = undefined;
          }
        });
      return new Promise((r) => suite.once('close', (code) => r({ code, output })));
    },
    async clean() {
      const pids = existsSync(join(root, 'pids'))
        ? readFileSync(join(root, 'pids'), 'utf8').trim().split('\n').map(Number)
        : [];
      for (let i = 0; i < 40 && pids.some(alive); i++) await new Promise((r) => setTimeout(r, 50));
      assert.deepEqual(pids.filter(alive), [], 'the suite left a process behind');
      assert.deepEqual(readdirSync(join(root, '.local')).sort(), before);
      for (const name of others)
        assert.equal(readFileSync(join(root, '.local', name, 'mine.txt'), 'utf8'), 'mine');
      assert.equal(await (await fetch(`http://127.0.0.1:${otherPort}`)).text(), 'ok');
      return pids.length;
    },
  };
}

const limit = { timeout: 45_000, concurrency: true };

test(
  'every failure of the account and interface suites cleans up its own things only',
  limit,
  async (t) => {
    const cases = [
      ['browser-fails', /browser did not start/],
      ['test-throws', /test threw/, /browser closed/],
      ['server-crashes', /the server stopped|test threw/],
      ['stray-error', /stray/],
    ];
    await Promise.all(
      Object.keys(SUITES).flatMap((name) =>
        cases.map(([mode, ...says]) =>
          t.test(`${name}: ${mode}`, async (t) => {
            // A crashed server never answers, so the browser stand-in must not wait for it.
            const s = await setup(t, mode);
            const env =
              mode === 'server-crashes' ? { SERVER: `http://127.0.0.1:${s.otherPort}` } : {};
            const { code, output } = await s.run(name, { env });
            assert.notEqual(code, 0);
            for (const line of says) assert.match(output, line);
            assert.equal(await s.clean(), 2);
          }),
        ),
      ),
    );
  },
);

test('an interrupted suite stops its server first, however it is interrupted', limit, async (t) => {
  await Promise.all(
    Object.keys(SUITES).flatMap((name) =>
      [
        ['SIGINT', 130],
        ['SIGTERM', 143],
        ['SIGHUP', 129],
      ].map(([signal, expected]) =>
        t.test(`${name}: ${signal}`, async (t) => {
          const s = await setup(t, 'hangs');
          const { code } = await s.run(name, { onLaunch: (suite) => suite.kill(signal) });
          assert.equal(code, expected);
          assert.equal(await s.clean(), 2);
        }),
      ),
    ),
  );
});

test('a server that ignores SIGTERM is killed, with its own children', limit, async (t) => {
  const s = await setup(t, 'server-ignores-sigterm');
  await s.run('ui', { onLaunch: (suite) => suite.kill('SIGINT') });
  assert.equal(await s.clean(), 2);
});

test('a failed seed leaves nothing, and no server is started', limit, async (t) => {
  const s = await setup(t, 'seed-fails');
  assert.notEqual((await s.run('ui')).code, 0);
  assert.equal(await s.clean(), 0);
});

test('a port in use is refused and its owner keeps running', limit, async (t) => {
  for (const name of Object.keys(SUITES)) {
    const s = await setup(t, 'ok');
    const { code, output } = await s.run(name, { env: { [SUITES[name]]: String(s.otherPort) } });
    assert.notEqual(code, 0);
    assert.match(output, new RegExp(`port ${s.otherPort} is (already )?in use`));
    assert.equal(await s.clean(), 0);
  }
});

test(
  'the account suite drops only the PostgreSQL database it created',
  { ...limit, skip: process.env.KEO_TEST_DATABASE_URL ? false : 'needs KEO_TEST_DATABASE_URL' },
  async (t) => {
    const url = process.env.KEO_TEST_DATABASE_URL;
    const { default: pg } = await import('pg');
    const client = new pg.Client({ connectionString: url });
    await client.connect();
    const mine = `keo_e2e_other_${process.pid}`;
    const names = async () =>
      (await client.query(`select datname from pg_database where datname like 'keo_e2e_%'`)).rows
        .map((r) => r.datname)
        .sort();
    await client.query(`create database ${mine}`);
    t.after(async () => {
      await client.query(`drop database if exists ${mine}`);
      await client.end();
    });
    const before = await names();
    for (const mode of ['browser-fails', 'hangs']) {
      const s = await setup(t, mode);
      let during = [];
      const { output } = await s.run('auth', {
        env: { KEO_E2E_DATABASE_URL: url },
        onLaunch: async (suite) => {
          if (mode !== 'hangs') return;
          during = await names();
          suite.kill('SIGTERM');
        },
      });
      assert.match(output, /throwaway database for this run/);
      if (mode === 'hangs') assert.equal(during.length, before.length + 1);
      assert.deepEqual(await names(), before);
      await s.clean();
    }
  },
);
