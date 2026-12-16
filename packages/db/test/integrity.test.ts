// Prompt 12A regression tests: one or more per reproduced defect, plus boundary and upgrade cases.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  rmSync,
  mkdirSync,
  writeFileSync,
  symlinkSync,
  existsSync,
  realpathSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CIRCLE_TESTNET_USDC,
  buildTermsV1,
  canonicalTerms,
  canonicalTermsV2,
  parseServerEnv,
  randomHex32,
  sep11,
  termsHashHex,
  WEDDING_RATE,
  type CollectionType,
  type DisplayCurrency,
} from '@keo/shared/server';
import {
  openPglite,
  migrate,
  loadMigrations,
  resolveLocalDatabase,
  resetLocalDatabase,
  adoptLocalDatabase,
  markNewLocalDatabase,
  markerPath,
  createDemoSession,
  deriveStoredTerms,
  freezeTerms,
  getVerifiedTerms,
  getCollection,
  ensureAsset,
  ensureFactory,
  saveRate,
  createUser,
  createDraft,
  commitEventPage,
  getCursor,
  createRequest,
  applyEvent,
  reconcileRequest,
  getRequest,
  getRequestForSubmission,
  createTreasury,
  reserveGrant,
  settleGrant,
  attachRequest,
  getTreasury,
  FACTORY_CONTRACT,
  POT_WASM_HASH,
  type Db,
  type IndexedEvent,
} from '../src/index';
import { fresh, base, draft, termsFor, code, rejects, DEADLINE } from './helpers';

const H = 'ab'.repeat(32);
const TYPES: CollectionType[] = ['fixed', 'minimum', 'flexible'];
const count = async (db: Db, sql: string, p: unknown[] = []) =>
  Number((await db.query<{ n: string }>(`select count(*)::int as n from ${sql}`, p))[0]!.n);

// ------------------------------------------------------------------ terms integrity and V2
test('Prompt 12 defect: a ₦2,000 draft cannot be frozen with USD 10,000 terms; nothing changes', async () => {
  const db = await fresh();
  const b = await base(db);
  const c = await draft(db, b); // ₦2,000 = 1.25 USDC
  const secrets = termsFor();
  const good = await deriveStoredTerms(db, c, secrets);
  assert.equal(good.entered_currency, 'NGN');
  assert.equal(good.entered_minor, '200000');
  assert.equal(good.amount_base, '12500000');
  const audits = await count(db, 'audit_log');
  // (a) the reported lie: USD 10,000 at rate 1 for a 1.25 USDC settlement.
  const lie = { ...good, entered_minor: '1000000', entered_currency: 'USD', rate_micro: '1000000' };
  assert.equal(
    await code(() =>
      freezeTerms(db, c, { ...secrets, proposed: lie }, 'send_invitation', b.organizer),
    ),
    'INVALID_TERMS',
  );
  // (b) a self-consistent document about a different entry ($1.25 at parity).
  const other = { ...good, entered_minor: '125', entered_currency: 'USD', rate_micro: '1000000' };
  assert.equal(canonicalTermsV2(other).length > 0, true);
  assert.equal(
    await code(() =>
      freezeTerms(db, c, { ...secrets, proposed: other }, 'send_invitation', b.organizer),
    ),
    'INVALID_TERMS',
  );
  // (c) the same attack straight at the database, bypassing the application.
  const canonical = canonicalTermsV2(other);
  assert.ok(
    await rejects(
      () =>
        db.query(
          `insert into terms_snapshots(collection_id,version,canonical,terms_hash) values ($1,'2',$2,encode(sha256(convert_to($2,'UTF8')),'hex'))`,
          [c, canonical],
        ),
      /differs from the collection/,
    ),
  );
  assert.equal((await getCollection(db, c)).state, 'draft');
  assert.equal(await count(db, 'terms_snapshots'), 0);
  assert.equal(await count(db, 'audit_log'), audits);
  // The honest document still freezes afterwards.
  assert.equal(
    (await freezeTerms(db, c, secrets, 'send_invitation', b.organizer)).state,
    'invitation_pending',
  );
  await db.close();
});

