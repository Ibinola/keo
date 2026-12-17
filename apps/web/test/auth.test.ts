// Prompt 14: passkey ceremonies, challenges, sessions and configuration. Uses the real
// @simplewebauthn/server verifier against a SOFTWARE authenticator (softauthn.ts): automated
// evidence only, not real-device passkey evidence.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KeoError, parseWebAuthnConfig, safeReturnTo, normalizeDisplayName } from '@keo/shared';
import {
  getSession,
  getWalletStatus,
  migrate,
  openPglite,
  revokeAllSessions,
  revokeSession,
  rotateSession,
  type Db,
} from '@keo/db';
import {
  beginAuthentication,
  beginRegistration,
  finishAuthentication,
  finishRegistration,
  hashToken,
  newToken,
  type AuthContext,
} from '../src/server/auth/service';
import { assertSafeMutation, RateLimiter } from '../src/server/auth/guard';
import { SoftAuthenticator, type Overrides } from './softauthn';

const ORIGIN = 'http://localhost:3000';
const local = parseWebAuthnConfig({ KEO_APP_ENV: 'local' });

async function ctx(): Promise<AuthContext> {
  const db = await openPglite();
  await migrate(db);
  return { db, config: local };
}

const code = async (f: () => Promise<unknown>): Promise<string | null> => {
  try {
    await f();
    return null;
  } catch (e) {
    return e instanceof KeoError ? e.code : `other:${(e as Error).message}`;
  }
};

async function register(
  c: AuthContext,
  name: string,
  a = new SoftAuthenticator(),
  o: Overrides = {},
) {
  const { options, binding } = await beginRegistration(c, name);
  const res = a.create(options, ORIGIN, o);
  return { a, binding, res, signed: await finishRegistration(c, binding, res, null) };
}

async function signIn(
  c: AuthContext,
  a: SoftAuthenticator,
  o: Overrides = {},
  presented: string | null = null,
) {
  const { options, binding } = await beginAuthentication(c);
  return finishAuthentication(c, binding, a.get(options, ORIGIN, o), presented);
}

const count = async (db: Db, table: string) =>
  Number((await db.query<{ n: string }>(`select count(*)::text as n from ${table}`))[0]!.n);

// ------------------------------------------------------------------ registration and sign-in

test('register creates an account, a credential, a PENDING wallet (no address) and a session', async () => {
  const c = await ctx();
  const { signed } = await register(c, 'Dorcas');
  assert.equal(signed.created, true);
  const s = await getSession(c.db, hashToken(signed.sessionToken));
  assert.equal(s?.accountId, signed.accountId);
  assert.equal(s?.displayName, 'Dorcas');
  assert.deepEqual(await getWalletStatus(c.db, signed.accountId), {
    status: 'pending',
    address: null,
  });
  // Only the hash of the token is stored.
  const rows = await c.db.query<{ token_hash: string }>('select token_hash from auth_sessions');
  assert.equal(rows[0]!.token_hash, hashToken(signed.sessionToken));
  assert.notEqual(rows[0]!.token_hash, signed.sessionToken);
  // Registration options: discoverable, user verification required, ES256 only, opaque handle.
  const { options } = await beginRegistration(c, 'Dorcas');
  assert.equal(options.authenticatorSelection?.residentKey, 'required');
  assert.equal(options.authenticatorSelection?.userVerification, 'required');
  assert.deepEqual(
    options.pubKeyCredParams.map((p) => p.alg),
    [-7],
  );
  assert.equal(options.rp.id, 'localhost');
  assert.notEqual(options.user.id, signed.accountId);
});

test('returning sign-in recognises the same account and rotates the session token', async () => {
  const c = await ctx();
  const { a, signed } = await register(c, 'Dorcas');
  const back = await signIn(c, a, {}, signed.sessionToken);
  assert.equal(back.accountId, signed.accountId);
  assert.equal(back.created, false);
  assert.notEqual(back.sessionToken, signed.sessionToken);
  assert.equal(await getSession(c.db, hashToken(signed.sessionToken)), null, 'old token revoked');
  assert.ok(await getSession(c.db, hashToken(back.sessionToken)));
  assert.equal(await count(c.db, 'users'), 1, 'no duplicate account');
});

test('the same display name on two passkeys is two separate accounts, never merged', async () => {
  const c = await ctx();
  const one = await register(c, 'Dorcas');
  const two = await register(c, 'Dorcas');
  assert.notEqual(one.signed.accountId, two.signed.accountId);
  assert.equal((await signIn(c, one.a)).accountId, one.signed.accountId);
  assert.equal((await signIn(c, two.a)).accountId, two.signed.accountId);
});

