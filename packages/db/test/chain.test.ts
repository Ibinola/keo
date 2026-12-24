// Prompt 15, migration 0007: chain evidence rules in the database. Wallets, offers, acceptances,
// activation and treasury grants can reach their confirmed states only with their own confirmed
// transaction evidence, on INSERT as well as UPDATE; check codes are hashed and attempt-limited;
// recipient invitations bind only on explicit action and support decline and replacement.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import {
  CIRCLE_TESTNET_USDC,
  demoRate,
  randomHex32,
  WEDDING_CAPTURED_AT,
} from '@keo/shared/server';
import {
  acceptanceForOffer,
  attachRequest,
  createAccountDraft,
  createAccountWithCredential,
  createOffer,
  createRequest,
  createTreasury,
  ensureAsset,
  FACTORY_CONTRACT,
  getAccountWallet,
  getChainCollection,
  inviteRecipient,
  latestRecipientInvitation,
  issueCheckCode,
  latestGrantOf,
  lockAccountDraft,
  markWalletDeployed,
  POT_WASM_HASH,
  readRecipientInvitation,
  recordAcceptanceAttempt,
  releaseRecipient,
  reserveGrant,
  respondToRecipientInvitation,
  setAcceptanceStatus,
  settleGrant,
  transitionCollection,
  verifyCheckCode,
  type Db,
  type LockInput,
} from '../src/index';
import { code, confirmedRequest, fresh, rejects } from './helpers';

const b64 = () => randomBytes(32).toString('base64url');
const hex = () => randomBytes(32).toString('hex');
const C = (ch: string) => `C${ch.repeat(55)}`;

async function account(db: Db, name: string): Promise<string> {
  return (
    await createAccountWithCredential(db, {
      displayName: name,
      userHandle: b64(),
      rpId: 'localhost',
      credential: {
        credentialId: b64(),
        publicKeyHex: 'a5010203',
        signCount: 0,
        transports: ['internal'],
        deviceType: 'multiDevice',
        backedUp: true,
      },
    })
  ).accountId;
}

async function deployWallet(db: Db, userId: string, address: string) {
  const w = (await getAccountWallet(db, userId))!;
  const req = await confirmedRequest(db, {
    actor: userId,
    operation: 'wallet.deploy',
    hash: hex(),
    intent: { address },
  });
  await markWalletDeployed(db, w.id, { address, requestId: req, wasmHash: 'c5'.repeat(32) });
  return address;
}

let seq = 0;
function lockInput(ownerId: string, over: Partial<LockInput> = {}): LockInput {
  const draftId = `draft${String(++seq).padStart(4, '0')}`;
  return {
    ownerId,
    draftId,
    expectedRevision: 1,
    title: 'Wedding',
    type: 'minimum',
    asset: CIRCLE_TESTNET_USDC,
    factory: { contractId: FACTORY_CONTRACT, potWasmHash: POT_WASM_HASH },
    amountBase: 12_500_000n,
    goalBase: null,
    expectedMembers: 20,
    deadlineUnix: 1_900_000_000,
    enteredMinor: 200_000n,
    enteredCurrency: 'NGN',
    rate: demoRate('NGN', WEDDING_CAPTURED_AT),
    salt: randomHex32(),
    blinding: randomHex32(),
    publicCode: `code${String(seq).padStart(8, '0')}`,
    lockedBody: (termsHash, collectionId) => ({ v: 1, id: draftId, termsHash, collectionId }),
    ...over,
  };
}
async function locked(db: Db, owner: string, over: Partial<LockInput> = {}) {
  const input = lockInput(owner, over);
  await createAccountDraft(db, owner, input.draftId, { v: 1, id: input.draftId, state: 'draft' });
  return (await lockAccountDraft(db, input)).collectionId;
}