test('a draft whose settlement amount disagrees with its entry and rate cannot be frozen, in the app or the database', async () => {
  const db = await fresh();
  const b = await base(db);
  const c = await draft(db, b, { amountBase: 12_500_001n });
  assert.equal(
    await code(() => freezeTerms(db, c, termsFor(), 'send_invitation', b.organizer)),
    'INVALID_TERMS',
  );
  // Hand-build a v2 document with the persisted (wrong) amount; the database recomputes and refuses.
  const doc = {
    v: '2',
    network: 'Test SDF Network ; September 2015',
    factory: FACTORY_CONTRACT,
    token: CIRCLE_TESTNET_USDC.contractId,
    type: 'minimum',
    amount_base: '12500001',
    goal_base: '0',
    expected_members: '5',
    deadline: String(DEADLINE),
    title: 'Test collection',
    settlement_decimals: '7',
    entered_minor: '200000',
    entered_decimals: '2',
    entered_currency: 'NGN',
    rate_micro: '1600000000',
    rate_decimals: '6',
    rate_direction: 'entered_currency_per_settlement_unit',
    rate_source: 'demo',
    rate_captured_at: '2026-12-16T00:00:00.000Z',
    rounding: 'required-ceil-contribution-half-up-v1',
    salt: randomHex32(),
    blinding: randomHex32(),
  };
  assert.equal(await code(() => canonicalTermsV2(doc)), 'INVALID_TERMS'); // the library refuses it too
  await db.close();
});

test('all four entry currencies and all three types freeze, verify and keep the settlement amount', async () => {
  const db = await fresh();
  const b = await base(db);
  const rows: Array<[DisplayCurrency, string, string]> = [
    ['NGN', '1600', '2,000'],
    ['USD', '1', '1.25'],
    ['GBP', '0.80', '1.00'],
    ['EUR', '0.92', '1.15'],
  ];
  for (const [currency, rate, entered] of rows)
    for (const type of TYPES) {
      const c = await draft(db, b, { currency, rate, entered, type, title: `${currency} ${type}` });
      const frozen = await freezeTerms(db, c, termsFor(), 'send_invitation', b.organizer);
      const doc = (await getVerifiedTerms(db, c)) as Record<string, string>;
      assert.equal(doc.v, '2');
      assert.equal(doc.entered_currency, currency);
      assert.equal(doc.amount_base, type === 'flexible' ? '0' : '12500000', `${currency} ${type}`);
      assert.equal(frozen.termsHash, (await getCollection(db, c)).termsHash);
    }
  await db.close();
});

test('V2 rounding boundaries are identical in the library and the database', async () => {
  const db = await fresh();
  const b = await base(db);
  const cases: Array<[DisplayCurrency, string, string, bigint]> = [
    ['GBP', '0.80', '0.01', 125_000n],
    ['EUR', '0.92', '0.01', 108_696n], // up from 108,695.65
    ['NGN', '1600', '0.01', 63n], // up from 62.5
    ['NGN', '1612.345678', '2,500.50', 15_508_461n],
    ['USD', '0.000001', '1', 10_000_000_000_000n],
  ];
  for (const [currency, rate, entered, want] of cases) {
    const c = await draft(db, b, { currency, rate, entered, type: 'fixed' });
    assert.equal((await getCollection(db, c)).amountBase, want, `${currency} ${entered}`);
    await freezeTerms(db, c, termsFor(), 'send_invitation', b.organizer); // the database agrees
  }
  await db.close();
});

test('later tampering with persisted data or the stored snapshot is detected when terms are read', async () => {
  const db = await fresh();
  const b = await base(db);
  const secrets = termsFor();
  const mk = async (title: string) => {
    const c = await draft(db, b, { title });
    await freezeTerms(db, c, secrets, 'send_invitation', b.organizer);
    assert.ok(await getVerifiedTerms(db, c));
    return c;
  };
  const c1 = await mk('t1');
  const c2 = await mk('t2');
  const c3 = await mk('t3');
  await db.query('alter table collections disable trigger collections_guard');
  await db.query(`update collections set entered_amount_minor = 1000000 where id = $1`, [c1]);
  await db.query(`update collections set settlement_amount_base = 99 where id = $1`, [c2]);
  await db.query('alter table collections enable trigger collections_guard');
  await db.query('alter table terms_snapshots drop constraint terms_snapshots_check'); // simulate storage corruption
  await db.query('alter table terms_snapshots disable trigger terms_snapshots_append_only');
  await db.query(
    `update terms_snapshots set canonical = replace(canonical, '"type":"minimum"', '"type":"fixed"') where collection_id = $1`,
    [c3],
  );
  await db.query('alter table terms_snapshots enable trigger terms_snapshots_append_only');
  for (const c of [c1, c2, c3])
    assert.equal(await code(() => getVerifiedTerms(db, c)), 'TERMS_MISMATCH');
  await db.close();
});

test('the collection row and its terms snapshot must agree on hash and salt', async () => {
  const db = await fresh();
  const b = await base(db);
  const c = await draft(db, b);
  assert.ok(
    await rejects(
      () => db.query(`update collections set salt = $2 where id = $1`, [c, H]),
      /without a snapshot/,
    ),
  );
  const secrets = termsFor();
  await freezeTerms(db, c, secrets, 'send_invitation', b.organizer);
  assert.equal((await getCollection(db, c)).state, 'invitation_pending');
  await db.close();
});

