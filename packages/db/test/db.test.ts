import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CIRCLE_TESTNET_USDC,
  sep11,
  termsHashAnyHex,
  keotestAsset,
  formatDecimal,
} from '@keo/shared/server';
import {
  openPglite,
  openTestDatabase,
  migrate,
  loadMigrations,
  createDemoSession,
  deleteDemoSession,
  listSessionCollections,
  loadAccounting,
  getCollectionView,
  getCollection,
  freezeTerms,
  deriveStoredTerms,
  transitionCollection,
  getVerifiedTerms,
  setRecipient,
  addMember,
  createUser,
  ensureAsset,
  createInvitation,
  redeemInvitation,
  revokeInvitation,
  commitEventPage,
  getCursor,
  recordReconciliation,
  createRequest,
  applyEvent,
  reconcileRequest,
  markResend,
  getRequest,
  getRequestForSubmission,
  listUnsettled,
  history,
  createTreasury,
  reserveGrant,
  settleGrant,
  attachRequest,
  recordObservation,
  getTreasury,
  setDisplayCurrency,
  type IndexedEvent,
} from '../src/index';
import { fresh, base, draft, termsFor, code, rejects, confirmedCreate } from './helpers';

const H = 'ab'.repeat(32);

test('migrations apply from an empty database, are idempotent, and edited history is refused', async () => {
  const db = await openTestDatabase();
  const names = loadMigrations().map((m) => m.name);
  assert.deepEqual(await migrate(db), names);
  assert.deepEqual(await migrate(db), []);
  const tables = await db.query<{ relname: string; relrowsecurity: boolean }>(
    `select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = current_schema() and c.relkind = 'r' and c.relname <> 'keo_migrations'`,
  );
  assert.ok(tables.length >= 20);
  assert.deepEqual(
    tables.filter((t) => !t.relrowsecurity).map((t) => t.relname),
    [],
    'RLS on for every table',
  );
  const edited = loadMigrations().map((m, i) => (i === 0 ? { ...m, checksum: 'x' } : m));
  assert.equal(await code(() => migrate(db, edited)), 'CONFLICT');
  await db.close();
});

test('constraints: money bounds, asset identity, hashes, network, synthetic evidence rules', async () => {
  const db = await fresh();
  const b = await base(db);
  const c = await draft(db, b);
  // numeric(39,0) holds i128 max but the domain refuses anything above it, and negatives.
  const insertEvent = (over: Record<string, unknown>) => {
    const v = { id: 'e1', amount: '1', synthetic: true, tx: null, ...over };
    return db.query(
      `insert into chain_events(network,event_id,collection_id,pot_address,name,token_contract_id,asset,amount,is_synthetic,tx_hash)
       values ('testnet',$1,$2,'P','transfer','C','A',$3,$4,$5)`,
      [v.id, c, v.amount, v.synthetic, v.tx],
    );
  };
  await insertEvent({ id: 'max', amount: (2n ** 127n - 1n).toString() });
  assert.ok(
    await rejects(() => insertEvent({ id: 'over', amount: (2n ** 127n).toString() }), /base_units/),
  );
  assert.ok(await rejects(() => insertEvent({ id: 'neg', amount: '-1' }), /base_units/));
  assert.ok(
    await rejects(
      () => insertEvent({ id: 'dup', amount: '1' }).then(() => insertEvent({ id: 'dup' })),
      /duplicate key/,
    ),
  );
  assert.ok(await rejects(() => insertEvent({ id: 's1', synthetic: true, tx: H }), /check/)); // synthetic never has a hash
  assert.ok(await rejects(() => insertEvent({ id: 's2', synthetic: false, tx: null }), /check/)); // real events always do
  await insertEvent({ id: 's3', synthetic: false, tx: H });
  // KEOTEST can never be stored as USDC, and a lookalike contract is a different asset.
  const k = keotestAsset(CIRCLE_TESTNET_USDC.issuer, 'C' + 'A'.repeat(55));
  assert.ok(await rejects(() => ensureAsset(db, k, 'circle-usdc'), /check/));
  const kid = await ensureAsset(db, k, 'keotest');
  assert.notEqual(kid, b.assetId);
  assert.ok(
    await rejects(
      () => db.query(`update collections set network = 'mainnet' where id = $1`, [c]),
      /network_id/,
    ),
  );
  assert.ok(
    await rejects(
      () =>
        db.query(
          `insert into factories(network, contract_id, pot_wasm_hash) values ('testnet','C'||repeat('B',55),'xyz')`,
        ),
      /hash64/,
    ),
  );
  assert.ok(
    await rejects(
      () => db.query(`update collections set settlement_amount_base = 0 where id = $1`, [c]),
      /check/,
    ),
  );
  assert.ok(
    await rejects(
      () => db.query(`update collections set goal_base = -1 where id = $1`, [c]),
      /base_units/,
    ),
  );
  assert.ok(
    await rejects(
      () => db.query(`insert into users(display_name, display_currency) values ('x','JPY')`),
      /currency_code/,
    ),
  );
  assert.ok(
    await rejects(() => db.query('update audit_log set action = $1', ['x']), /append-only/),
  );
  await db.close();
});