test('wallets: deployed only with their own confirmed deployment; then immutable', async () => {
  const db = await fresh();
  const a = await account(db, 'Ada');
  const b = await account(db, 'Bola');
  const w = (await getAccountWallet(db, a))!;
  assert.equal(w.status, 'pending');
  assert.equal(w.address, null);
  // No evidence, someone else's request, or another address: refused by the database.
  assert.ok(
    await rejects(
      () =>
        db.query(`update wallets set status = 'deployed', address = $2 where id = $1`, [
          w.id,
          C('A'),
        ]),
      /verified deployment evidence/,
    ),
  );
  const theirs = await confirmedRequest(db, {
    actor: b,
    operation: 'wallet.deploy',
    hash: hex(),
    intent: { address: C('A') },
  });
  assert.ok(
    await rejects(
      () =>
        markWalletDeployed(db, w.id, {
          address: C('A'),
          requestId: theirs,
          wasmHash: 'c5'.repeat(32),
        }),
      /own confirmed deployment/,
    ),
  );
  const mine = await confirmedRequest(db, {
    actor: a,
    operation: 'wallet.deploy',
    hash: hex(),
    intent: { address: C('B') },
  });
  assert.ok(
    await rejects(
      () =>
        markWalletDeployed(db, w.id, {
          address: C('A'),
          requestId: mine,
          wasmHash: 'c5'.repeat(32),
        }),
      /own confirmed deployment/,
    ),
  );
  await markWalletDeployed(db, w.id, {
    address: C('B'),
    requestId: mine,
    wasmHash: 'c5'.repeat(32),
  });
  assert.equal((await getAccountWallet(db, a))!.address, C('B'));
  await markWalletDeployed(db, w.id, {
    address: C('B'),
    requestId: mine,
    wasmHash: 'c5'.repeat(32),
  }); // idempotent
  assert.ok(
    await rejects(
      () => db.query(`update wallets set address = $2 where id = $1`, [w.id, C('D')]),
      /cannot change/,
    ),
  );
});

test('invitations: explicit bind or decline, single use, replacement and release', async () => {
  const db = await fresh();
  const org = await account(db, 'Dorcas');
  const rec = await account(db, 'Nafiu');
  const other = await account(db, 'Someone');
  const id = await locked(db, org);
  assert.equal(
    await code(() => inviteRecipient(db, { collectionId: id, organizerId: rec, ttlSeconds: 3600 })),
    'NOT_FOUND',
  );
  const first = await inviteRecipient(db, { collectionId: id, organizerId: org, ttlSeconds: 3600 });
  // Reading binds nobody; the organizer cannot take the recipient role.
  assert.equal((await readRecipientInvitation(db, first.token, rec)).status, 'open');
  assert.equal((await getChainCollection(db, id)).recipientId, null);
  assert.equal(
    await code(() =>
      respondToRecipientInvitation(db, { token: first.token, accountId: org, decision: 'bind' }),
    ),
    'INVITATION_INVALID',
  );
  // Replacement revokes the first link.
  const second = await inviteRecipient(db, {
    collectionId: id,
    organizerId: org,
    ttlSeconds: 3600,
  });
  assert.equal((await readRecipientInvitation(db, first.token, rec)).status, 'revoked');
  assert.equal(
    await code(() =>
      respondToRecipientInvitation(db, { token: first.token, accountId: rec, decision: 'bind' }),
    ),
    'INVITATION_INVALID',
  );
  // Decline uses the link and binds nobody.
  await respondToRecipientInvitation(db, {
    token: second.token,
    accountId: other,
    decision: 'decline',
  });
  assert.equal((await readRecipientInvitation(db, second.token, other)).status, 'declined');
  assert.equal((await getChainCollection(db, id)).recipientId, null);
  // A fresh link, two concurrent binds: exactly one wins.
  const third = await inviteRecipient(db, { collectionId: id, organizerId: org, ttlSeconds: 3600 });
  const results = await Promise.all([
    code(() =>
      respondToRecipientInvitation(db, { token: third.token, accountId: rec, decision: 'bind' }),
    ),
    code(() =>
      respondToRecipientInvitation(db, { token: third.token, accountId: other, decision: 'bind' }),
    ),
  ]);
  assert.deepEqual(results.filter((r) => r === null).length, 1);
  const bound = (await getChainCollection(db, id)).recipientId;
  assert.ok(bound === rec || bound === other);
  // The bound recipient can step back before approving; the organizer invites again.
  await releaseRecipient(db, { collectionId: id, accountId: bound! });
  assert.equal((await getChainCollection(db, id)).recipientId, null);
  const expired = await inviteRecipient(db, { collectionId: id, organizerId: org, ttlSeconds: 1 });
  assert.equal(
    await code(() =>
      respondToRecipientInvitation(
        db,
        { token: expired.token, accountId: rec, decision: 'bind' },
        new Date(Date.now() + 5000),
      ),
    ),
    'INVITATION_EXPIRED',
  );
  assert.equal(await code(() => readRecipientInvitation(db, 'x'.repeat(43), rec)), 'NOT_FOUND');
});