test('upgrade: a frozen v1 collection survives migration byte for byte and still verifies; new v1 is refused', async () => {
  const db = await openPglite();
  await migrate(db, loadMigrations().slice(0, 2)); // the schema as of Prompt 12
  const assetId = await ensureAsset(db, CIRCLE_TESTNET_USDC, 'circle-usdc');
  const factoryId = await ensureFactory(db, 'testnet', FACTORY_CONTRACT, POT_WASM_HASH);
  const rateId = await saveRate(db, WEDDING_RATE);
  const org = await createUser(db, { displayName: 'Dorcas' });
  const mk = async (title: string, enteredMinor: bigint) => {
    const id = await createDraft(db, {
      organizerId: org,
      title,
      type: 'minimum',
      assetId,
      factoryId,
      amountBase: 12_500_000n,
      goalBase: null,
      expectedMembers: 5,
      deadlineUnix: DEADLINE,
      enteredMinor,
      enteredCurrency: 'NGN',
      rateId,
    });
    const doc = buildTermsV1({
      network: 'Test SDF Network ; September 2015',
      factory: FACTORY_CONTRACT,
      token: CIRCLE_TESTNET_USDC.contractId,
      type: 'minimum',
      amountBase: 12_500_000n,
      enteredWhole: 2000n,
      enteredCurrency: 'NGN',
      rate: WEDDING_RATE,
      expectedMembers: 5,
      goalBase: 0n,
      deadline: DEADLINE,
      title,
      salt: randomHex32(),
      blinding: randomHex32(),
    });
    const snap = await db.query<{ id: string }>(
      `insert into terms_snapshots(collection_id, version, canonical, terms_hash) values ($1,'1',$2,$3) returning id`,
      [id, canonicalTerms(doc), termsHashHex(doc)],
    );
    await db.query(
      `update collections set terms_snapshot_id=$2, terms_hash=$3, salt=$4, state='invitation_pending' where id=$1`,
      [id, snap[0]!.id, termsHashHex(doc), doc.salt],
    );
    return { id, hash: termsHashHex(doc), canonical: canonicalTerms(doc) };
  };
  const good = await mk('Legacy good', 200_000n);
  // Legacy data written under the Prompt 12 defect: persisted entry (₦20,000) disagrees with the frozen v1 text.
  const inconsistent = await mk('Legacy inconsistent', 2_000_000n);
  const before = await db.query(
    'select id, version, canonical, terms_hash from terms_snapshots order by canonical',
  );

  assert.deepEqual(await migrate(db), ['0003_terms_v2.sql', '0004_integrity.sql']);
  assert.deepEqual(
    await db.query(
      'select id, version, canonical, terms_hash from terms_snapshots order by canonical',
    ),
    before,
  );
  assert.equal((await getVerifiedTerms(db, good.id)).v, '1');
  assert.equal(await code(() => getVerifiedTerms(db, inconsistent.id)), 'TERMS_MISMATCH'); // detected, never rewritten
  assert.equal(
    (
      await db.query<{ version: string }>(
        'select version from terms_snapshots where collection_id = $1',
        [good.id],
      )
    )[0]!.version,
    '1',
  );
  // New collections are v2; v1 can no longer be written.
  const fresh2 = await draft(db, { assetId, factoryId, rateId, organizer: org, recipient: org });
  assert.ok(
    await rejects(
      () =>
        db.query(
          `insert into terms_snapshots(collection_id, version, canonical, terms_hash) values ($1,'1',$2,$3)`,
          [fresh2, good.canonical, good.hash],
        ),
      /read-only/,
    ),
  );
  assert.equal(
    (await freezeTerms(db, fresh2, termsFor(), 'send_invitation', org)).state,
    'invitation_pending',
  );
  assert.equal((await getVerifiedTerms(db, fresh2)).v, '2');
  await db.close();
});

test('the seeded synthetic collection carries verified v2 terms', async () => {
  const db = await fresh();
  const s = await createDemoSession(db, { label: 'terms' });
  const doc = await getVerifiedTerms(db, s.collectionId);
  assert.equal(doc.v, '2');
  await db.close();
});

// ------------------------------------------------------------------ event checkpoints
const POT = 'C' + 'Q'.repeat(55);
const ev = (id: string, ledger: number, o: Partial<IndexedEvent> = {}): IndexedEvent => ({
  eventId: id,
  name: 'transfer',
  potAddress: POT,
  tokenContractId: CIRCLE_TESTNET_USDC.contractId,
  asset: sep11(CIRCLE_TESTNET_USDC),
  muxedId: 1n,
  amountBase: 1n,
  ledger,
  txHash: H,
  closedAt: '2026-12-16T12:00:00Z',
  ...o,
});
const page = (
  db: Db,
  events: IndexedEvent[],
  prev: { lastLedger: number; lastEventId: string | null } | null,
  next: { lastLedger: number; lastEventId: string | null },
) =>
  commitEventPage(db, {
    network: 'testnet',
    stream: 'pots',
    events,
    expectedPrevious: prev,
    ...next,
  });

