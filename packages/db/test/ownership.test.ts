// Prompt 14: accounts, account drafts, collection ownership, multi-role membership and access.
// Test-local fixtures only: activation here uses a made-up pot address and transaction hash in a
// throwaway database to reach the `active` state; they are not Testnet evidence.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import {
  CIRCLE_TESTNET_USDC,
  demoRate,
  randomHex32,
  sep11,
  WEDDING_CAPTURED_AT,
} from '@keo/shared/server';
import {
  createAccountDraft,
  createAccountWithCredential,
  createInvitation,
  redeemInvitation,
  deleteAccountDraft,
  FACTORY_CONTRACT,
  getAccountCollection,
  getAccountDraft,
  getCollectionByCode,
  getVerifiedTerms,
  listAccountActivity,
  joinCollection,
  listAccountCollections,
  listAccountDrafts,
  loadMigrations,
  lockAccountDraft,
  migrate,
  openPglite,
  openTestDatabase,
  POT_WASM_HASH,
  saveAccountDraft,
  setRecipient,
  transitionCollection,
  type Db,
  type LockInput,
} from '../src/index';
import { code, confirmedCreate, fresh } from './helpers';

const b64 = () => randomBytes(32).toString('base64url');

async function account(db: Db, name: string): Promise<string> {
  const r = await createAccountWithCredential(db, {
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
  });
  return r.accountId;
}

const body = (id: string) => ({ v: 1, id, state: 'draft', step: 1, input: { title: 'x' } });
let codeSeq = 0;
const publicCode = () => `code${String(++codeSeq).padStart(8, '0')}`;

function lockInput(
  ownerId: string,
  draftId: string,
  rev = 1,
  over: Partial<LockInput> = {},
): LockInput {
  return {
    ownerId,
    draftId,
    expectedRevision: rev,
    title: "Nafiu's wedding",
    type: 'minimum',
    asset: CIRCLE_TESTNET_USDC,
    factory: { contractId: FACTORY_CONTRACT, potWasmHash: POT_WASM_HASH },
    amountBase: 12_500_000n,
    goalBase: null,
    expectedMembers: 20,
    deadlineUnix: 1_800_000_000,
    enteredMinor: 200_000n,
    enteredCurrency: 'NGN',
    rate: demoRate('NGN', WEDDING_CAPTURED_AT),
    salt: randomHex32(),
    blinding: randomHex32(),
    publicCode: publicCode(),
    lockedBody: (termsHash, collectionId) => ({
      ...body(draftId),
      state: 'invitation_pending',
      termsHash,
      collectionId,
    }),
    ...over,
  };
}

const POT = `C${'A'.repeat(55)}`;
const TX = 'ab'.repeat(32);

/** Organizer Dorcas, recipient Nafiu: a locked collection taken to `active` (test fixture). */
async function activeWedding(db: Db) {
  const dorcas = await account(db, 'Dorcas');
  const nafiu = await account(db, 'Nafiu');
  await createAccountDraft(db, dorcas, 'wedding1', body('wedding1'));
  const lock = await lockAccountDraft(db, lockInput(dorcas, 'wedding1'));
  // The existing invitation path binds the recipient account once (test fixture for D23 step one).
  const inv = await createInvitation(db, {
    collectionId: lock.collectionId,
    kind: 'recipient',
    createdBy: dorcas,
    ttlSeconds: 86_400,
  });
  await redeemInvitation(db, inv.token, nafiu);
  for (const type of ['submit_acceptance', 'acceptance_confirmed', 'submit_activation'] as const)
    await transitionCollection(db, lock.collectionId, { type });
  await confirmedCreate(db, lock.collectionId, dorcas, TX);
  await transitionCollection(
    db,
    lock.collectionId,
    { type: 'activation_confirmed' },
    { potAddress: POT, createdTxHash: TX },
  );
  return { dorcas, nafiu, id: lock.collectionId, code: lock.publicCode };
}

