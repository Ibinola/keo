import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { demoEnv, freePort, nodeIsSupported, portArg } from '../demo-env.mjs';

const listen = (port, host) =>
  new Promise((r, j) => {
    const s = createServer().once('error', j);
    s.listen(port, host, () => r(s));
  });

test('nothing from the shell reaches the demo except system variables', () => {
  const planted = {
    PATH: '/bin',
    HOME: '/home/me',
    FEE_SPONSOR_SECRET: 'x',
    TEST_FUNDS_TREASURY_SECRET: 'x',
    KEO_ENVELOPE_KEY: 'x',
    DATABASE_URL: 'x',
    KEO_APP_ENV: 'hosted',
    KEO_BETA: 'on',
    KEO_BETA_INVITES: 'x',
    KEO_INDEXER: 'on',
    KEO_PGLITE_DIR: '.local/live16',
    KEO_SOMETHING_NEW: 'x',
    NODE_OPTIONS: '--require x',
    AWS_SECRET_ACCESS_KEY: 'x',
  };
  const { env, databaseDir } = demoEnv(planted, 4567);
  assert.equal(env.PATH, '/bin');
  assert.equal(env.HOME, '/home/me');
  assert.ok(!Object.values(env).some((v) => v === 'x' || v === 'on' || v === 'hosted'));
  for (const k of ['KEO_BETA', 'KEO_BETA_INVITES', 'KEO_SOMETHING_NEW', 'NODE_OPTIONS'])
    assert.ok(!(k in env), k);
  // Blank, not missing: a set variable also wins over a value in a .env file.
  for (const k of ['FEE_SPONSOR_SECRET', 'TEST_FUNDS_TREASURY_SECRET', 'KEO_ENVELOPE_KEY'])
    assert.equal(env[k], '');
  assert.equal(env.__NEXT_PROCESSED_ENV, 'true');
  assert.equal(env.KEO_APP_ENV, 'local');
  assert.equal(env.KEO_INDEXER, 'off');
  assert.equal(env.KEO_WEBAUTHN_ORIGINS, 'http://localhost:4567');
  assert.equal(databaseDir, '.local/demo-4567');
  assert.equal(env.KEO_PGLITE_DIR, databaseDir);
});

test('a busy port is skipped, and never taken when it was asked for', async () => {
  for (const host of ['127.0.0.1', '::1']) {
    const first = 47_000 + Math.floor(Math.random() * 1_000);
    const busy = await listen(first, host);
    try {
      assert.equal(await freePort(first), null);
      assert.ok((await freePort(null, first)) > first);
    } finally {
      busy.close();
    }
  }
});

test('port and Node version are checked', () => {
  assert.equal(portArg([], undefined), null);
  assert.equal(portArg([], '4567'), 4567);
  assert.equal(portArg(['--port', '4568'], '4567'), 4568);
  assert.equal(portArg(['--port=4569'], undefined), 4569);
  for (const bad of ['80', '70000', 'abc', '-1', undefined])
    assert.throws(() => portArg(['--port', bad], undefined));
  assert.ok(nodeIsSupported('22.13.0', '>=22.13.0'));
  assert.ok(nodeIsSupported('24.1.0', '>=22.13.0'));
  assert.ok(!nodeIsSupported('22.12.9', '>=22.13.0'));
  assert.ok(!nodeIsSupported('20.19.0', '>=22.13.0'));
});
