import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { NextRequest } from 'next/server';
import { betaAccess } from '../src/server/beta';

test('beta access requires a current invitation and keeps passkey authentication separate', async () => {
  const origin = 'https://beta.givewithkeo.com',
    host = 'beta.givewithkeo.com';
  const code = randomBytes(16).toString('hex');
  const env = { ...process.env };
  const call = (path: string, cookie = '', from = origin, referer = origin + '/invite/sample') =>
    betaAccess(
      new NextRequest(origin + path, {
        headers: {
          host,
          origin: from,
          referer,
          cookie,
          accept: 'text/html',
          'content-type': 'application/x-www-form-urlencoded',
          'content-length': '37',
        },
        ...(path === '/beta-access' ? { method: 'POST', body: 'code=' + code } : {}),
      }),
      new URL(origin),
    );
  try {
    process.env.KEO_BETA = '1';
    process.env.KEO_WEBAUTHN_ORIGINS = origin;
    delete process.env.KEO_BETA_INVITES;
    assert.equal((await call('/')).status, 503);
    process.env.KEO_BETA_INVITES = createHash('sha256').update(code).digest('hex');
    assert.equal((await call('/api/health/ready')).status, 200);
    for (const path of [
      '/',
      '/profile',
      '/invite/sample',
      '/api/health/client',
      '/api/auth/session',
    ])
      assert.equal((await call(path)).status, 403);
    assert.equal((await call('/beta-access', '', 'https://example.com')).status, 403);
    const result = await call('/beta-access');
    assert.equal(result.status, 303);
    assert.equal(result.headers.get('location'), origin + '/invite/sample');
    assert.equal(
      (await call('/beta-access', '', origin, 'https://example.com')).headers.get('location'),
      origin + '/',
    );
    const set = result.headers.get('set-cookie')!;
    for (const flag of ['Secure', 'HttpOnly', 'SameSite=lax', 'Path=/'])
      assert.ok(set.toLowerCase().includes(flag.toLowerCase()));
    const cookie = set.split(';')[0]!;
    assert.equal((await call('/profile', cookie)).status, 200);
    process.env.KEO_BETA_INVITES = '0'.repeat(64);
    assert.equal((await call('/profile', cookie)).status, 403);
  } finally {
    process.env = env;
  }
});