test('terms: derived from stored data, DB re-checks the SHA-256; frozen after draft; recipient bound once; terminal states', async () => {
  const db = await fresh();
  const b = await base(db);
  const c = await draft(db, b);
  const secrets = termsFor();
  // A proposed document that differs from the collection is refused, atomically.
  const derived = await deriveStoredTerms(db, c, secrets);
  assert.equal(
    await code(() =>
      freezeTerms(
        db,
        c,
        { ...secrets, proposed: { ...derived, deadline: '1800000001' } },
        'send_invitation',
        b.organizer,
      ),
    ),
    'INVALID_TERMS',
  );
  assert.equal((await getCollection(db, c)).state, 'draft');
  // The database itself refuses a snapshot whose text does not hash to its hash, and v1 is read-only.
  assert.ok(
    await rejects(
      () =>
        db.query(
          `insert into terms_snapshots(collection_id,version,canonical,terms_hash) values ($1,'2','{}',$2)`,
          [c, H],
        ),
      /check|shape/,
    ),
  );
  assert.ok(
    await rejects(
      () =>
        db.query(
          `insert into terms_snapshots(collection_id,version,canonical,terms_hash) values ($1,'1','{}',$2)`,
          [c, H],
        ),
      /read-only|check/,
    ),
  );
  const frozen = await freezeTerms(
    db,
    c,
    { ...secrets, proposed: derived },
    'send_invitation',
    b.organizer,
  );
  assert.equal(frozen.state, 'invitation_pending');
  assert.equal(frozen.termsHash, termsHashAnyHex(derived));
  assert.deepEqual(await getVerifiedTerms(db, c), derived);
  // Frozen: neither the app nor a direct UPDATE can change terms.
  assert.equal(
    await code(() => freezeTerms(db, c, secrets, 'send_invitation', b.organizer)),
    'INVALID_TRANSITION',
  );
  assert.ok(
    await rejects(
      () => db.query(`update collections set title = 'Changed' where id = $1`, [c]),
      /frozen/,
    ),
  );
  assert.ok(
    await rejects(
      () => db.query(`update collections set settlement_amount_base = 1 where id = $1`, [c]),
      /frozen/,
    ),
  );
  assert.ok(
    await rejects(
      () => db.query(`update terms_snapshots set canonical = 'x' where collection_id = $1`, [c]),
      /append-only/,
    ),
  );
  // Recipient: bound, released or replaced only while invited (Prompt 15: decline and
  // replacement), then locked once an on-chain acceptance is submitted.
  assert.equal(await code(() => setRecipient(db, c, b.recipient)), 'INVALID_TRANSITION');
  await db.query('update collections set recipient_id = $2 where id = $1', [c, b.organizer]);
  await db.query('update collections set recipient_id = null where id = $1', [c]);
  await db.query('update collections set recipient_id = $2 where id = $1', [c, b.recipient]);
  await transitionCollection(db, c, { type: 'submit_acceptance' });
  assert.ok(
    await rejects(
      () => db.query('update collections set recipient_id = $2 where id = $1', [c, b.organizer]),
      /recipient cannot be changed/,
    ),
  );
  // Walk to active; active is terminal and keeps its pot.
  await transitionCollection(db, c, { type: 'acceptance_confirmed' });
  await transitionCollection(db, c, { type: 'submit_activation' });
  assert.equal(
    await code(() => transitionCollection(db, c, { type: 'activation_confirmed' })),
    'INVALID_TRANSITION',
  ); // needs pot and tx
  const pot = 'C' + 'D'.repeat(55);
  // Prompt 15: a real collection activates only through its own confirmed factory.create.
  assert.ok(
    await rejects(
      () =>
        transitionCollection(
          db,
          c,
          { type: 'activation_confirmed' },
          { potAddress: pot, createdTxHash: H },
        ),
      /own confirmed creation/,
    ),
  );
  await confirmedCreate(db, c, b.organizer, H);
  await transitionCollection(
    db,
    c,
    { type: 'activation_confirmed' },
    { potAddress: pot, createdTxHash: H },
  );
  assert.equal((await getCollection(db, c)).state, 'active');
  assert.ok(
    await rejects(
      () => db.query(`update collections set state = 'abandoned' where id = $1`, [c]),
      /terminal/,
    ),
  );
  assert.ok(
    await rejects(
      () =>
        db.query(`update collections set pot_address = $2 where id = $1`, [
          c,
          'C' + 'E'.repeat(55),
        ]),
      /frozen|pot address/,
    ),
  );
  await db.close();
});