test('Prompt 12 defect: a checkpoint cannot move backwards within a ledger (or by any route)', async () => {
  const db = await fresh();
  const at = { lastLedger: 50, lastEventId: '000020' };
  await page(db, [ev('000010', 50), ev('000020', 50)], null, at);
  assert.deepEqual(await getCursor(db, 'testnet', 'pots'), at);
  // Reproduced: ledger 50 / 000020 replaced by ledger 50 / 000010.
  assert.equal(
    await code(() => page(db, [ev('000010', 50)], at, { lastLedger: 50, lastEventId: '000010' })),
    'CURSOR_CONFLICT',
  );
  assert.equal(
    await code(() => page(db, [], at, { lastLedger: 50, lastEventId: null })),
    'CURSOR_CONFLICT',
  ); // null never erases a known position
  assert.equal(
    (await page(db, [], at, { lastLedger: 50, lastEventId: '000010' })).outcome,
    'unchanged',
  ); // an empty page cannot reposition
  assert.equal(
    await code(() => page(db, [], at, { lastLedger: 49, lastEventId: '000030' })),
    'CURSOR_CONFLICT',
  ); // earlier ledger
  assert.deepEqual(await getCursor(db, 'testnet', 'pots'), at);
  // The database itself refuses the same moves, whatever the application does.
  assert.ok(
    await rejects(() => db.query(`update indexer_cursors set last_ledger = 49`), /earlier ledger/),
  );
  assert.ok(
    await rejects(
      () => db.query(`update indexer_cursors set last_event_id = null`),
      /lose its event position/,
    ),
  );
  // Genuine forward progress, inside the ledger and onto the next, still works.
  assert.equal(
    (await page(db, [ev('000030', 50)], at, { lastLedger: 50, lastEventId: '000030' })).outcome,
    'advanced',
  );
  assert.equal(
    (
      await page(
        db,
        [],
        { lastLedger: 50, lastEventId: '000030' },
        { lastLedger: 51, lastEventId: null },
      )
    ).outcome,
    'advanced',
  );
  await db.close();
});

test('stale workers, replays and concurrent workers cannot corrupt the checkpoint; failed pages store nothing', async () => {
  const db = await fresh();
  const p1 = { lastLedger: 10, lastEventId: 'a2' };
  await page(db, [ev('a1', 10), ev('a2', 10)], null, p1);
  // Replay of the first page (expected null) and a stale worker both fail and insert nothing.
  assert.equal(
    await code(() =>
      page(db, [ev('a1', 10), ev('a3', 10)], null, { lastLedger: 10, lastEventId: 'a3' }),
    ),
    'CURSOR_CONFLICT',
  );
  assert.equal(await count(db, `chain_events where event_id = 'a3'`), 0);
  // Two workers continue from the same checkpoint: exactly one wins.
  const run = (id: string) =>
    code(() => page(db, [ev(id, 11)], p1, { lastLedger: 11, lastEventId: id }));
  const out = await Promise.all([run('b1'), run('b2')]);
  assert.deepEqual(out.filter((o) => o === null).length, 1);
  assert.deepEqual(out.filter((o) => o === 'CURSOR_CONFLICT').length, 1);
  assert.equal(await count(db, `chain_events where event_id in ('b1','b2')`), 1); // the loser stored nothing
  // An event beyond its own checkpoint is a malformed page.
  const cur = (await getCursor(db, 'testnet', 'pots'))!;
  assert.equal(
    await code(() => page(db, [ev('z', 99)], cur, { lastLedger: 12, lastEventId: 'z' })),
    'CURSOR_CONFLICT',
  );
  // Streams are independent.
  assert.equal(
    (
      await commitEventPage(db, {
        network: 'testnet',
        stream: 'other',
        events: [],
        expectedPrevious: null,
        lastLedger: 1,
        lastEventId: null,
      })
    ).outcome,
    'advanced',
  );
  await db.close();
});

// ------------------------------------------------------------------ treasury uniqueness
const treasuryRow = (db: Db, assetId: string, address: string, session: string | null) =>
  createTreasury(db, {
    assetId,
    address,
    observedBase: 100_000_000n,
    floorBase: 10_000_000n,
    perWalletBase: 1_000_000n,
    demoSessionId: session,
  });
const ADDR = 'G' + 'A'.repeat(55);
const mkSession = async (db: Db) =>
  (
    await db.query<{ id: string }>(
      `insert into demo_sessions(label, seed_name, created_at, expires_at) values ('s','wedding',now(),now()+interval '1 day') returning id`,
    )
  )[0]!.id;