test('a credential already bound to an account cannot be registered again', async () => {
  const c = await ctx();
  const { a } = await register(c, 'Dorcas');
  const { options, binding } = await beginRegistration(c, 'Yusuf');
  const again = a.clone().create(options, ORIGIN);
  assert.equal(await code(() => finishRegistration(c, binding, again, null)), 'CREDENTIAL_EXISTS');
  assert.equal(await count(c.db, 'users'), 1, 'the failed registration created nothing');
  assert.equal(await count(c.db, 'wallets'), 1);
});

// ------------------------------------------------------------------ challenges

test('challenges are single use: a replayed registration is refused', async () => {
  const c = await ctx();
  const { binding, res } = await register(c, 'Dorcas');
  assert.equal(await code(() => finishRegistration(c, binding, res, null)), 'AUTH_EXPIRED');
});

test('expired, unknown and wrong-ceremony challenges are refused', async () => {
  const c = await ctx();
  const a = new SoftAuthenticator();
  const r = await beginRegistration(c, 'Dorcas');
  await c.db.query(
    `update auth_challenges set created_at = now() - interval '6 minutes', expires_at = now() - interval '1 second'`,
  );
  assert.equal(
    await code(() => finishRegistration(c, r.binding, a.create(r.options, ORIGIN), null)),
    'AUTH_EXPIRED',
  );
  assert.equal(
    await code(() => finishRegistration(c, newToken(), a.create(r.options, ORIGIN), null)),
    'AUTH_EXPIRED',
  );
  assert.equal(await code(() => finishRegistration(c, 'not-a-token', {}, null)), 'AUTH_EXPIRED');
  // A sign-in binding cannot finish a registration, and vice versa.
  const s = await beginAuthentication(c);
  assert.equal(
    await code(() => finishRegistration(c, s.binding, a.create(r.options, ORIGIN), null)),
    'AUTH_EXPIRED',
  );
  const r2 = await beginRegistration(c, 'Dorcas');
  assert.equal(
    await code(() =>
      finishAuthentication(c, r2.binding, a.get({ challenge: r2.options.challenge }, ORIGIN), null),
    ),
    'AUTH_EXPIRED',
  );
});

test('a response signed over a different challenge fails and still burns the challenge', async () => {
  const c = await ctx();
  const a = new SoftAuthenticator();
  const r = await beginRegistration(c, 'Dorcas');
  const forged = a.create(r.options, ORIGIN, { challenge: newToken() });
  assert.equal(await code(() => finishRegistration(c, r.binding, forged, null)), 'AUTH_FAILED');
  assert.equal(
    await code(() => finishRegistration(c, r.binding, a.create(r.options, ORIGIN), null)),
    'AUTH_EXPIRED',
  );
});

test('wrong origin, wrong RP ID, wrong ceremony type and missing user verification all fail', async () => {
  const c = await ctx();
  for (const o of [
    { origin: 'https://evil.example' },
    { origin: 'http://localhost:4000' },
    { rpId: 'evil.example' },
    { type: 'webauthn.get' },
    { uv: false },
    { up: false },
  ] satisfies Overrides[]) {
    const r = await beginRegistration(c, 'Dorcas');
    assert.equal(
      await code(() =>
        finishRegistration(
          c,
          r.binding,
          new SoftAuthenticator().create(r.options, ORIGIN, o),
          null,
        ),
      ),
      'AUTH_FAILED',
      JSON.stringify(o),
    );
  }
  assert.equal(await count(c.db, 'users'), 0);
  const { a } = await register(c, 'Dorcas');
  for (const o of [
    { origin: 'https://evil.example' },
    { rpId: 'evil.example' },
    { type: 'webauthn.create' },
    { uv: false },
    { challenge: newToken() },
    { userHandle: newToken() },
  ] satisfies Overrides[]) {
    assert.equal(await code(() => signIn(c, a, o)), 'AUTH_FAILED', JSON.stringify(o));
  }
});

test('an unknown passkey and a localhost passkey on a hosted RP ID are refused', async () => {
  const c = await ctx();
  assert.equal(await code(() => signIn(c, new SoftAuthenticator())), 'AUTH_FAILED');
  const { a } = await register(c, 'Dorcas');
  const hosted: AuthContext = {
    db: c.db,
    config: parseWebAuthnConfig({
      KEO_APP_ENV: 'hosted',
      KEO_WEBAUTHN_RP_ID: 'keo.example',
      KEO_WEBAUTHN_ORIGINS: 'https://keo.example',
    }),
  };
  const { options, binding } = await beginAuthentication(hosted);
  const res = a.get(options, 'https://keo.example', { rpId: 'keo.example' });
  assert.equal(await code(() => finishAuthentication(hosted, binding, res, null)), 'AUTH_FAILED');
});