test('self-collection keeps the on-chain acceptance; revocation is live until confirmed (D34)', async () => {
  const db = await fresh();
  const b = await base(db);
  const c = await draft(db, b, { self: true });
  assert.equal((await getCollection(db, c)).isSelfCollection, true);
  assert.equal(
    await code(() => transitionCollection(db, c, { type: 'send_invitation' })),
    'INVALID_TRANSITION',
  );
  assert.equal(
    (await freezeTerms(db, c, termsFor(), 'submit_acceptance', b.organizer)).state,
    'acceptance_pending',
  );
  await transitionCollection(db, c, { type: 'acceptance_confirmed' });
  assert.equal(
    await transitionCollection(db, c, { type: 'submit_revocation' }),
    'revocation_pending',
  );
  assert.equal(await transitionCollection(db, c, { type: 'revocation_failed' }), 'accepted');
  await transitionCollection(db, c, { type: 'submit_revocation' });
  assert.equal(await transitionCollection(db, c, { type: 'revocation_confirmed' }), 'revoked');
  assert.equal(
    await code(() => transitionCollection(db, c, { type: 'submit_activation' })),
    'INVALID_TRANSITION',
  );
  await db.close();
});

test('wedding fixture: accounting computed from database rows; roles see only their projection', async () => {
  const db = await fresh();
  const s = await createDemoSession(db, { label: 'A' });
  const a = await loadAccounting(db, s.collectionId);
  assert.deepEqual(
    [
      a.registeredMembers,
      a.contributorCount,
      a.meetingRuleCount,
      a.transactionCount,
      formatDecimal(a.collectedBase, 7, 2),
      a.ruleCompletionBps,
      a.participationBps,
    ],
    [20, 19, 18, 20, '33.75', 9000, 9500],
  );
  assert.equal(formatDecimal(a.baselineBase!, 7), '25');
  const scope = { demoSessionId: s.sessionId };
  const org = await getCollectionView(db, s.collectionId, s.organizerId, scope);
  assert.equal(org.role === 'organizer' && org.accounting.members.length, 20);
  const rec = await getCollectionView(db, s.collectionId, s.recipientId, scope);
  assert.equal(rec.role, 'recipient');
  assert.ok(!('accounting' in rec));
  const stranger = await createUser(db, {
    displayName: 'Stranger',
    synthetic: true,
    demoSessionId: s.sessionId,
  });
  const pub = await getCollectionView(db, s.collectionId, stranger, scope);
  assert.equal(pub.role, 'public');
  assert.deepEqual(Object.keys(pub.aggregate).sort(), [
    'collectedBase',
    'heldBase',
    'releasedBase',
    'transactionCount',
    'type',
  ]);
  // Sessions are isolated: without (or with another) session scope the collection does not exist.
  assert.equal(await code(() => getCollectionView(db, s.collectionId, s.organizerId)), 'NOT_FOUND');
  const other = await createDemoSession(db, { label: 'B' });
  assert.equal(
    await code(() =>
      getCollectionView(db, s.collectionId, s.organizerId, { demoSessionId: other.sessionId }),
    ),
    'NOT_FOUND',
  );
  await db.close();
});