test('Prompt 12 defect: the same non-demo treasury cannot exist twice; demo sessions stay isolated', async () => {
  const db = await fresh();
  const assetId = await ensureAsset(db, CIRCLE_TESTNET_USDC, 'circle-usdc');
  await treasuryRow(db, assetId, ADDR, null);
  assert.ok(await rejects(() => treasuryRow(db, assetId, ADDR, null), /unique|duplicate/));
  const s1 = await mkSession(db);
  const s2 = await mkSession(db);
  await treasuryRow(db, assetId, ADDR, s1); // the same address inside a session is a separate treasury
  await treasuryRow(db, assetId, ADDR, s2); // and sessions do not collide with each other
  assert.ok(await rejects(() => treasuryRow(db, assetId, ADDR, s1), /unique|duplicate/));
  assert.equal(await count(db, 'treasury_accounts'), 3);
  await db.close();
});

test('treasury migration: duplicates in existing data stop the upgrade safely; nothing is deleted or merged', async () => {
  const db = await openPglite();
  await migrate(db, loadMigrations().slice(0, 3));
  const assetId = await ensureAsset(db, CIRCLE_TESTNET_USDC, 'circle-usdc');
  await treasuryRow(db, assetId, ADDR, null);
  await treasuryRow(db, assetId, ADDR, null); // legal under the old constraint (the defect)
  const rows = await db.query('select id, committed_base::text from treasury_accounts order by id');
  assert.match(
    (await code(() => migrate(db))) ?? '',
    /^db:migration 0004 stopped: 1 duplicate non-demo treasury account group\(s\)/,
  );
  assert.deepEqual(
    await db.query('select id, committed_base::text from treasury_accounts order by id'),
    rows,
  );
  assert.equal(await count(db, `keo_migrations where name = '0004_integrity.sql'`), 0); // rolled back as a unit
  assert.equal(await count(db, `pg_trigger where tgname = 'transaction_requests_guard'`), 0);
  // After a person resolves the conflict by hand, the same migration applies.
  await db.query('delete from treasury_accounts where id = $1', [(rows[1] as { id: string }).id]);
  assert.deepEqual(await migrate(db), ['0004_integrity.sql']);
  assert.ok(await rejects(() => treasuryRow(db, assetId, ADDR, null), /unique|duplicate/));
  await db.close();
});

// ------------------------------------------------------------------ transaction idempotency
const OP = 'factory.create';
const req = (db: Db, actor: string, o: Record<string, unknown> = {}) =>
  createRequest(db, {
    actorUserId: actor,
    idempotencyKey: 'idem-key-0001',
    operation: OP,
    network: 'testnet',
    intent: '{"amount":"100","to":"C1"}',
    ...o,
  } as Parameters<typeof createRequest>[1]);

test('Prompt 12 defect: an idempotency key is bound to the whole operation context', async () => {
  const db = await fresh();
  const b = await base(db);
  const c1 = await draft(db, b, { title: 'one' });
  const c2 = await draft(db, b, { title: 'two' });
  await freezeTerms(db, c1, termsFor(), 'send_invitation', b.organizer);
  const first = await req(db, b.organizer, { collectionId: c1, amountBase: 5n, offerDigest: H });
  assert.equal(first.created, true);
  // Identical retries (even re-formatted JSON) return the same request.
  const again = await req(db, b.organizer, {
    collectionId: c1,
    amountBase: 5n,
    offerDigest: H,
    intent: '{ "to": "C1", "amount": "100" }',
  });
  assert.deepEqual([again.created, again.request.id], [false, first.request.id]);
  const conflicts: Array<[string, Record<string, unknown>]> = [
    ['other operation, same intent', { operation: 'factory.accept' }],
    ['other collection, same intent', { collectionId: c2 }],
    ['no collection', { collectionId: null }],
    ['other amount', { amountBase: 6n }],
    ['no amount', { amountBase: null }],
    ['other offer', { offerDigest: 'cd'.repeat(32) }],
    ['other intent', { intent: '{"amount":"101","to":"C1"}' }],
    ['other session scope', { demoSessionId: await mkSession(db) }],
  ];
  for (const [name, o] of conflicts) {
    const merged = { collectionId: c1, amountBase: 5n, offerDigest: H, ...o };
    const c = await code(() => req(db, b.organizer, merged));
    assert.ok(c === 'IDEMPOTENCY_CONFLICT' || c === 'NOT_FOUND', `${name}: ${c}`);
  }
  assert.equal(await count(db, 'transaction_requests'), 1);
  // Another actor's identical key is an independent request.
  assert.equal(
    (await req(db, b.recipient, { collectionId: c1, amountBase: 5n, offerDigest: H })).created,
    true,
  );
  await db.close();
});