async function pay(
  db: Db,
  collectionId: string,
  member: number,
  amount: bigint,
  id = randomHex32(),
) {
  await db.query(
    `insert into chain_events(network,event_id,collection_id,pot_address,name,token_contract_id,asset,muxed_id,amount,is_synthetic,closed_at)
     values ('testnet',$1,$2,$3,'transfer',$4,$5,$6,$7,true,now())`,
    [
      id,
      collectionId,
      POT,
      CIRCLE_TESTNET_USDC.contractId,
      sep11(CIRCLE_TESTNET_USDC),
      member,
      amount.toString(),
    ],
  );
}

// ------------------------------------------------------------------ migrations and persistence

test('migrations: fresh, repeated (no-op) and upgrade from the Prompt 12B schema with data', async () => {
  const db = await fresh();
  assert.deepEqual(await migrate(db), []);
  const old = await openTestDatabase();
  const all = loadMigrations();
  await migrate(
    old,
    all.filter((m) => m.name < '0006'),
  );
  await old.query(`insert into users(display_name) values ('Existing')`);
  await old.query(
    `insert into wallets(user_id, network, address, kind) select id, 'testnet', $1, 'smart-account' from users`,
    [POT],
  );
  assert.deepEqual(await migrate(old, all), [
    '0006_accounts.sql',
    '0007_chain.sql',
    '0008_contributions.sql',
    '0009_coordination.sql',
    '0010_archives.sql',
    '0011_approval_retry.sql',
    '0012_contribution_pauses.sql',
    '0013_fx_snapshots.sql',
  ]);
  const w = await old.query<{ status: string }>('select status from wallets');
  assert.equal(w[0]!.status, 'deployed', 'an existing wallet with an address keeps its meaning');
  // A pending wallet never has an address, and a deployed one always does.
  const u = (await old.query<{ id: string }>('select id from users'))[0]!.id;
  assert.ok(
    await code(() =>
      old.query(
        `insert into wallets(user_id, network, kind, status, address) values ($1,'testnet','smart-account','pending',$2)`,
        [u, POT],
      ),
    ),
  );
});