test('an invitation never outlives the closing date, including links made before that rule (F10)', async () => {
  const db = await fresh();
  const org = await account(db, 'Dorcas');
  const rec = await account(db, 'Nafiu');
  const id = await locked(db, org);
  const { deadlineUnix } = await getChainCollection(db, id);
  const closes = deadlineUnix * 1000;
  const invite = (now?: Date) =>
    inviteRecipient(db, { collectionId: id, organizerId: org, ttlSeconds: 7 * 86_400 }, now);
  const { token, expiresAt } = await invite();
  assert.ok(expiresAt.getTime() < closes, 'far from closing, the seven days decide');
  const answer = (now: Date) =>
    code(() => respondToRecipientInvitation(db, { token, accountId: rec, decision: 'bind' }, now));
  // A link whose seven days run past the closing date, whether made before or after this rule.
  await db.query('alter table invitations drop constraint invitations_check');
  await db.query(
    `update invitations set expires_at = to_timestamp($2) + interval '6 days' where collection_id = $1`,
    [id, deadlineUnix],
  );
  const shown = await readRecipientInvitation(db, token, rec, new Date(closes - 1000));
  assert.deepEqual([shown.status, Date.parse(shown.expiresAt)], ['open', closes]);
  assert.equal(Date.parse((await latestRecipientInvitation(db, id))!.expiresAt), closes);
  assert.equal((await readRecipientInvitation(db, token, rec, new Date(closes))).status, 'expired');
  assert.equal(await answer(new Date(closes)), 'DEADLINE_PASSED');
  assert.equal((await getChainCollection(db, id)).recipientId, null);
  // No new link either, and the refusal leaves the old one as it was.
  assert.equal(await code(() => invite(new Date(closes))), 'DEADLINE_PASSED');
  assert.equal(await answer(new Date(closes - 1000)), null);
});

test('offers and acceptances: match the terms and verified wallets; confirmed only by own transaction', async () => {
  const db = await fresh();
  const org = await account(db, 'Dorcas');
  const rec = await account(db, 'Nafiu');
  const id = await locked(db, org);
  const inv = await inviteRecipient(db, { collectionId: id, organizerId: org, ttlSeconds: 3600 });
  await respondToRecipientInvitation(db, { token: inv.token, accountId: rec, decision: 'bind' });
  const c = await getChainCollection(db, id);
  const offer = {
    collectionId: id,
    recipientId: rec,
    organizer: C('O'),
    recipient: C('R'),
    token: CIRCLE_TESTNET_USDC.contractId,
    deadline: BigInt(c.deadlineUnix),
    termsHash: c.termsHash!,
    salt: c.salt!,
    expiresAt: 1_850_000_000n,
    digest: hex(),
  };
  // Wallets not deployed yet: the database refuses the offer.
  assert.ok(await rejects(() => createOffer(db, offer), /verified wallets/));
  await deployWallet(db, org, C('O'));
  await deployWallet(db, rec, C('R'));
  for (const bad of [
    { termsHash: hex() },
    { salt: hex() },
    { deadline: 5n },
    { token: C('T') },
    { recipient: C('X') },
  ])
    assert.ok(await rejects(() => createOffer(db, { ...offer, ...bad }), /must match/));
  const o = await createOffer(db, offer);
  assert.ok(await rejects(() => createOffer(db, { ...offer, digest: hex() }), /unique|duplicate/)); // one live offer
  assert.ok(
    await rejects(
      () => db.query('update collection_offers set expires_at_unix = 1 where id = $1', [o.id]),
      /cannot change/,
    ),
  );
  // Acceptance confirmed only with its own confirmed factory.accept for this offer.
  const { request } = await createRequest(db, {
    actorUserId: rec,
    idempotencyKey: 'accept-0001',
    operation: 'factory.accept',
    network: 'testnet',
    intent: JSON.stringify({ digest: o.digest }),
    collectionId: id,
    offerDigest: o.digest,
  });
  const acc = await recordAcceptanceAttempt(db, { offer: o, requestId: request.id });
  assert.ok(
    await rejects(() => setAcceptanceStatus(db, acc.id, 'confirmed'), /own confirmed transaction/),
  );
  const ok = await confirmedRequest(db, {
    actor: rec,
    operation: 'factory.accept',
    hash: hex(),
    collectionId: id,
    offerDigest: o.digest,
  });
  await db
    .query('update recipient_acceptances set accept_request_id = null where id = $1', [acc.id])
    .catch(() => {});
  const fresh2 = await db.query<{ id: string }>(
    `insert into recipient_acceptances(collection_id, recipient_id, offer_id, offer_digest, accept_request_id, expires_at, status)
     values ($1,$2,$3,$4,$5, now() + interval '1 day', 'pending') on conflict do nothing returning id`,
    [id, rec, o.id, hex(), ok],
  );
  assert.equal(fresh2.length, 1);
  assert.ok(
    await rejects(
      () => setAcceptanceStatus(db, fresh2[0]!.id, 'confirmed'),
      /own confirmed transaction/,
    ),
  ); // other digest
  // Inserting directly as confirmed without matching evidence is refused too.
  assert.ok(
    await rejects(
      () =>
        db.query(
          `insert into recipient_acceptances(collection_id, recipient_id, offer_digest, expires_at, status)
           values ($1,$2,$3, now() + interval '1 day', 'confirmed')`,
          [id, rec, hex()],
        ),
      /own confirmed transaction/,
    ),
  );
});