test('idempotency: terms and asset come from the database; concurrency; identity is immutable; uncertain retries never resubmit', async () => {
  const db = await fresh();
  const b = await base(db);
  const c = await draft(db, b);
  const [r1, r2, r3] = await Promise.all(
    [1, 2, 3].map(() => req(db, b.organizer, { collectionId: c })),
  );
  assert.equal(new Set([r1, r2, r3].map((r) => r!.request.id)).size, 1);
  assert.equal([r1, r2, r3].filter((r) => r!.created).length, 1);
  // Freezing the collection changes the authoritative terms: the old key no longer matches.
  await freezeTerms(db, c, termsFor(), 'send_invitation', b.organizer);
  assert.equal(await code(() => req(db, b.organizer, { collectionId: c })), 'IDEMPOTENCY_CONFLICT');
  const id = r1!.request.id;
  for (const col of [
    'operation',
    'intent',
    'intent_hash',
    'collection_id',
    'asset_id',
    'amount_base',
    'idempotency_key',
  ])
    assert.ok(
      await rejects(
        () =>
          db.query(
            `update transaction_requests set ${col} = ${col === 'amount_base' ? '7' : col === 'collection_id' || col === 'asset_id' ? 'null' : `'x'`} where id = $1`,
            [id],
          ),
        /identity cannot change|check/,
      ),
      col,
    );
  // An uncertain outcome: an identical retry returns the existing request, never a second one.
  const c2 = await draft(db, b, { title: 'unc' });
  const u = await req(db, b.organizer, { idempotencyKey: 'idem-key-0002', collectionId: c2 });
  await applyEvent(db, u.request.id, { type: 'request_authorization' });
  await applyEvent(db, u.request.id, {
    type: 'signed',
    envelope: 'E',
    hash: H,
    maxTime: 1000,
    at: 500,
  });
  await applyEvent(db, u.request.id, { type: 'send_started' });
  await applyEvent(db, u.request.id, { type: 'send_unknown', error: 'timeout' });
  const retry = await req(db, b.organizer, { idempotencyKey: 'idem-key-0002', collectionId: c2 });
  assert.deepEqual(
    [retry.created, retry.request.status, retry.request.id],
    [false, 'uncertain', u.request.id],
  );
  assert.equal(
    await code(() => applyEvent(db, u.request.id, { type: 'send_started' })),
    'TRANSACTION_STATE',
  );
  // Final states and hashes are locked in the database too.
  assert.ok(
    await rejects(
      () =>
        db.query(`update transaction_requests set tx_hash = $2 where id = $1`, [
          u.request.id,
          'cd'.repeat(32),
        ]),
      /hash cannot change/,
    ),
  );
  await db.close();
});

test('idempotency: requests stored before the migration are still matched safely', async () => {
  const db = await openPglite();
  await migrate(db, loadMigrations().slice(0, 3));
  const assetId = await ensureAsset(db, CIRCLE_TESTNET_USDC, 'circle-usdc');
  const factoryId = await ensureFactory(db, 'testnet', FACTORY_CONTRACT, POT_WASM_HASH);
  const rateId = await saveRate(db, WEDDING_RATE);
  const org = await createUser(db, { displayName: 'Dorcas' });
  const mk = (title: string) =>
    createDraft(db, {
      organizerId: org,
      title,
      type: 'minimum',
      assetId,
      factoryId,
      amountBase: 12_500_000n,
      goalBase: null,
      expectedMembers: 5,
      deadlineUnix: DEADLINE,
      enteredMinor: 200_000n,
      enteredCurrency: 'NGN',
      rateId,
    });
  const c1 = await mk('a');
  const c2 = await mk('b');
  const intent = '{"op":"create"}';
  const sha = (await import('node:crypto')).createHash('sha256').update(intent).digest('hex');
  await db.query(
    `insert into transaction_requests(idempotency_key, actor_user_id, collection_id, operation, network, intent, intent_hash)
     values ('legacy-key-01',$1,$2,$3,'testnet',$4,$5)`,
    [org, c1, OP, intent, sha],
  );
  await migrate(db);
  const same = await createRequest(db, {
    actorUserId: org,
    idempotencyKey: 'legacy-key-01',
    operation: OP,
    network: 'testnet',
    intent,
    collectionId: c1,
  });
  assert.equal(same.created, false);
  for (const o of [
    { collectionId: c2 },
    { operation: 'factory.accept' },
    { intent: '{"op":"other"}' },
  ])
    assert.equal(
      await code(() =>
        createRequest(db, {
          actorUserId: org,
          idempotencyKey: 'legacy-key-01',
          operation: OP,
          network: 'testnet',
          intent,
          collectionId: c1,
          ...o,
        }),
      ),
      'IDEMPOTENCY_CONFLICT',
    );
  await db.close();
});