test('demo sessions are isolated and removable; a viewer currency change alters no obligation', async () => {
  const db = await fresh();
  const a = await createDemoSession(db, { label: 'A' });
  const b = await createDemoSession(db, { label: 'B' });
  await db.query(
    `insert into chain_events(network,event_id,collection_id,pot_address,name,token_contract_id,asset,amount,closed_at,is_synthetic)
    values ('testnet','late-A',$1,$2,'transfer',$3,$4,5000000,now(),true)`,
    [
      a.collectionId,
      `SYNTHETIC-POT-${a.sessionId}`,
      CIRCLE_TESTNET_USDC.contractId,
      sep11(CIRCLE_TESTNET_USDC),
    ],
  );
  assert.equal((await loadAccounting(db, a.collectionId)).transactionCount, 21);
  assert.equal((await loadAccounting(db, b.collectionId)).transactionCount, 20);
  assert.deepEqual(await listSessionCollections(db, a.sessionId), [a.collectionId]);
  const before = (await getCollection(db, a.collectionId)).amountBase;
  await setDisplayCurrency(db, a.organizerId, 'GBP');
  assert.equal((await getCollection(db, a.collectionId)).amountBase, before);
  await deleteDemoSession(db, a.sessionId);
  assert.deepEqual(await listSessionCollections(db, a.sessionId), []);
  assert.equal((await loadAccounting(db, b.collectionId)).transactionCount, 20); // B untouched
  assert.equal(
    Number(
      (
        await db.query<{ n: string }>(
          'select count(*)::int as n from users where demo_session_id = $1',
          [a.sessionId],
        )
      )[0]!.n,
    ),
    0,
  );
  await db.close();
});

test('member numbers: atomic under concurrency, unique, idempotent per user', async () => {
  const db = await fresh();
  const b = await base(db);
  const c = await draft(db, b);
  const users = await Promise.all(
    Array.from({ length: 25 }, (_, i) => createUser(db, { displayName: `U${i}` })),
  );
  const results = await Promise.all(
    users.map((u, i) => addMember(db, { collectionId: c, userId: u, displayName: `U${i}` })),
  );
  const numbers = results.map((r) => r.memberNumber).sort((x, y) => x - y);
  assert.deepEqual(
    numbers,
    Array.from({ length: 25 }, (_, i) => i + 1),
  );
  // The same user joining in parallel creates exactly one member and burns no extra number.
  const u = users[0]!;
  const again = await Promise.all(
    Array.from({ length: 5 }, () =>
      addMember(db, { collectionId: c, userId: u, displayName: 'U0' }),
    ),
  );
  // Joins ran concurrently (truly, on PostgreSQL), so U0's number is whichever it was given.
  assert.deepEqual([...new Set(again.map((r) => r.memberNumber))], [results[0]!.memberNumber]);
  assert.ok(again.every((r) => !r.created));
  const next = await addMember(db, { collectionId: c, userId: null, displayName: 'Walk-in' });
  assert.equal(next.memberNumber, 26);
  assert.ok(
    await rejects(
      () =>
        db.query(
          'insert into members(collection_id, member_number, display_name) values ($1,1,$2)',
          [c, 'dup'],
        ),
      /duplicate key/,
    ),
  );
  await db.close();
});