test('account drafts survive a restart of the database', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'keo-p14-'));
  try {
    let db = await openPglite(join(dir, 'db'));
    await migrate(db);
    const a = await account(db, 'Dorcas');
    await createAccountDraft(db, a, 'abc123', body('abc123'));
    await saveAccountDraft(db, a, 'abc123', { ...body('abc123'), step: 3 }, 1);
    await db.close();
    db = await openPglite(join(dir, 'db'));
    assert.deepEqual(await migrate(db), []);
    const d = await getAccountDraft(db, a, 'abc123');
    assert.equal(d?.revision, 2);
    assert.equal(d?.body.step, 3);
    await db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ------------------------------------------------------------------ drafts

test('drafts belong to one account: isolation, revisions, idempotent create, limit', async () => {
  const db = await fresh();
  const a = await account(db, 'Dorcas');
  const b = await account(db, 'Yusuf');
  const first = await createAccountDraft(db, a, 'abc123', body('abc123'));
  const again = await createAccountDraft(db, a, 'abc123', { ...body('abc123'), step: 4 });
  assert.equal(again.revision, first.revision, 'a retried create returns the stored draft');
  assert.equal(again.body.step, 1);
  // Same draft id in another account is a different draft; neither sees the other.
  await createAccountDraft(db, b, 'abc123', { ...body('abc123'), input: { title: 'Yusuf' } });
  assert.equal((await listAccountDrafts(db, a)).length, 1);
  assert.equal(
    ((await getAccountDraft(db, a, 'abc123'))!.body.input as { title: string }).title,
    'x',
  );
  // Yusuf cannot change or delete Dorcas's draft.
  await saveAccountDraft(db, b, 'abc123', body('abc123'), 1);
  assert.equal((await getAccountDraft(db, a, 'abc123'))!.revision, 1);
  await deleteAccountDraft(db, b, 'abc123');
  assert.ok(await getAccountDraft(db, a, 'abc123'));
  // Stale revision refused.
  await saveAccountDraft(db, a, 'abc123', body('abc123'), 1);
  assert.equal(await code(() => saveAccountDraft(db, a, 'abc123', body('abc123'), 1)), 'CONFLICT');
  assert.equal(await code(() => saveAccountDraft(db, a, 'nope99', body('nope99'), 1)), 'NOT_FOUND');
  // Limit of 50 per account, also under concurrent creates.
  await Promise.all(
    Array.from({ length: 60 }, (_, i) =>
      createAccountDraft(db, a, `bulk${String(i).padStart(3, '0')}`, body('x')).catch(() => null),
    ),
  );
  assert.equal((await listAccountDrafts(db, a)).length, 50);
  assert.equal(await code(() => createAccountDraft(db, a, 'over99', body('over99'))), 'CONFLICT');
  assert.equal(await code(() => createAccountDraft(db, a, '../etc', body('x'))), 'NOT_FOUND');
});

// ------------------------------------------------------------------ ownership

test('locking a draft creates ONE collection record owned by that account, with verified terms', async () => {
  const db = await fresh();
  const dorcas = await account(db, 'Dorcas');
  const yusuf = await account(db, 'Yusuf');
  await createAccountDraft(db, dorcas, 'wed123', body('wed123'));
  assert.equal(await code(() => lockAccountDraft(db, lockInput(dorcas, 'wed123', 7))), 'CONFLICT');
  assert.equal(await code(() => lockAccountDraft(db, lockInput(yusuf, 'wed123'))), 'NOT_FOUND');
  const l = await lockAccountDraft(db, lockInput(dorcas, 'wed123'));
  assert.equal(l.state, 'invitation_pending');
  assert.equal(l.created, true);
  const again = await lockAccountDraft(db, lockInput(dorcas, 'wed123', 2));
  assert.equal(again.collectionId, l.collectionId);
  assert.equal(again.created, false);
  assert.equal((await db.query('select id from collections')).length, 1, 'no duplicate collection');
  const doc = await getVerifiedTerms(db, l.collectionId);
  assert.equal(doc.v, '2');
  // Locked drafts cannot be edited or discarded.
  assert.equal(
    await code(() => saveAccountDraft(db, dorcas, 'wed123', body('wed123'), 2)),
    'TERMS_LOCKED',
  );
  assert.equal(await code(() => deleteAccountDraft(db, dorcas, 'wed123')), 'TERMS_LOCKED');
  // Ownership: Dorcas sees it, Yusuf and changed ids see nothing.
  const mine = await getAccountCollection(db, l.collectionId, dorcas);
  assert.equal(mine.view.roles.organizer, true);
  assert.equal(await code(() => getAccountCollection(db, l.collectionId, yusuf)), 'NOT_FOUND');
  assert.equal(
    await code(() => getAccountCollection(db, '00000000-0000-0000-0000-000000000000', dorcas)),
    'NOT_FOUND',
  );
  assert.equal(await code(() => getAccountCollection(db, "x' or 1=1 --", dorcas)), 'NOT_FOUND');
  // Not active yet: the link reveals nothing to the public or a stranger, and nobody can join.
  assert.equal(await code(() => getCollectionByCode(db, l.publicCode, null)), 'NOT_FOUND');
  assert.equal(await code(() => getCollectionByCode(db, l.publicCode, yusuf)), 'NOT_FOUND');
  assert.equal((await getCollectionByCode(db, l.publicCode, dorcas)).id, l.collectionId);
  assert.equal(
    await code(() => joinCollection(db, { code: l.publicCode, accountId: yusuf })),
    'NOT_FOUND',
  );
  assert.equal(
    await code(() => joinCollection(db, { code: l.publicCode, accountId: dorcas })),
    'INVALID_TRANSITION',
  );
  assert.deepEqual((await listAccountCollections(db, yusuf)).length, 0);
  assert.deepEqual(
    (await listAccountCollections(db, dorcas)).map((c) => c.roles),
    [{ organizer: true, recipient: false, memberNumber: null }],
  );
});

// ------------------------------------------------------------------ membership and roles

test('Dorcas organizes, contributes, and reopens her own link: same member, counted once', async () => {
  const db = await fresh();
  const w = await activeWedding(db);
  // Organizers are never added automatically.
  assert.equal((await getCollectionByCode(db, w.code, w.dorcas)).view.roles.memberNumber, null);
  const first = await joinCollection(db, { code: w.code, accountId: w.dorcas });
  assert.deepEqual([first.memberNumber, first.created], [1, true]);
  await pay(db, w.id, 1, 31_250_000n); // her ₦5,000 at the demo rate, credited to member 1
  // Later she opens the public WhatsApp link while signed in, several times and concurrently.
  const again = await Promise.all(
    Array.from({ length: 5 }, () => joinCollection(db, { code: w.code, accountId: w.dorcas })),
  );
  assert.ok(again.every((j) => j.memberNumber === 1 && !j.created));
  const v = await getCollectionByCode(db, w.code, w.dorcas);
  assert.deepEqual(v.view.roles, { organizer: true, recipient: false, memberNumber: '1' });
  assert.ok(v.view.accounting, 'organizer permissions preserved');
  assert.equal(v.view.own?.paidBase, 31_250_000n);
  assert.equal(v.view.accounting!.contributorCount, 1);
  assert.equal(v.view.accounting!.registeredMembers, 1, 'no duplicate registration');
  assert.equal(v.view.accounting!.collectedBase, 31_250_000n, 'no double counting');
  const list = await listAccountCollections(db, w.dorcas);
  assert.equal(list.length, 1);
  assert.deepEqual(list[0]!.roles, { organizer: true, recipient: false, memberNumber: '1' });
});

test('different people, same name; recipient and contributor independent; public sees totals only', async () => {
  const db = await fresh();
  const w = await activeWedding(db);
  const yusuf = await account(db, 'Yusuf');
  const otherDorcas = await account(db, 'Dorcas');
  await joinCollection(db, { code: w.code, accountId: w.dorcas });
  const y = await joinCollection(db, { code: w.code, accountId: yusuf });
  const d2 = await joinCollection(db, { code: w.code, accountId: otherDorcas });
  assert.deepEqual([y.memberNumber, d2.memberNumber], [2, 3]);
  await pay(db, w.id, 2, 12_500_000n);

  const yv = await getCollectionByCode(db, w.code, yusuf);
  assert.deepEqual(yv.view.roles, { organizer: false, recipient: false, memberNumber: '2' });
  assert.equal(yv.view.accounting, null, 'a contributor never sees other members’ amounts');
  assert.equal(yv.view.own?.memberNumber, '2');
  assert.equal(yv.view.own?.paidBase, 12_500_000n);

  const other = await getCollectionByCode(db, w.code, otherDorcas);
  assert.equal(other.view.roles.organizer, false, 'the same name is not the organizer');
  assert.equal(other.view.own?.memberNumber, '3');
  assert.equal(other.view.accounting, null);

  // Recipient without membership: totals, no member amounts, no "own".
  const nv = await getCollectionByCode(db, w.code, w.nafiu);
  assert.deepEqual(nv.view.roles, { organizer: false, recipient: true, memberNumber: null });
  assert.equal(nv.view.own, null);
  assert.equal(nv.view.accounting, null);
  // The recipient may also choose to contribute: combined view, still no member-level detail.
  const nj = await joinCollection(db, { code: w.code, accountId: w.nafiu });
  const nv2 = await getCollectionByCode(db, w.code, w.nafiu);
  assert.deepEqual(nv2.view.roles, {
    organizer: false,
    recipient: true,
    memberNumber: String(nj.memberNumber),
  });
  assert.ok(nv2.view.own);
  assert.equal(nv2.view.accounting, null);

  // Public visitor: aggregate only.
  const pub = await getCollectionByCode(db, w.code, null);
  assert.equal(pub.view.own, null);
  assert.equal(pub.view.accounting, null);
  assert.equal('registeredMembers' in pub.view.aggregate, false);
  assert.equal(pub.view.aggregate.collectedBase, 12_500_000n);
  // D59: a visitor learns who organizes, who receives and what is asked; no member is named.
  assert.deepEqual([pub.organizerName, pub.recipientName], ['Dorcas', 'Nafiu']);
  assert.equal(pub.selfCollection, false);
  assert.ok(pub.amountBase !== null && pub.amountBase > 0n);
  const shown = JSON.stringify(pub, (_, v) => (typeof v === 'bigint' ? v.toString() : v));
  assert.equal(shown.includes('Yusuf'), false, 'contributors are never named publicly');
  // Unknown and malformed codes.
  assert.equal(await code(() => getCollectionByCode(db, 'nosuchcode0000', null)), 'NOT_FOUND');
  assert.equal(await code(() => getCollectionByCode(db, '../../x', yusuf)), 'NOT_FOUND');
  // Membership by account id, so another account never inherits Yusuf's number.
  assert.equal((await listAccountCollections(db, otherDorcas))[0]!.roles.memberNumber, '3');
});

test('the recipient cannot be changed by the organizer after acceptance', async () => {
  const db = await fresh();
  const w = await activeWedding(db);
  const yusuf = await account(db, 'Yusuf');
  assert.ok(await code(() => setRecipient(db, w.id, yusuf)));
  assert.equal((await getAccountCollection(db, w.id, w.nafiu)).view.roles.recipient, true);
  assert.equal(await code(() => getAccountCollection(db, w.id, yusuf)), 'NOT_FOUND');
});

test('activity: own payments and payouts of my collections only, never another member’s payment', async () => {
  const db = await fresh();
  const w = await activeWedding(db);
  const yusuf = await account(db, 'Yusuf');
  const stranger = await account(db, 'Stranger');
  await joinCollection(db, { code: w.code, accountId: w.dorcas });
  await joinCollection(db, { code: w.code, accountId: yusuf });
  const event = (name: string, member: number | null, amount: string, ledger: number) =>
    db.query(
      `insert into chain_events(network,event_id,collection_id,pot_address,name,token_contract_id,asset,muxed_id,amount,is_synthetic,ledger,tx_hash,closed_at)
       values ('testnet',$1,$2,$3,$4,$5,$6,$7,$8,false,$9,$10,now())`,
      [
        randomHex32(),
        w.id,
        POT,
        name,
        CIRCLE_TESTNET_USDC.contractId,
        sep11(CIRCLE_TESTNET_USDC),
        member,
        amount,
        ledger,
        randomHex32(),
      ],
    );
  await event('transfer', 1, '10000000', 10);
  await event('transfer', 2, '20000000', 11);
  await event('released', null, '30000000', 12);
  const seen = async (id: string) =>
    (await listAccountActivity(db, id)).map((r) => [r.kind, r.amountBase]);
  assert.deepEqual(await seen(w.dorcas), [
    ['payout', 30_000_000n],
    ['payment', 10_000_000n],
  ]);
  assert.deepEqual(await seen(yusuf), [
    ['payout', 30_000_000n],
    ['payment', 20_000_000n],
  ]);
  assert.deepEqual(await seen(w.nafiu), [['payout', 30_000_000n]]);
  // Only the fixed recipient is told they received it; everyone else sees who it went to (F08).
  const received = async (id: string) =>
    (await listAccountActivity(db, id)).filter((r) => r.received).map((r) => r.kind);
  assert.deepEqual(await received(w.nafiu), ['payout']);
  assert.deepEqual([await received(w.dorcas), await received(yusuf)], [[], []]);
  assert.deepEqual(await seen(stranger), []);
  assert.equal((await listAccountActivity(db, w.dorcas, 1)).length, 1);
});
