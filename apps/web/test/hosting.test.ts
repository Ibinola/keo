// Hosted runtime (Prompt 18): host policy, security headers, proxy-aware client keys, operational
// switches, and chain coordination across two independent "processes" (two connection pools to
// one PostgreSQL database, each with its own in-process queues). The cross-process cases run
// only with KEO_TEST_DATABASE_URL (CI's PostgreSQL service); the rest run everywhere.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nativeToScVal } from '@stellar/stellar-sdk';
import { getChainCollection, joinCollection, openPeerDatabase, testDatabaseKind } from '@keo/db';
import { parseServerEnv } from '@keo/shared';
import { hostDecision, hostingPolicy, securityHeaders } from '../src/server/hosting';
import { clientKeyFrom } from '../src/server/auth/guard';
import { assertActive, type ChainDeps } from '../src/server/chain/sponsor';
import { deployWallet, walletStatus } from '../src/server/chain/wallet';
import { checkCollection } from '../src/server/chain/contribute';
import { approveRelease, prepareRelease } from '../src/server/chain/release';
import { WEBAUTHN, activeCollection, code, sign, world } from './world';

const PG = testDatabaseKind() === 'postgres';
const HOSTED = {
  KEO_APP_ENV: 'hosted',
  NEXT_PUBLIC_APP_ORIGIN: 'https://givewithkeo.com',
  KEO_WEBAUTHN_RP_ID: 'givewithkeo.com',
  KEO_WEBAUTHN_ORIGINS: 'https://givewithkeo.com',
};
const err = (f: () => unknown) => {
  try {
    f();
    return null;
  } catch (e) {
    return (e as { detail?: string }).detail ?? 'error';
  }
};

test('hosted origin policy: canonical https origin, first passkey origin, RP ID host', () => {
  assert.equal(hostingPolicy({ KEO_APP_ENV: 'local' }).canonical, null);
  assert.equal(hostingPolicy(HOSTED).canonical?.origin, 'https://givewithkeo.com');
  assert.match(
    err(() => hostingPolicy({ ...HOSTED, NEXT_PUBLIC_APP_ORIGIN: '' }))!,
    /missing/,
  );
  assert.match(
    err(() => hostingPolicy({ ...HOSTED, NEXT_PUBLIC_APP_ORIGIN: 'http://givewithkeo.com' }))!,
    /https/,
  );
  assert.match(
    err(() => hostingPolicy({ ...HOSTED, NEXT_PUBLIC_APP_ORIGIN: 'https://givewithkeo.com/x' }))!,
    /https origin/,
  );
  assert.match(
    err(() => hostingPolicy({ ...HOSTED, KEO_WEBAUTHN_ORIGINS: 'https://keo.onrender.com' }))!,
    /first passkey origin/,
  );
  assert.match(
    err(() => hostingPolicy({ ...HOSTED, KEO_WEBAUTHN_RP_ID: 'onrender.com' }))!,
    /RP ID/,
  );
});

test('other hosts are sent to the canonical origin; writes there are refused; health passes', () => {
  const p = hostingPolicy(HOSTED);
  const d = (host: string | null, method = 'GET', pathname = '/c/abc', search = '?x=1') =>
    hostDecision(p, { host, method, pathname, search });
  assert.deepEqual(d('givewithkeo.com'), { kind: 'pass' });
  assert.deepEqual(d('GiveWithKeo.com'), { kind: 'pass' });
  assert.deepEqual(d('www.givewithkeo.com'), {
    kind: 'redirect',
    location: 'https://givewithkeo.com/c/abc?x=1',
  });
  assert.deepEqual(d('keo-web.onrender.com', 'GET', '/sign-in', ''), {
    kind: 'redirect',
    location: 'https://givewithkeo.com/sign-in',
  });
  assert.deepEqual(d('keo-web.onrender.com', 'POST', '/api/auth/register/options'), {
    kind: 'refuse',
  });
  assert.deepEqual(d(null, 'POST', '/api/wallet'), { kind: 'refuse' });
  assert.deepEqual(d('10.0.0.5:10000', 'GET', '/api/health/ready', ''), { kind: 'pass' });
  assert.deepEqual(d('evil.example', 'GET', '/api/healthz', ''), {
    kind: 'redirect',
    location: 'https://givewithkeo.com/api/healthz',
  });
  // Locally there are no host rules.
  assert.deepEqual(
    hostDecision(hostingPolicy({}), { host: 'x', method: 'POST', pathname: '/', search: '' }),
    { kind: 'pass' },
  );
});