test('invitations: hashed at rest, single use under concurrency, expiring, organizer-only', async () => {
  const db = await fresh();
  const b = await base(db);
  const c = await draft(db, b);
  await freezeTerms(db, c, termsFor(), 'send_invitation', b.organizer);
  assert.equal(
    await code(() =>
      createInvitation(db, {
        collectionId: c,
        kind: 'member',
        createdBy: b.recipient,
        ttlSeconds: 3600,
      }),
    ),
    'FORBIDDEN',
  );
  assert.equal(
    await code(() =>
      createInvitation(db, {
        collectionId: c,
        kind: 'member',
        createdBy: b.organizer,
        ttlSeconds: 31 * 86_400,
      }),
    ),
    'INVITATION_INVALID',
  );
  const inv = await createInvitation(db, {
    collectionId: c,
    kind: 'recipient',
    createdBy: b.organizer,
    ttlSeconds: 3600,
  });
  const stored = await db.query<{ token_hash: string }>('select token_hash from invitations');
  assert.ok(
    stored.every((r) => r.token_hash !== inv.token && !JSON.stringify(r).includes(inv.token)),
  );
  const other = await createUser(db, { displayName: 'Other' });
  const tries = await Promise.allSettled([
    redeemInvitation(db, inv.token, b.recipient),
    redeemInvitation(db, inv.token, other),
  ]);
  assert.equal(tries.filter((t) => t.status === 'fulfilled').length, 1);
  assert.equal(
    (await getCollection(db, c)).recipientId,
    tries[0]!.status === 'fulfilled' ? b.recipient : other,
  );
  assert.equal(await code(() => redeemInvitation(db, inv.token, other)), 'INVITATION_INVALID');
  // Expiry and revocation.
  const m1 = await createInvitation(db, {
    collectionId: c,
    kind: 'member',
    createdBy: b.organizer,
    ttlSeconds: 60,
  });
  assert.equal(
    await code(() => redeemInvitation(db, m1.token, other, new Date(Date.now() + 3_600_000))),
    'INVITATION_EXPIRED',
  );
  const m2 = await createInvitation(db, {
    collectionId: c,
    kind: 'member',
    createdBy: b.organizer,
    ttlSeconds: 3600,
  });
  await revokeInvitation(db, m2.id, b.organizer);
  assert.equal(await code(() => redeemInvitation(db, m2.token, other)), 'INVITATION_INVALID');
  const m3 = await createInvitation(db, {
    collectionId: c,
    kind: 'member',
    createdBy: b.organizer,
    ttlSeconds: 3600,
  });
  const joined = await redeemInvitation(db, m3.token, other);
  assert.equal(joined.memberNumber, 1);
  assert.equal(await code(() => redeemInvitation(db, 'x'.repeat(43), other)), 'INVITATION_INVALID');
  await db.close();
});