test('check codes: hashed, replaced on reissue, five wrong attempts lock', async () => {
  const db = await fresh();
  const org = await account(db, 'Dorcas');
  const rec = await account(db, 'Nafiu');
  const id = await locked(db, org);
  const inv = await inviteRecipient(db, { collectionId: id, organizerId: org, ttlSeconds: 3600 });
  await respondToRecipientInvitation(db, { token: inv.token, accountId: rec, decision: 'bind' });
  await deployWallet(db, org, C('O'));
  await deployWallet(db, rec, C('R'));
  const c = await getChainCollection(db, id);
  const o = await createOffer(db, {
    collectionId: id,
    recipientId: rec,
    organizer: C('O'),
    recipient: C('R'),
    token: c.token,
    deadline: BigInt(c.deadlineUnix),
    termsHash: c.termsHash!,
    salt: c.salt!,
    expiresAt: 1_850_000_000n,
    digest: hex(),
  });
  const req = await confirmedRequest(db, {
    actor: rec,
    operation: 'factory.accept',
    hash: hex(),
    collectionId: id,
    offerDigest: o.digest,
  });
  const acc = await recordAcceptanceAttempt(db, { offer: o, requestId: req });
  assert.equal(
    await code(() =>
      issueCheckCode(db, { acceptanceId: acc.id, recipientId: rec, code: '123456' }),
    ),
    'INVALID_TRANSITION',
  ); // not confirmed yet
  await setAcceptanceStatus(db, acc.id, 'confirmed');
  assert.equal(
    await code(() =>
      issueCheckCode(db, { acceptanceId: acc.id, recipientId: org, code: '123456' }),
    ),
    'INVALID_TRANSITION',
  ); // only the recipient
  await issueCheckCode(db, { acceptanceId: acc.id, recipientId: rec, code: '123456' });
  await issueCheckCode(db, { acceptanceId: acc.id, recipientId: rec, code: '654321' }); // replaces
  const stored = await db.query<{ h: string }>(
    'select check_code_hash as h from recipient_acceptances where id = $1',
    [acc.id],
  );
  assert.notEqual(stored[0]!.h, '654321');
  assert.equal(
    await code(() => verifyCheckCode(db, { acceptanceId: acc.id, code: '123456' })),
    'CHECK_CODE_INVALID',
  );
  await verifyCheckCode(db, { acceptanceId: acc.id, code: '654321' });
  assert.equal((await acceptanceForOffer(db, o.digest))!.codeVerified, true);
  await verifyCheckCode(db, { acceptanceId: acc.id, code: '000000' }); // already verified: no-op

  // A second acceptance locks after five wrong attempts, even if the right code follows.
  const db2 = await fresh();
  const org2 = await account(db2, 'A');
  const rec2 = await account(db2, 'B');
  const id2 = await locked(db2, org2);
  const inv2 = await inviteRecipient(db2, {
    collectionId: id2,
    organizerId: org2,
    ttlSeconds: 3600,
  });
  await respondToRecipientInvitation(db2, { token: inv2.token, accountId: rec2, decision: 'bind' });
  await deployWallet(db2, org2, C('O'));
  await deployWallet(db2, rec2, C('R'));
  const c2 = await getChainCollection(db2, id2);
  const o2 = await createOffer(db2, {
    collectionId: id2,
    recipientId: rec2,
    organizer: C('O'),
    recipient: C('R'),
    token: c2.token,
    deadline: BigInt(c2.deadlineUnix),
    termsHash: c2.termsHash!,
    salt: c2.salt!,
    expiresAt: 1_850_000_000n,
    digest: hex(),
  });
  const r2 = await confirmedRequest(db2, {
    actor: rec2,
    operation: 'factory.accept',
    hash: hex(),
    collectionId: id2,
    offerDigest: o2.digest,
  });
  const a2 = await recordAcceptanceAttempt(db2, { offer: o2, requestId: r2 });
  await setAcceptanceStatus(db2, a2.id, 'confirmed');
  await issueCheckCode(db2, { acceptanceId: a2.id, recipientId: rec2, code: '111111' });
  const codes = [];
  for (let i = 0; i < 5; i++)
    codes.push(await code(() => verifyCheckCode(db2, { acceptanceId: a2.id, code: '999999' })));
  assert.deepEqual(codes, [...Array(4).fill('CHECK_CODE_INVALID'), 'CHECK_CODE_LOCKED']);
  assert.equal(
    await code(() => verifyCheckCode(db2, { acceptanceId: a2.id, code: '111111' })),
    'CHECK_CODE_LOCKED',
  );
});