test('security headers on every route; HSTS only when hosted', () => {
  const keys = (h: boolean) => securityHeaders(h).map((x) => x.key);
  assert.ok(keys(false).includes('X-Content-Type-Options'));
  assert.ok(keys(false).includes('Content-Security-Policy'));
  assert.ok(!keys(false).includes('Strict-Transport-Security'));
  assert.ok(keys(true).includes('Strict-Transport-Security'));
  const pp = securityHeaders(false).find((x) => x.key === 'Permissions-Policy')!.value;
  assert.match(pp, /publickey-credentials-get=\(self\)/);
});

test('client key: only a trusted proxy counts, read from the right; forged entries are ignored', () => {
  const trust = { KEO_TRUST_PROXY: '1' as const };
  assert.equal(clientKeyFrom('203.0.113.9', {}), 'local', 'untrusted: one shared bucket');
  assert.equal(clientKeyFrom('203.0.113.9', trust), '203.0.113.9');
  // The client sent "1.2.3.4"; the trusted proxy appended the real address on the right.
  assert.equal(clientKeyFrom('1.2.3.4, 198.51.100.7', trust), '198.51.100.7');
  assert.equal(
    clientKeyFrom('1.2.3.4, 198.51.100.7, 10.0.0.2', { ...trust, KEO_PROXY_HOPS: 2 }),
    '198.51.100.7',
  );
  assert.equal(clientKeyFrom('2001:db8::1', trust), '2001:db8::1');
  assert.equal(clientKeyFrom('not-an-ip', trust), 'unknown');
  assert.equal(clientKeyFrom(null, trust), 'local');
  assert.equal(clientKeyFrom('1.1.1.1', { ...trust, KEO_PROXY_HOPS: 3 }), 'unknown');
});

test('environment: database transport and switches are validated; values never echoed', () => {
  const env = parseServerEnv({ KEO_DATABASE_TLS: 'off', KEO_GRANTS: 'off', KEO_PROXY_HOPS: '2' });
  assert.equal(env.KEO_DATABASE_TLS, 'off');
  assert.equal(env.KEO_PROXY_HOPS, 2);
  assert.throws(
    () => parseServerEnv({ KEO_DATABASE_TLS: 'no-verify' }),
    (e: Error & { detail?: string }) =>
      /KEO_DATABASE_TLS/.test(e.detail ?? '') && !/no-verify/.test(e.detail ?? ''),
  );
  assert.throws(() => parseServerEnv({ KEO_SPONSORSHIP: 'maybe' }));
  assert.throws(() => parseServerEnv({ KEO_DATABASE_POOL_MAX: '500' }));
});

test('operational switches stop new sponsored steps and new grants independently', async () => {
  const w = await world();
  const paused: ChainDeps = { ...w.deps, config: { ...w.deps.config, sponsorship: false } };
  assert.equal(await code(async () => assertActive(paused, 'sponsorship')), 'PAUSED');
  assert.equal(await code(async () => assertActive(paused, 'grants')), null);
  const p = await w.person('Paused', false);
  const sent = w.chain.sent.length;
  // Even a caller that skips the route check is stopped at the submission choke point, unsigned.
  assert.equal(await code(() => deployWallet(paused, p.id)), 'PAUSED');
  assert.equal(w.chain.sent.length, sent, 'nothing reached the network');
  // Turning it back on lets a fresh attempt through.
  await deployWallet(w.deps, p.id);
  assert.equal((await walletStatus(w.deps, p.id)).status, 'deployed');
  await w.db.close();
});

/** A second server process: its own pool and queues, the same chain, keys and database. */
async function secondProcess(w: Awaited<ReturnType<typeof world>>): Promise<ChainDeps> {
  return { ...w.deps, db: await openPeerDatabase(w.db) };
}

