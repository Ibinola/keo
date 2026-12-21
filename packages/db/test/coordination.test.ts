// Durable coordination (D56) and the PostgreSQL adapter (D55). Runs on PGlite by default; with
// KEO_TEST_DATABASE_URL the cross-process cases use two independent connection pools to one
// database (two "processes") and a real child process that is killed while holding a lease.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import {
  checkDatabaseUrl,
  loadMigrations,
  migrate,
  openPeerDatabase,
  openTestDatabase,
  releaseLease,
  renewLease,
  takeRate,
  testDatabaseKind,
  tryAcquireLease,
  withLease,
  type Db,
} from '../src/index';
import { code } from './helpers';

const PG = testDatabaseKind() === 'postgres';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fresh(): Promise<Db> {
  const db = await openTestDatabase();
  await migrate(db);
  return db;
}

test('a lease has one holder; it expires by the database clock; the fencing token grows', async () => {
  const db = await fresh();
  const a = await tryAcquireLease(db, 'signer:x', 'A', 300);
  assert.ok(a);
  assert.equal(await tryAcquireLease(db, 'signer:x', 'B', 300), null, 'held');
  assert.ok(await tryAcquireLease(db, 'signer:y', 'B', 300), 'other names are independent');
  assert.equal(await renewLease(db, 'signer:x', 'B', a, 300), false, 'only the holder renews');
  await sleep(400);
  const b = await tryAcquireLease(db, 'signer:x', 'B', 60_000);
  assert.ok(b && BigInt(b) > BigInt(a), 'taken over after expiry with a larger token');
  assert.equal(await renewLease(db, 'signer:x', 'A', a, 300), false, 'the old holder lost it');
  await releaseLease(db, 'signer:x', 'A', a); // a stale release is a no-op
  assert.equal(await tryAcquireLease(db, 'signer:x', 'C', 300), null);
  await releaseLease(db, 'signer:x', 'B', b);
  assert.ok(await tryAcquireLease(db, 'signer:x', 'C', 300));
  await db.close();
});

test('withLease runs one section at a time, releases on error, and gives up when busy', async () => {
  const db = await fresh();
  let inside = 0;
  let max = 0;
  const section = async () => {
    inside += 1;
    max = Math.max(max, inside);
    await sleep(5);
    inside -= 1;
  };
  await Promise.all(Array.from({ length: 10 }, () => withLease(db, 'n', section)));
  assert.equal(max, 1);
  assert.equal(
    await code(() =>
      withLease(db, 'n', async () => {
        throw new Error('boom');
      }),
    ),
    'db:boom',
  );
  assert.equal(
    (await tryAcquireLease(db, 'n', 'other', 1000)) !== null,
    true,
    'released after error',
  );
  // Busy beyond the wait: TRANSACTION_UNCERTAIN and the section never runs.
  let ran = false;
  assert.equal(
    await code(() =>
      withLease(
        db,
        'n',
        async () => {
          ran = true;
        },
        { waitMs: 150 },
      ),
    ),
    'TRANSACTION_UNCERTAIN',
  );
  assert.equal(ran, false);
  await db.close();
});

test('a held lease is renewed while its section runs past the lifetime', async () => {
  const db = await fresh();
  let confirmed = false;
  await withLease(
    db,
    'long',
    async (lease) => {
      await sleep(700);
      confirmed = await lease.stillHeld();
      assert.equal(await tryAcquireLease(db, 'long', 'other', 1000), null);
    },
    { ttlMs: 300, renewMs: 75 },
  );
  assert.equal(confirmed, true);
  await db.close();
});

test('durable rate windows count every caller together and refuse past the limit', async () => {
  const db = await fresh();
  for (let i = 0; i < 3; i++) await takeRate(db, 'chain:k', 3, 60_000);
  assert.equal(await code(() => takeRate(db, 'chain:k', 3, 60_000)), 'RATE_LIMITED');
  await takeRate(db, 'chain:other', 3, 60_000);
  await db.close();
});

test('database URL and transport rules fail closed', () => {
  const c = (url: string, tls: 'verify' | 'off') => {
    try {
      checkDatabaseUrl(url, tls);
      return null;
    } catch (e) {
      return (e as { detail?: string }).detail ?? 'error';
    }
  };
  assert.equal(c('postgresql://u:p@dpg-abc123-a/keo', 'off'), null, 'Render internal host');
  assert.equal(c('postgres://u@127.0.0.1:5432/keo', 'off'), null);
  assert.equal(c('postgresql://u:p@db.example.com/keo', 'verify'), null);
  assert.match(c('postgresql://u:p@db.example.com/keo', 'off')!, /private-network/);
  assert.match(c('postgresql://u:p@db.example.com/keo?sslmode=no-verify', 'verify')!, /ssl/);
  assert.match(c('mysql://u@h/keo', 'verify')!, /postgres/);
  assert.match(c('postgresql://u@h', 'verify')!, /database name/);
  assert.match(c('not a url', 'verify')!, /not a URL/);
});