test('indexer pages: dedupe, asset isolation, atomic with the cursor, monotonic cursor', async () => {
  const db = await fresh();
  const s = await createDemoSession(db, { label: 'idx' });
  // Re-point to a real-looking pot so commitEventPage resolves the collection.
  const pot = 'C' + 'P'.repeat(55);
  await db.query(`alter table collections disable trigger collections_guard`);
  await db.query('update collections set pot_address = $2, is_synthetic = true where id = $1', [
    s.collectionId,
    pot,
  ]);
  await db.query('update chain_events set pot_address = $2 where collection_id = $1', [
    s.collectionId,
    pot,
  ]);
  await db.query(`alter table collections enable trigger collections_guard`);
  const ev = (id: string, o: Partial<IndexedEvent> = {}): IndexedEvent => ({
    eventId: id,
    name: 'transfer',
    potAddress: pot,
    tokenContractId: CIRCLE_TESTNET_USDC.contractId,
    asset: sep11(CIRCLE_TESTNET_USDC),
    muxedId: 1n,
    amountBase: 5n,
    ledger: 100,
    txHash: H,
    closedAt: '2026-12-16T12:00:00Z',
    ...o,
  });
  const page = [
    ev('x1'),
    ev('x2', { muxedId: null }),
    ev('x3', { tokenContractId: 'CFOREIGN', asset: 'native', amountBase: 999n }),
  ];
  assert.deepEqual(
    await commitEventPage(db, {
      network: 'testnet',
      stream: 'pots',
      events: page,
      expectedPrevious: null,
      lastLedger: 100,
      lastEventId: 'x3',
    }),
    { inserted: 3, duplicates: 0, outcome: 'advanced', credited: 0 },
  );
  // Replaying the same page from the same starting point is a stale commit: refused, nothing stored.
  assert.equal(
    await code(() =>
      commitEventPage(db, {
        network: 'testnet',
        stream: 'pots',
        events: page,
        expectedPrevious: null,
        lastLedger: 100,
        lastEventId: 'x3',
      }),
    ),
    'CURSOR_CONFLICT',
  );
  // Re-reading the same events from the current checkpoint changes nothing and is harmless.
  assert.deepEqual(
    await commitEventPage(db, {
      network: 'testnet',
      stream: 'pots',
      events: page,
      expectedPrevious: { lastLedger: 100, lastEventId: 'x3' },
      lastLedger: 100,
      lastEventId: 'x3',
    }),
    { inserted: 0, duplicates: 3, outcome: 'unchanged', credited: 0 },
  );
  const a = await loadAccounting(db, s.collectionId);
  assert.equal(a.transactionCount, 22); // 20 fixture + x1 + x2; the foreign asset is not counted
  assert.equal(a.foreignAssets[0]?.rawAmount, 999n);
  assert.equal(a.unassigned.totalBase, 5n);
  assert.equal(
    await code(() =>
      commitEventPage(db, {
        network: 'testnet',
        stream: 'pots',
        events: [],
        expectedPrevious: { lastLedger: 100, lastEventId: 'x3' },
        lastLedger: 50,
        lastEventId: 'old',
      }),
    ),
    'CURSOR_CONFLICT',
  );
  assert.equal((await getCursor(db, 'testnet', 'pots'))?.lastLedger, 100); // never moves backwards
  // A failing page rolls back everything, including the cursor.
  const bad = [ev('y1'), ev('y2', { txHash: 'not-a-hash' })];
  assert.ok(
    await rejects(
      () =>
        commitEventPage(db, {
          network: 'testnet',
          stream: 'pots',
          events: bad,
          expectedPrevious: { lastLedger: 100, lastEventId: 'x3' },
          lastLedger: 200,
          lastEventId: 'y2',
        }),
      /check/,
    ),
  );
  assert.equal((await getCursor(db, 'testnet', 'pots'))?.lastLedger, 100);
  assert.equal(
    Number(
      (
        await db.query<{ n: string }>(
          `select count(*)::int as n from chain_events where event_id like 'y%'`,
        )
      )[0]!.n,
    ),
    0,
  );
  // Reconciliation records mismatch without altering projections.
  assert.equal(await recordReconciliation(db, s.collectionId, a.heldBase, a.heldBase), true);
  assert.equal(await recordReconciliation(db, s.collectionId, a.heldBase + 1n, a.heldBase), false);
  await db.close();
});

const mkReq = (
  db: Awaited<ReturnType<typeof fresh>>,
  actor: string,
  key = 'idem-key-0001',
  intent = '{"op":"create"}',
) =>
  createRequest(db, {
    actorUserId: actor,
    idempotencyKey: key,
    operation: 'factory.create',
    network: 'testnet',
    intent,
  });
const sign = async (db: Awaited<ReturnType<typeof fresh>>, id: string, maxTime = 1000) => {
  await applyEvent(db, id, { type: 'request_authorization' });
  await applyEvent(db, id, { type: 'signed', envelope: 'ENVELOPE-XDR', hash: H, maxTime, at: 500 });
};