test(
  'two processes deploying wallets with one sponsor never reuse a sequence number',
  { skip: !PG },
  async () => {
    const w = await world();
    const other = await secondProcess(w);
    const people = await Promise.all(
      Array.from({ length: 6 }, (_, i) => w.person(`Seq${i}`, false)),
    );
    const results = await Promise.allSettled(
      people.map((p, i) => deployWallet(i % 2 ? other : w.deps, p.id)),
    );
    assert.deepEqual(
      results.filter((r) => r.status === 'rejected').map((r) => String(r.reason)),
      [],
    );
    for (const p of people)
      assert.equal((await walletStatus(w.deps, p.id)).status, 'deployed', 'each deployed once');
    const bad = await w.db.query(
      `select 1 from transaction_requests where operation = 'wallet.deploy' and status <> 'confirmed'`,
    );
    assert.equal(bad.length, 0, 'no bad-sequence rejections');
    await other.db.close();
    await w.db.close();
  },
);

test(
  'two processes approving releases at once: exactly one sends, the other is withdrawn',
  { skip: !PG },
  async () => {
    const w = await world();
    const other = await secondProcess(w);
    const a = await activeCollection(w);
    const ada = await w.person('Ada');
    const pc = (
      await w.db.query<{ public_code: string }>(
        'select public_code from collections where id = $1',
        [a.id],
      )
    )[0]!.public_code;
    await joinCollection(w.db, { code: pc, accountId: ada.id });
    w.chain.externalPayment(a.pot, 30_000_000n, nativeToScVal(1n, { type: 'u64' }));
    await checkCollection(w.deps, ada.id, a.id);
    w.chain.now = (await getChainCollection(w.db, a.id)).deadlineUnix + 10;
    const prep = (deps: ChainDeps, id: string, k: string) =>
      prepareRelease(deps, {
        accountId: id,
        collectionId: a.id,
        idempotencyKey: k,
        rpId: 'localhost',
      });
    const pa = await prep(w.deps, a.organizer.id, 'xproc-release-key-0001');
    const pb = await prep(other, ada.id, 'xproc-release-key-0002');
    const sent = w.chain.sent.length;
    const [ra, rb] = await Promise.allSettled([
      approveRelease(w.deps, {
        accountId: a.organizer.id,
        requestId: pa.requestId,
        response: sign(a.organizer, pa.challenge),
        webauthn: WEBAUTHN,
      }),
      approveRelease(other, {
        accountId: ada.id,
        requestId: pb.requestId,
        response: sign(ada, pb.challenge),
        webauthn: WEBAUTHN,
      }),
    ]);
    assert.equal(w.chain.sent.length, sent + 1, 'only one release reached the network');
    const loser = ra.status === 'rejected' ? ra : rb;
    assert.equal(loser.status, 'rejected');
    assert.equal((loser as PromiseRejectedResult).reason.code, 'NOTHING_TO_RELEASE');
    assert.equal(w.chain.balances.get(a.recipient.wallet!), 30_000_000n);
    await other.db.close();
    await w.db.close();
  },
);

test('the private beta Blueprint enables Testnet grants and sponsorship, and holds no secret values', () => {
  const yaml = readFileSync(new URL('../../../render.staging.yaml', import.meta.url), 'utf8');
  const entry = (key: string) =>
    new RegExp(`- key: ${key}\\n\\s+(value|sync): (.+)`).exec(yaml)?.slice(1).join('=') ?? null;
  assert.equal(entry('KEO_SPONSORSHIP'), "value='on'");
  assert.equal(entry('KEO_GRANTS'), "value='on'");
  assert.equal(entry('STELLAR_NETWORK'), 'value=testnet');
  for (const key of ['FEE_SPONSOR_SECRET', 'KEO_ENVELOPE_KEY', 'KEO_BETA_INVITES'])
    assert.equal(entry(key), 'sync=false', key);
  assert.equal(entry('TEST_FUNDS_TREASURY_SECRET'), 'sync=false');
});