test('exact money and large integers survive the adapter; a failed transaction leaves nothing', async () => {
  const db = await fresh();
  const big = 10n ** 30n + 7n;
  const [r] = await db.query<{ n: unknown; i: unknown; s: unknown }>(
    'select $1::numeric(39,0) as n, 9007199254740993::int8 as i, 42::int8 as s',
    [big.toString()],
  );
  assert.equal(BigInt(String(r!.n)), big);
  assert.equal(BigInt(String(r!.i)), 9007199254740993n, 'beyond 2^53 kept exact');
  assert.equal(r!.s, PG ? 42 : 42);
  await db.query('create table t_probe (v int primary key)');
  await assert.rejects(
    db.transaction(async (tx) => {
      await tx.query('insert into t_probe values (1)');
      await tx.query('insert into t_probe values (1)'); // unique violation
    }),
  );
  assert.equal((await db.query('select * from t_probe')).length, 0);
  await db.close();
});

test(
  'two processes: leases never overlap, migrations run once, rate limits are shared',
  { skip: !PG },
  async () => {
    const a = await openTestDatabase();
    const b = await openPeerDatabase(a);
    // Both start at once on an empty database, like an old and a new server during a deploy.
    const [ma, mb] = await Promise.all([migrate(a), migrate(b)]);
    assert.equal(ma.length + mb.length, loadMigrations().length, 'each migration applied once');
    let inside = 0;
    let max = 0;
    let runs = 0;
    const section = async () => {
      inside += 1;
      max = Math.max(max, inside);
      await sleep(3);
      runs += 1;
      inside -= 1;
    };
    await Promise.all(
      Array.from({ length: 16 }, (_, i) => withLease(i % 2 ? a : b, 'signer:shared', section)),
    );
    assert.equal(max, 1, 'never two holders at once across pools');
    assert.equal(runs, 16);
    await Promise.all(
      Array.from({ length: 4 }, (_, i) => takeRate(i % 2 ? a : b, 'w:k', 4, 60_000)),
    );
    assert.equal(await code(() => takeRate(b, 'w:k', 4, 60_000)), 'RATE_LIMITED');
    await b.close();
    await a.close();
  },
);

test(
  'a crashed holder (killed process) blocks others only until its lease expires',
  { skip: !PG },
  async () => {
    const db = await openTestDatabase();
    await migrate(db);
    const url = new URL(process.env.KEO_TEST_DATABASE_URL!);
    const name = (await db.query<{ d: string }>('select current_database() as d'))[0]!.d;
    url.pathname = `/${name}`;
    const script = join(import.meta.dirname, 'lease-holder.ts');
    const child = spawn(process.execPath, ['--import', 'tsx', script], {
      env: { ...process.env, KEO_LEASE_URL: url.toString() },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    await new Promise<void>((resolve, reject) => {
      child.stdout.on('data', (d: Buffer) => {
        if (d.toString().includes('held')) resolve();
      });
      child.on('exit', () => reject(new Error('holder exited early')));
    });
    assert.equal(
      await tryAcquireLease(db, 'signer:crash', 'survivor', 60_000),
      null,
      'held by child',
    );
    child.kill('SIGKILL'); // no cleanup runs: the lease row stays until it expires
    await new Promise((r) => child.once('exit', r));
    assert.equal(
      await tryAcquireLease(db, 'signer:crash', 'survivor', 60_000),
      null,
      'not yet expired',
    );
    const started = Date.now();
    let token: string | null = null;
    await withLease(db, 'signer:crash', async (l) => {
      token = l.token;
    });
    assert.ok(token, 'acquired after expiry');
    assert.ok(Date.now() - started < 5_000, 'within the lease lifetime');
    await db.close();
  },
);

test(
  'data persists across a restart of the server process (new pool, same database)',
  { skip: !PG },
  async () => {
    const a = await openTestDatabase();
    await migrate(a);
    await a.query(`insert into rate_windows(key, window_start, hits) values ('persist', now(), 7)`);
    const b = await openPeerDatabase(a);
    // Re-running migrations on the "restarted" server is a no-op.
    assert.deepEqual(await migrate(b), []);
    const [r] = await b.query<{ hits: number }>(
      `select hits from rate_windows where key = 'persist'`,
    );
    assert.equal(r!.hits, 7);
    await b.close();
    await a.close();
  },
);