test('transaction requests: idempotent, one submission under concurrency, envelope restricted', async () => {
  const db = await fresh();
  const b = await base(db);
  const [r1, r2] = await Promise.all([mkReq(db, b.organizer), mkReq(db, b.organizer)]);
  assert.equal(r1.request.id, r2.request.id);
  assert.equal([r1, r2].filter((r) => r.created).length, 1);
  assert.equal(
    await code(() => mkReq(db, b.organizer, 'idem-key-0001', '{"op":"other"}')),
    'IDEMPOTENCY_CONFLICT',
  );
  assert.notEqual((await mkReq(db, b.recipient)).request.id, r1.request.id); // keys are per actor
  const id = r1.request.id;
  await sign(db, id);
  assert.equal((await getRequest(db, id)).envelope, null); // customer reads never carry it
  assert.equal((await getRequestForSubmission(db, id)).envelope, 'ENVELOPE-XDR');
  const starts = await Promise.allSettled(
    Array.from({ length: 6 }, () => applyEvent(db, id, { type: 'send_started' })),
  );
  assert.equal(
    starts.filter((s) => s.status === 'fulfilled').length,
    1,
    'exactly one worker may submit',
  );
  assert.ok(
    starts
      .filter((s) => s.status === 'rejected')
      .every((s) => (s as PromiseRejectedResult).reason.code === 'TRANSACTION_STATE'),
  );
  assert.equal(
    await code(() =>
      applyEvent(db, id, { type: 'signed', envelope: 'X', hash: 'bad', maxTime: 1, at: 1 }),
    ),
    'TRANSACTION_STATE',
  );
  // An invalid hash never reaches the table.
  assert.ok(
    await rejects(
      () => db.query(`update transaction_requests set tx_hash = '192,175,1' where id = $1`, [id]),
      /hash64/,
    ),
  );
  await db.close();
});

test('uncertain submissions: reconciled by hash, never replaced early, stale error cleared, history kept', async () => {
  const db = await fresh();
  const b = await base(db);
  const id = (await mkReq(db, b.organizer)).request.id;
  await sign(db, id);
  await applyEvent(db, id, { type: 'send_started' });
  await applyEvent(db, id, { type: 'send_accepted' });
  const u = await applyEvent(db, id, {
    type: 'poll_timeout',
    error: 'not confirmed after 40 polls',
  });
  assert.equal(u.status, 'uncertain');
  // Unavailable RPC is not evidence of failure; the request stays uncertain.
  assert.equal(
    (await reconcileRequest(db, id, { kind: 'rpc_unavailable', error: 'down' })).request.status,
    'uncertain',
  );
  // Not found inside the time bound: resend only the identical envelope, once recorded.
  const within = await reconcileRequest(db, id, {
    kind: 'not_found',
    oldestLedgerCloseTime: 1,
    observedAt: 900,
    latestLedgerCloseTime: 900,
  });
  assert.equal(within.action, 'resend_identical');
  const resent = await markResend(db, id);
  assert.deepEqual(
    [resent.sends, (await getRequestForSubmission(db, id)).envelope, resent.hash],
    [2, 'ENVELOPE-XDR', H],
  );
  await applyEvent(db, id, { type: 'poll_timeout', error: 'still unknown' });
  // The first attempt did land: confirmed with exact ledger, fee and hash; no active error.
  const done = await reconcileRequest(db, id, {
    kind: 'found',
    success: true,
    ledger: 6_300_000,
    feeCharged: 12_345n,
  });
  const final = done.request;
  assert.deepEqual(
    [final.status, final.error, final.ledger, final.feeCharged, final.hash],
    ['confirmed', null, 6_300_000, 12_345n, H],
  );
  assert.ok(final.errorHistory.length >= 2 && final.errorHistory[0]!.includes('40 polls'));
  assert.equal((await getRequestForSubmission(db, id)).envelope, null); // no longer needed
  const h = await history(db, id);
  assert.equal(h.at(-1)?.to_status, 'confirmed');
  assert.ok(h.some((e) => e.to_status === 'uncertain'));
  // The database refuses a confirmed row with an active error.
  assert.ok(
    await rejects(
      () => db.query(`update transaction_requests set error = 'stale' where id = $1`, [id]),
      /check/,
    ),
  );
  assert.equal(await code(() => applyEvent(db, id, { type: 'cancel' })), 'TRANSACTION_STATE');
  await db.close();
});