test('self-collection: recipient is the organizer, no invitation, terms frozen in draft', async () => {
  const db = await fresh();
  const me = await account(db, 'Ada');
  const id = await locked(db, me, { selfCollection: true });
  const c = await getChainCollection(db, id);
  assert.equal(c.isSelf, true);
  assert.equal(c.state, 'draft');
  assert.ok(c.termsHash);
  assert.equal(
    await code(() => inviteRecipient(db, { collectionId: id, organizerId: me, ttlSeconds: 60 })),
    'INVALID_TRANSITION',
  );
  assert.equal(
    await transitionCollection(db, id, { type: 'submit_acceptance' }),
    'acceptance_pending',
  );
});

test('treasury grants: INSERT and UPDATE need matching confirmed evidence; D19 limits are atomic', async () => {
  const db = await fresh();
  const user = await account(db, 'Ada');
  const user2 = await account(db, 'Bola');
  const assetId = await ensureAsset(db, CIRCLE_TESTNET_USDC, 'circle-usdc');
  const treasury = await createTreasury(db, {
    assetId,
    address: `G${'A'.repeat(55)}`,
    observedBase: 1_000_000_000n,
    floorBase: 200_000_000n,
    perWalletBase: 50_000_000n,
  });
  const wallet = C('W');
  const confirmed = await confirmedRequest(db, {
    actor: user,
    operation: 'grant.send',
    hash: hex(),
    intent: { amount: '50000000', wallet },
    assetId,
    amountBase: 50_000_000n,
  });
  // A grant can never be inserted confirmed, submitted or linked: not even with real evidence.
  for (const [status, link] of [
    ['confirmed', confirmed],
    ['submitted', confirmed],
    ['uncertain', confirmed],
    ['confirmed', null],
  ] as const)
    assert.ok(
      await rejects(
        () =>
          db.query(
            `insert into treasury_grants(treasury_id, wallet_address, amount_base, status, transaction_request_id)
             values ($1,$2,50000000,$3,$4)`,
            [treasury, wallet, status, link],
          ),
        /starts reserved|needs a linked|does not belong|confirmed only/,
      ),
      `${status} ${link}`,
    );
  // A reserved grant may be inserted linked only to its own request (amount, wallet, asset).
  assert.ok(
    await rejects(
      () =>
        db.query(
          `insert into treasury_grants(treasury_id, wallet_address, amount_base, transaction_request_id)
           values ($1,$2,40000000,$3)`,
          [treasury, wallet, confirmed],
        ),
      /does not belong/,
    ),
  );
  // Reserve, link the grant's own request, confirm.
  const limits = (u: string, client = 'a'.repeat(64)) => ({
    userId: u,
    clientKeyHash: client,
    perClientPerDay: 3,
    perDay: 40,
  });
  const g = await reserveGrant(db, treasury, wallet, 50_000_000n, limits(user));
  assert.equal(
    await code(() => reserveGrant(db, treasury, C('V'), 50_000_000n, limits(user))),
    'GRANT_REFUSED',
  ); // per account
  assert.equal(
    await code(() => reserveGrant(db, treasury, wallet, 50_000_000n, limits(user2))),
    'GRANT_REFUSED',
  ); // per wallet
  await attachRequest(db, g, confirmed);
  await settleGrant(db, g, 'confirmed');
  assert.equal((await latestGrantOf(db, user))!.status, 'confirmed');
  // Per-client daily limit (3) and exact units: 2 more from the same connection, the 4th refused.
  const others = await Promise.all([account(db, 'c1'), account(db, 'c2'), account(db, 'c3')]);
  assert.equal(
    await code(() => reserveGrant(db, treasury, C('X'), 50_000_000n, limits(others[0]!))),
    null,
  );
  assert.equal(
    await code(() => reserveGrant(db, treasury, C('Y'), 50_000_000n, limits(others[1]!))),
    null,
  );
  assert.equal(
    await code(() => reserveGrant(db, treasury, C('Z'), 50_000_000n, limits(others[2]!))),
    'GRANT_REFUSED',
  );
  assert.equal(
    await code(() =>
      reserveGrant(db, treasury, C('Z'), 50_000_001n, limits(others[2]!, 'b'.repeat(64))),
    ),
    'GRANT_REFUSED',
  ); // above 5 USDC
  // Floor with pending reservations: 1000 - 3 x 50 committed, 200 floor; concurrent requests from
  // fresh connections never overspend.
  const many = await Promise.all(
    Array.from({ length: 20 }, async (_, i) => {
      const u = await account(db, `p${i}`);
      return code(() =>
        reserveGrant(db, treasury, C(String.fromCharCode(65 + i)), 50_000_000n, limits(u, hex())),
      );
    }),
  );
  const t = await db.query<{ c: string; o: string; f: string }>(
    'select committed_base::text as c, observed_base::text as o, floor_base::text as f from treasury_accounts where id = $1',
    [treasury],
  );
  assert.ok(BigInt(t[0]!.o) - BigInt(t[0]!.c) >= BigInt(t[0]!.f));
  assert.ok(many.includes('GRANT_REFUSED'));
});