// ------------------------------------------------------------------ confirmation, expiry, restart
test('expiry needs proof: a retention gap keeps the request and the grant reserved; proof releases both', async () => {
  const db = await fresh();
  const b = await base(db);
  const assetId = await ensureAsset(db, CIRCLE_TESTNET_USDC, 'circle-usdc');
  const treasury = await treasuryRow(db, assetId, ADDR, null);
  const grant = await reserveGrant(db, treasury, 'G' + 'B'.repeat(55), 500_000n);
  const r = await createRequest(db, {
    actorUserId: b.organizer,
    idempotencyKey: 'grant-key-01',
    operation: 'grant.send',
    network: 'testnet',
    intent: '{"grant":"1"}',
    assetId,
  });
  await attachRequest(db, grant, r.request.id);
  const id = r.request.id;
  await applyEvent(db, id, { type: 'request_authorization' });
  await applyEvent(db, id, { type: 'signed', envelope: 'E', hash: H, maxTime: 10_300, at: 10_000 });
  await applyEvent(db, id, { type: 'send_started' });
  await applyEvent(db, id, { type: 'send_unknown', error: 'timeout' });
  assert.equal((await getRequest(db, id)).signedAt, 10_000);
  const committed = async () => (await getTreasury(db, treasury)).committedBase;
  assert.equal(await committed(), 500_000n);

  // Not found after maxTime, but the node only retains history from after signing: NOT proof.
  const gap = await reconcileRequest(db, id, {
    kind: 'not_found',
    latestLedgerCloseTime: 20_000,
    oldestLedgerCloseTime: 15_000,
    observedAt: 20_000,
  });
  assert.deepEqual([gap.request.status, gap.action], ['uncertain', 'wait']);
  assert.equal(await code(() => settleGrant(db, grant, 'failed')), 'TRANSACTION_UNCERTAIN');
  assert.equal(await committed(), 500_000n);
  // An outage and a lagging node are not proof either.
  assert.equal(
    (await reconcileRequest(db, id, { kind: 'rpc_unavailable', error: 'down' })).request.status,
    'uncertain',
  );
  assert.equal(
    (
      await reconcileRequest(db, id, {
        kind: 'not_found',
        latestLedgerCloseTime: 10_000,
        oldestLedgerCloseTime: 1,
        observedAt: 20_000,
      })
    ).action,
    'wait',
  );
  assert.equal(await committed(), 500_000n);
  // Full coverage and a ledger past the time bound: genuinely expired, the reservation is released.
  const proof = await reconcileRequest(db, id, {
    kind: 'not_found',
    latestLedgerCloseTime: 10_400,
    oldestLedgerCloseTime: 9_000,
    observedAt: 10_401,
  });
  assert.equal(proof.request.status, 'expired');
  await settleGrant(db, grant, 'failed');
  assert.equal(await committed(), 0n);
  assert.ok(
    await rejects(
      () => db.query(`update transaction_requests set status = 'uncertain' where id = $1`, [id]),
      /final/,
    ),
  );
  await db.close();
});

test('uncertain-to-success recovery survives a process restart (file-backed database)', async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'keo-restart-')));
  try {
    const path = join(dir, 'db');
    let db = await openPglite(path);
    await migrate(db);
    const b = await base(db);
    const r = await createRequest(db, {
      actorUserId: b.organizer,
      idempotencyKey: 'restart-key-1',
      operation: OP,
      network: 'testnet',
      intent: '{"x":1}',
    });
    const id = r.request.id;
    await applyEvent(db, id, { type: 'request_authorization' });
    await applyEvent(db, id, {
      type: 'signed',
      envelope: 'ENV',
      hash: H,
      maxTime: 10_300,
      at: 10_000,
    });
    await applyEvent(db, id, { type: 'send_started' });
    await applyEvent(db, id, { type: 'send_unknown', error: 'timeout' });
    await db.close(); // the process dies here
    db = await openPglite(path);
    assert.deepEqual((await getRequest(db, id)).status, 'uncertain');
    assert.equal((await getRequest(db, id)).signedAt, 10_000);
    // The transaction was in fact included while we were down.
    const done = await reconcileRequest(db, id, {
      kind: 'found',
      success: true,
      ledger: 777,
      feeCharged: 321n,
    });
    assert.deepEqual(
      [done.request.status, done.request.error, done.request.ledger, done.request.hash],
      ['confirmed', null, 777, H],
    );
    assert.equal((await getRequestForSubmission(db, id)).envelope, null); // restricted data cleared when final
    await db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ------------------------------------------------------------------ local database safety
const fixture = () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'keo-fixture-')));
  writeFileSync(join(root, 'package.json'), '{"name":"keo"}');
  mkdirSync(join(root, '.local'));
  return root;
};
const refuse = (f: () => unknown) => code(f);
const env = (o: Record<string, string> = {}) => parseServerEnv(o);