test('an uncertain request survives a restart and is the first thing recovery looks at', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'keo-restart-'));
  try {
    let db = await openPglite(dir);
    await migrate(db);
    const b = await base(db);
    const id = (await mkReq(db, b.organizer)).request.id;
    await sign(db, id);
    await applyEvent(db, id, { type: 'send_started' });
    await applyEvent(db, id, { type: 'send_unknown', error: 'timeout' });
    const col = await draft(db, b, { title: 'Persisted' });
    await db.close();
    db = await openPglite(dir);
    assert.deepEqual(await migrate(db), []);
    const pending = await listUnsettled(db);
    assert.deepEqual(
      pending.map((p) => [p.id, p.status, p.hash]),
      [[id, 'uncertain', H]],
    );
    assert.equal(
      await code(() => applyEvent(db, id, { type: 'send_started' })),
      'TRANSACTION_STATE',
    ); // no duplicate after restart
    assert.equal((await getRequestForSubmission(db, id)).envelope, 'ENVELOPE-XDR');
    assert.equal((await getCollection(db, col)).title, 'Persisted');
    await db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('treasury grants: atomic reservation, one per wallet, limits, floor, no early release', async () => {
  const db = await fresh();
  const b = await base(db);
  const T = await createTreasury(db, {
    assetId: b.assetId,
    address: 'G' + 'T'.repeat(55),
    observedBase: 1000n,
    floorBase: 200n,
    perWalletBase: 100n,
  });
  const w = (c: string) => 'C' + c.repeat(55);
  const first = await Promise.allSettled([
    reserveGrant(db, T, w('A'), 100n),
    reserveGrant(db, T, w('A'), 100n),
  ]);
  assert.equal(first.filter((r) => r.status === 'fulfilled').length, 1, 'one grant per wallet');
  assert.equal(await code(() => reserveGrant(db, T, w('B'), 101n)), 'GRANT_REFUSED'); // per-wallet limit
  // 800 above the floor: eight concurrent reservations fit only 7 more (100 already committed).
  const many = await Promise.allSettled(
    ['B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'].map((c) => reserveGrant(db, T, w(c), 100n)),
  );
  assert.equal(many.filter((r) => r.status === 'fulfilled').length, 7);
  assert.equal((await getTreasury(db, T)).committedBase, 800n);
  assert.equal(await code(() => reserveGrant(db, T, w('K'), 1n)), 'GRANT_REFUSED'); // floor reached
  // An uncertain linked transaction never frees the slot.
  const [gA] = await db.query<{ id: string }>(
    `select id from treasury_grants where wallet_address = $1`,
    [w('A')],
  );
  const req = (
    await createRequest(db, {
      actorUserId: b.organizer,
      idempotencyKey: 'grant-tx-0001',
      operation: 'grant.send',
      network: 'testnet',
      intent: JSON.stringify({ amount: '100', wallet: w('A') }),
      assetId: b.assetId,
      amountBase: 100n,
    })
  ).request.id;
  await sign(db, req);
  await applyEvent(db, req, { type: 'send_started' });
  await applyEvent(db, req, { type: 'send_unknown', error: 'timeout' });
  await attachRequest(db, gA!.id, req);
  assert.equal(await code(() => settleGrant(db, gA!.id, 'failed')), 'TRANSACTION_UNCERTAIN');
  assert.equal(await code(() => reserveGrant(db, T, w('A'), 100n)), 'GRANT_REFUSED');
  // Provably expired: the reservation is released and the wallet may be granted again.
  await reconcileRequest(db, req, {
    kind: 'not_found',
    oldestLedgerCloseTime: 1,
    observedAt: 5000,
    latestLedgerCloseTime: 5000,
  });
  await settleGrant(db, gA!.id, 'failed');
  assert.equal((await getTreasury(db, T)).committedBase, 700n);
  await reserveGrant(db, T, w('A'), 100n);
  // A new chain reading resets the base; reservations in flight stay committed.
  await recordObservation(db, T, 900n, new Date());
  assert.equal((await getTreasury(db, T)).committedBase, 800n);
  await db.close();
});