test('migration 0007: upgrades a Prompt 14 database in place; a mislinked grant stops it unchanged', async () => {
  const { loadMigrations, migrate, openTestDatabase } = await import('../src/index');
  const all = loadMigrations();
  const upTo6 = all.filter((m) => m.name <= '0006_accounts.sql');
  // Existing data survives: an account with a pending wallet and a locked collection.
  const db = await openTestDatabase();
  await migrate(db, upTo6);
  const a = await account(db, 'Ada');
  const id = await locked(db, a);
  assert.deepEqual(await migrate(db, all), [
    '0007_chain.sql',
    '0008_contributions.sql',
    '0009_coordination.sql',
    '0010_archives.sql',
    '0011_approval_retry.sql',
    '0012_contribution_pauses.sql',
    '0013_fx_snapshots.sql',
  ]);
  assert.equal((await getAccountWallet(db, a))!.status, 'pending');
  assert.equal((await getChainCollection(db, id)).state, 'invitation_pending');
  assert.deepEqual(await migrate(db, all), []);

  // Under 0006 a grant could be INSERTED already linked to another operation's request (the
  // guard ran on UPDATE only). Such data stops 0007 and nothing is changed.
  const old = await openTestDatabase();
  await migrate(old, upTo6);
  const u = await account(old, 'Bola');
  const assetId = await ensureAsset(old, CIRCLE_TESTNET_USDC, 'circle-usdc');
  const t = await createTreasury(old, {
    assetId,
    address: `G${'B'.repeat(55)}`,
    observedBase: 1n,
    floorBase: 0n,
    perWalletBase: 1n,
  });
  const { request } = await createRequest(old, {
    actorUserId: u,
    idempotencyKey: 'not-a-grant',
    operation: 'factory.accept',
    network: 'testnet',
    intent: JSON.stringify({ x: 1 }),
  });
  await old.query(
    `insert into treasury_grants(treasury_id, wallet_address, amount_base, transaction_request_id) values ($1,$2,1,$3)`,
    [t, C('Q'), request.id],
  );
  assert.ok(await rejects(() => migrate(old, all), /migration 0007 stopped/));
  assert.equal(
    (await old.query(`select 1 from keo_migrations where name = '0007_chain.sql'`)).length,
    0,
  );
  assert.equal((await old.query('select 1 from treasury_grants')).length, 1);
});
