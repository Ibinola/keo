import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { NextRequest } from 'next/server';
import { betaAccess } from '../src/server/beta';

test('chat apps get one generic preview for shared links, and nothing else opens (F06)', async () => {
  const origin = 'https://beta.givewithkeo.com';
  const env = { ...process.env };
  const get = (path: string, accept = '*/*', method = 'GET') =>
    betaAccess(
      new NextRequest(origin + path, { method, headers: { host: 'beta.givewithkeo.com', accept } }),
      new URL(origin),
    );
  try {
    process.env.KEO_BETA = '1';
    process.env.KEO_WEBAUTHN_ORIGINS = origin;
    process.env.KEO_BETA_INVITES = '0'.repeat(64);
    const code = 'k3x9secretcode77';
    const bodies = new Set<string>();
    for (const path of ['/', `/c/${code}`, '/c/doesnotexist1', '/invite', `/invite?x=${code}`]) {
      const r = await get(path);
      assert.equal(r.status, 200, path);
      assert.equal(r.headers.get('x-robots-tag'), 'noindex, nofollow');
      assert.equal(r.headers.get('set-cookie'), null);
      bodies.add(await r.text());
    }
    assert.equal(bodies.size, 1, 'the same answer whatever the link, valid or not');
    const [body] = bodies;
    assert.ok(!body!.includes(code) && !body!.includes('og:url'));
    assert.match(body!, /property="og:title" content="Keo: giving together"/);
    assert.match(
      body!,
      /og:image" content="https:\/\/beta\.givewithkeo\.com\/brand\/keo-share\.png"/,
    );
    assert.match(body!, /The beta is by invitation/);
    assert.match(body!, /Test USDC with no cash value/);
    assert.match(body!, /https:\/\/practice\.givewithkeo\.com\//);
    assert.match(body!, /name="code" type="password"/, 'it is still the invitation prompt');
    // The picture is public. Its neighbours, deeper paths, the API and writes stay closed.
    assert.equal((await get('/brand/keo-share.png')).headers.get('x-middleware-next'), '1');
    for (const path of [
      '/brand/keo-logo.svg',
      '/brand/keo-share.png/x',
      `/c/${code}/pay`,
      '/invite/abc',
      '/collections',
      '/api/collections',
    ])
      assert.equal((await get(path)).status, 403, path);
    assert.equal((await get(`/c/${code}`, '*/*', 'POST')).status, 403);
    assert.equal((await get('/brand/keo-share.png', '*/*', 'POST')).status, 403);
  } finally {
    process.env = env;
  }
});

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
    for (const path of ['/profile', '/invite/sample', '/api/health/client', '/api/auth/session'])
      assert.equal((await call(path)).status, 403);
    const home = await call('/');
    assert.equal(home.status, 200);
    assert.equal(home.headers.get('set-cookie'), null);
    assert.match(await home.text(), /Your invitation code/);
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