test('concurrent submissions of one sign-in challenge: exactly one succeeds', async () => {
  const c = await ctx();
  const { a } = await register(c, 'Dorcas');
  const { options, binding } = await beginAuthentication(c);
  const res = a.get(options, ORIGIN);
  const results = await Promise.allSettled([
    finishAuthentication(c, binding, res, null),
    finishAuthentication(c, binding, res, null),
    finishAuthentication(c, binding, res, null),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(await count(c.db, 'auth_sessions'), 2, 'registration + one sign-in');
});

test('signature counters: synced passkeys (always 0) pass; a counter that goes backwards fails', async () => {
  const c = await ctx();
  const synced = await register(c, 'Dorcas');
  await signIn(c, synced.a);
  await signIn(c, synced.a);
  const device = await register(c, 'Yusuf', new SoftAuthenticator({ counter: 5 }));
  await signIn(c, device.a); // 6
  assert.equal(
    await code(() => signIn(c, device.a, { counter: 6 })),
    'AUTH_FAILED',
    'replayed counter',
  );
  assert.equal(
    await code(() => signIn(c, device.a, { counter: 3 })),
    'AUTH_FAILED',
    'cloned authenticator',
  );
  assert.equal(
    await code(() => signIn(c, device.a, { counter: 0 })),
    'AUTH_FAILED',
    'reset to zero',
  );
});

test('malformed responses fail generically', async () => {
  const c = await ctx();
  for (const bad of [null, 'x', { id: 1 }, { id: 'a', type: 'password', response: {} }]) {
    const r = await beginRegistration(c, 'Dorcas');
    assert.equal(await code(() => finishRegistration(c, r.binding, bad, null)), 'AUTH_FAILED');
  }
  assert.equal(await code(() => beginRegistration(c, '')), 'INVALID_NAME');
  assert.equal(await code(() => beginRegistration(c, '<script>')), 'INVALID_NAME');
});

// ------------------------------------------------------------------ sessions

test('sessions expire, go idle, rotate and are revoked', async () => {
  const c = await ctx();
  const { a, signed } = await register(c, 'Dorcas');
  const h = hashToken(signed.sessionToken);
  // Rotation: same account and expiry, old token dead at once.
  const next = newToken();
  const rotated = await rotateSession(c.db, h, hashToken(next));
  assert.ok(rotated);
  assert.equal(await getSession(c.db, h), null);
  assert.equal(await rotateSession(c.db, h, hashToken(newToken())), null, 'cannot rotate twice');
  const s = await getSession(c.db, hashToken(next));
  assert.equal(s?.accountId, signed.accountId);
  // Idle timeout.
  await c.db.query(
    `update auth_sessions set last_seen_at = now() - interval '4 days' where token_hash = $1`,
    [hashToken(next)],
  );
  assert.equal(await getSession(c.db, hashToken(next)), null);
  // Absolute expiry.
  const t2 = (await signIn(c, a)).sessionToken;
  await c.db.query(
    `update auth_sessions set created_at = now() - interval '8 days', expires_at = now() - interval '1 minute' where token_hash = $1`,
    [hashToken(t2)],
  );
  assert.equal(await getSession(c.db, hashToken(t2)), null);
  // Sign out and sign out everywhere.
  const t3 = (await signIn(c, a)).sessionToken;
  const t4 = (await signIn(c, a)).sessionToken;
  await revokeSession(c.db, hashToken(t3));
  assert.equal(await getSession(c.db, hashToken(t3)), null);
  assert.ok(await getSession(c.db, hashToken(t4)));
  assert.equal(
    await revokeAllSessions(c.db, signed.accountId),
    3,
    'expired and idle rows are revoked too',
  );
  assert.equal(await getSession(c.db, hashToken(t4)), null);
});

test('switching accounts on one device: the new sign-in revokes the previous person’s session', async () => {
  const c = await ctx();
  const dorcas = await register(c, 'Dorcas');
  const yusuf = await register(c, 'Yusuf');
  // Yusuf signs in on the browser that still holds Dorcas's cookie.
  const y = await signIn(c, yusuf.a, {}, dorcas.signed.sessionToken);
  assert.equal(y.accountId, yusuf.signed.accountId);
  assert.equal(await getSession(c.db, hashToken(dorcas.signed.sessionToken)), null);
  assert.equal((await getSession(c.db, hashToken(y.sessionToken)))?.displayName, 'Yusuf');
});

// ------------------------------------------------------------------ configuration and request rules

test('WebAuthn configuration: explicit, validated, never derived from requests', () => {
  assert.deepEqual(local.origins, ['http://localhost:3000', 'http://localhost:3100']);
  assert.equal(local.rpId, 'localhost');
  assert.equal(local.secureCookies, false);
  const h = parseWebAuthnConfig({
    KEO_APP_ENV: 'hosted',
    KEO_WEBAUTHN_RP_ID: 'keo.example',
    KEO_WEBAUTHN_ORIGINS: 'https://keo.example, https://app.keo.example',
  });
  assert.equal(h.secureCookies, true);
  const refused = (env: Record<string, string>) =>
    assert.throws(
      () => parseWebAuthnConfig({ KEO_APP_ENV: 'hosted', ...env } as never),
      (e: unknown) => (e as KeoError).code === 'CONFIG_INVALID',
      JSON.stringify(env),
    );
  refused({});
  refused({ KEO_WEBAUTHN_RP_ID: 'keo.example' });
  refused({ KEO_WEBAUTHN_RP_ID: 'localhost', KEO_WEBAUTHN_ORIGINS: 'http://localhost:3000' });
  refused({ KEO_WEBAUTHN_RP_ID: 'keo.example', KEO_WEBAUTHN_ORIGINS: 'http://keo.example' });
  refused({ KEO_WEBAUTHN_RP_ID: 'keo.example', KEO_WEBAUTHN_ORIGINS: 'https://evil.example' });
  refused({ KEO_WEBAUTHN_RP_ID: 'keo.example', KEO_WEBAUTHN_ORIGINS: 'https://notkeo.example' });
  refused({ KEO_WEBAUTHN_RP_ID: 'keo.example', KEO_WEBAUTHN_ORIGINS: 'https://keo.example/path' });
  refused({ KEO_WEBAUTHN_RP_ID: 'Keo.Example', KEO_WEBAUTHN_ORIGINS: 'https://keo.example' });
  refused({ KEO_WEBAUTHN_RP_ID: '10.0.0.1', KEO_WEBAUTHN_ORIGINS: 'https://10.0.0.1' });
  assert.throws(() =>
    parseWebAuthnConfig({ KEO_APP_ENV: 'local', KEO_WEBAUTHN_RP_ID: 'keo.example' }),
  );
  assert.throws(() =>
    parseWebAuthnConfig({ KEO_APP_ENV: 'local', KEO_WEBAUTHN_ORIGINS: 'http://127.0.0.1:3000' }),
  );
});

test('return destinations: same-origin allowlisted paths only', () => {
  for (const ok of [
    '/home',
    '/collections',
    '/collections/abc123',
    '/c/abcdefghijkl',
    '/c/x/pay?amount=1',
    '/invite/demo-x-1',
    '/create?draft=ab12cd&step=2',
    '/profile',
  ])
    assert.equal(safeReturnTo(ok), ok, ok);
  for (const bad of [
    'https://evil.example',
    '//evil.example',
    '/\\evil.example',
    '\\\\evil.example',
    'javascript:alert(1)',
    '/sign-in',
    '/api/auth/logout',
    '/homeevil',
    '/c/',
    '',
    null,
    42,
    '/home\n',
    `/c/${'a'.repeat(600)}`,
    '/%2F%2Fevil.example',
  ])
    assert.equal(safeReturnTo(bad), '/home', String(bad));
  assert.equal(safeReturnTo('/c/../../api/auth/logout'), '/home');
});

test('state-changing requests need a configured origin, same-origin fetch, JSON and the Keo header', () => {
  const good = {
    origin: ORIGIN,
    secFetchSite: 'same-origin',
    contentType: 'application/json',
    keoHeader: '1',
  };
  assert.doesNotThrow(() => assertSafeMutation(good, local));
  assert.doesNotThrow(() => assertSafeMutation({ ...good, secFetchSite: null }, local));
  for (const bad of [
    { origin: null },
    { origin: 'https://evil.example' },
    { origin: 'http://localhost:4000' },
    { secFetchSite: 'cross-site' },
    { secFetchSite: 'same-site' },
    { contentType: 'application/x-www-form-urlencoded' },
    { contentType: 'text/plain' },
    { keoHeader: null },
  ])
    assert.throws(
      () => assertSafeMutation({ ...good, ...bad }, local),
      (e: unknown) => (e as KeoError).code === 'REQUEST_REFUSED',
      JSON.stringify(bad),
    );
});

test('rate limiter allows a burst then refuses until the window passes', () => {
  const r = new RateLimiter(3, 1000);
  r.take('k', 0);
  r.take('k', 1);
  r.take('k', 2);
  assert.throws(
    () => r.take('k', 3),
    (e: unknown) => (e as KeoError).code === 'RATE_LIMITED',
  );
  r.take('other', 3);
  r.take('k', 1000);
});

test('display names are labels: trimmed, bounded, no markup', () => {
  assert.equal(normalizeDisplayName('  Dorcas   Adeyemi '), 'Dorcas Adeyemi');
  assert.equal(normalizeDisplayName('x'.repeat(61)), null);
  assert.equal(normalizeDisplayName(''), null);
  assert.equal(normalizeDisplayName('a<b'), null);
});