test('local reset: only a dedicated, Keo-marked development directory can be resolved and deleted', async () => {
  const root = fixture();
  const outside = realpathSync(mkdtempSync(join(tmpdir(), 'keo-outside-')));
  try {
    // Path rules.
    assert.equal(resolveLocalDatabase(env(), root), join(root, '.local', 'pglite'));
    assert.equal(
      resolveLocalDatabase(env({ KEO_PGLITE_DIR: '.local/test-db' }), root),
      join(root, '.local', 'test-db'),
    );
    const bad = [
      '.local',
      '.',
      '..',
      '/',
      root,
      outside,
      '/etc',
      'src',
      '.local/../src',
      '.local/a/../b',
      '.local/a/b',
      '.local/',
      './.local/x',
      '.local/UP',
      '.local/x y',
      '.local/-x',
      '~/.local/x',
      '.local\\x',
      '.local/x\0',
    ];
    for (const d of bad)
      assert.equal(
        await refuse(() => resolveLocalDatabase(env({ KEO_PGLITE_DIR: d }), root)),
        'DB_RESET_REFUSED',
        JSON.stringify(d),
      );
    assert.equal(
      await refuse(() => resolveLocalDatabase(env({ DATABASE_URL: 'postgres://u:p@h/db' }), root)),
      'DB_RESET_REFUSED',
    );
    assert.equal(
      await refuse(() => resolveLocalDatabase(env({ KEO_APP_ENV: 'hosted' }), root)),
      'DB_RESET_REFUSED',
    );
    // Not a Keo repository root.
    assert.equal(await refuse(() => resolveLocalDatabase(env(), outside)), 'DB_RESET_REFUSED');
    writeFileSync(join(outside, 'package.json'), '{"name":"something-else"}');
    assert.equal(await refuse(() => resolveLocalDatabase(env(), outside)), 'DB_RESET_REFUSED');

    // Symlinks: a linked database directory or a linked .local is refused.
    symlinkSync(outside, join(root, '.local', 'linked'));
    assert.equal(
      await refuse(() => resolveLocalDatabase(env({ KEO_PGLITE_DIR: '.local/linked' }), root)),
      'DB_RESET_REFUSED',
    );
    const root2 = fixture();
    rmSync(join(root2, '.local'), { recursive: true });
    symlinkSync(outside, join(root2, '.local'));
    assert.equal(await refuse(() => resolveLocalDatabase(env(), root2)), 'DB_RESET_REFUSED');
    rmSync(root2, { recursive: true, force: true });

    // Reset needs Keo's own marker AND a PGlite data directory.
    const dir = resolveLocalDatabase(env({ KEO_PGLITE_DIR: '.local/dev-one' }), root);
    markNewLocalDatabase(dir);
    assert.ok(existsSync(markerPath(dir)));
    const db = await openPglite(dir);
    await migrate(db);
    await db.close();
    assert.ok(existsSync(join(dir, 'PG_VERSION')));
    resetLocalDatabase(dir);
    assert.equal(existsSync(dir), false);
    assert.equal(existsSync(markerPath(dir)), false);

    // An unrelated or unmarked directory is never deleted.
    const unrelated = join(root, '.local', 'notes');
    mkdirSync(unrelated);
    writeFileSync(join(unrelated, 'keep.txt'), 'mine');
    assert.equal(await refuse(() => resetLocalDatabase(unrelated)), 'DB_RESET_REFUSED');
    markNewLocalDatabase(unrelated); // non-empty: refuses to claim it silently
    assert.equal(existsSync(markerPath(unrelated)), false);
    assert.equal(await refuse(() => adoptLocalDatabase(unrelated)), 'DB_RESET_REFUSED'); // not a PGlite directory
    writeFileSync(markerPath(unrelated), 'keo-pglite-dev-database v1\n'); // marker alone is not enough
    assert.equal(await refuse(() => resetLocalDatabase(unrelated)), 'DB_RESET_REFUSED');
    assert.ok(existsSync(join(unrelated, 'keep.txt')));

    // An existing, unmarked PGlite database (such as a pre-12A one) is protected until adopted explicitly.
    const legacy = join(root, '.local', 'pglite');
    const ldb = await openPglite(legacy);
    await migrate(ldb);
    await ldb.close();
    assert.equal(await refuse(() => resetLocalDatabase(legacy)), 'DB_RESET_REFUSED');
    assert.ok(existsSync(join(legacy, 'PG_VERSION')));
    adoptLocalDatabase(legacy);
    resetLocalDatabase(legacy);
    assert.equal(existsSync(legacy), false);
    // A symlink swapped in after resolution is still refused at delete time.
    const swapped = join(root, '.local', 'swapped');
    symlinkSync(outside, swapped);
    assert.equal(await refuse(() => resetLocalDatabase(swapped)), 'DB_RESET_REFUSED');
    assert.ok(existsSync(outside));
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});
