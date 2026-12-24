// Disposable data for the interface checks (e2e/ui.e2e.mjs): real rows written by Keo's own
// services against the in-memory chain (fakechain.ts), into a throwaway PGlite directory. No
// network, no secrets, no real accounts. The hashes are the fake chain's, never Testnet evidence.
//
// Usage: TSX_TSCONFIG_PATH=apps/web/test/tsconfig.json node --import tsx apps/web/test/ui-seed.ts .local/<dir>
// Prints JSON: session tokens per person and the seeded collection ids and link codes.
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { nativeToScVal } from '@stellar/stellar-sdk';
import {
  cancelCollection,
  cancelRecipientInvitation,
  createSession,
  inviteRecipient,
  joinCollection,
  migrate,
  openPglite,
  prepareLocalDatabase,
  respondToRecipientInvitation,
  setArchived,
} from '@keo/db';
import { SESSION_TTL_MS, parseServerEnv } from '@keo/shared';
import { checkCollection } from '../src/server/chain/contribute';
import { approveRelease, prepareRelease } from '../src/server/chain/release';
import { hashToken } from '../src/server/auth/service';
import { WEBAUTHN, activeCollection, lockCollection, sign, world, type Person } from './world';

const USDC = 10_000_000n;
const dir = process.argv[2] ?? '';
if (!/^\.local\/ui-[a-z0-9-]+$/.test(dir)) throw new Error('usage: ui-seed.ts .local/ui-<name>');
const root = resolve(import.meta.dirname, '..', '..', '..');
const env = parseServerEnv({ KEO_APP_ENV: 'local', KEO_PGLITE_DIR: dir });
async function main() {
  const db = await openPglite(prepareLocalDatabase(env, root));
  await migrate(db);
  const w = await world(db);

  const session = async (p: Person) => {
    const token = randomBytes(32).toString('base64url');
    await createSession(db, {
      accountId: p.id,
      tokenHash: hashToken(token),
      ttlMs: SESSION_TTL_MS,
    });
    return token;
  };
  const codeOf = async (id: string) =>
    (
      await db.query<{ public_code: string }>('select public_code from collections where id = $1', [
        id,
      ])
    )[0]!.public_code;
  const join = async (id: string, p: Person) =>
    joinCollection(db, { code: await codeOf(id), accountId: p.id });
  const pay = (pot: string, member: bigint, amount: bigint) =>
    w.chain.externalPayment(pot, amount, nativeToScVal(member, { type: 'u64' }));

  const ada = await w.person('Ada');
  const newcomer = await w.person('Chukwuemeka Oluwaseun Adebayo-Williams', false);

  // Minimum: Ada has paid, nothing sent yet.
  const min = await activeCollection(w);
  await join(min.id, ada);
  pay(min.pot, 1n, 3n * USDC);
  await checkCollection(w.deps, ada.id, min.id);

  // Fixed: joined, nothing paid.
  const fixed = await activeCollection(w, {
    title:
      'Class of 2009 reunion hall deposit and refreshments, Obafemi Awolowo University chapter',
    type: 'fixed',
    amount: '5000',
  });
  await join(fixed.id, ada);
  await checkCollection(w.deps, ada.id, fixed.id);

  // Flexible: a large amount, sent once, then late money.
  const flex = await activeCollection(w, {
    title: 'Support for Mama Ngozi',
    type: 'flexible',
    amount: '',
  });
  await join(flex.id, ada);
  pay(flex.pot, 1n, 123_456n * USDC + 7_890_000n);
  await checkCollection(w.deps, flex.organizer.id, flex.id);
  const rel = await prepareRelease(w.deps, {
    accountId: flex.organizer.id,
    collectionId: flex.id,
    idempotencyKey: randomBytes(16).toString('hex'),
    rpId: 'localhost',
  });
  await approveRelease(w.deps, {
    accountId: flex.organizer.id,
    requestId: rel.requestId,
    response: sign(flex.organizer, rel.challenge),
    webauthn: WEBAUTHN,
  });
  pay(flex.pot, 1n, 2n * USDC);
  await checkCollection(w.deps, ada.id, flex.id);

  // Fixed, for the progress message: one paid in full in two goes, one in part, one not yet, and a
  // payout in between. Only this collection has more than one contributor.
  const progress = await activeCollection(w, {
    title: 'Aso ebi for Nafiu & Zainab',
    type: 'fixed',
    amount: '5000',
    expectedMembers: '4',
  });
  for (const name of ['Yusuf', 'Benard', 'Halima'])
    await join(progress.id, await w.person(name, false));
  pay(progress.pot, 1n, 2n * USDC);
  pay(progress.pot, 1n, (9n * USDC) / 8n);
  await checkCollection(w.deps, progress.organizer.id, progress.id);
  const part = await prepareRelease(w.deps, {
    accountId: progress.organizer.id,
    collectionId: progress.id,
    idempotencyKey: randomBytes(16).toString('hex'),
    rpId: 'localhost',
  });
  await approveRelease(w.deps, {
    accountId: progress.organizer.id,
    requestId: part.requestId,
    response: sign(progress.organizer, part.challenge),
    webauthn: WEBAUTHN,
  });
  pay(progress.pot, 2n, 1n * USDC);
  await checkCollection(w.deps, progress.organizer.id, progress.id);

  // Three people paid where two were expected, and the recipient has not joined (F01, F12).
  const crowd = await activeCollection(w, {
    title: 'Office farewell lunch',
    type: 'fixed',
    amount: '5000',
    expectedMembers: '2',
  });
  const crowdMembers: Person[] = [];
  for (const [i, name] of ['Tayo', 'Efe', 'Musa'].entries()) {
    const person = await w.person(name, false);
    crowdMembers.push(person);
    await join(crowd.id, person);
    pay(crowd.pot, BigInt(i + 1), (25n * USDC) / 8n);
  }
  await checkCollection(w.deps, crowd.organizer.id, crowd.id);
  // An invitation nobody has answered (F09, F10, F17).
  const open = await lockCollection(db, crowd.organizer.id, { title: 'Choir uniforms' });
  const { token: openInvite } = await inviteRecipient(db, {
    collectionId: open,
    organizerId: crowd.organizer.id,
    ttlSeconds: 7 * 86_400,
  });

  // Terms locked, recipient not invited yet.
  const locked = await lockCollection(db, min.organizer.id, { title: 'Baba Segun at 70' });

  // Steps that need a wallet somebody does not have yet (D64).
  const tunde = await w.person('Tunde', false);
  const bola = await w.person('Bola', false);
  const ngozi = await w.person('Ngozi');
  const bound = async (organizer: Person, recipient: Person, title: string) => {
    const id = await lockCollection(db, organizer.id, { title, recipientName: 'Ngozi' });
    const { token } = await inviteRecipient(db, {
      collectionId: id,
      organizerId: organizer.id,
      ttlSeconds: 3600,
    });
    await respondToRecipientInvitation(db, { token, accountId: recipient.id, decision: 'bind' });
    return id;
  };
  const toInvite = await lockCollection(db, tunde.id, { title: 'Street party lights' });
  const accepting = await bound(min.organizer, bola, 'New school desks');
  const waiting = await bound(tunde, ngozi, 'Borehole repair');
  await join(flex.id, bola); // late money is inside, so any member may send it

  // The lifecycle (D67): an invitation cancelled, and a collection cancelled and put away.
  const uninvited = await lockCollection(db, min.organizer.id, { title: 'Choir robes' });
  await inviteRecipient(db, {
    collectionId: uninvited,
    organizerId: min.organizer.id,
    ttlSeconds: 3600,
  });
  await cancelRecipientInvitation(db, {
    collectionId: uninvited,
    organizerId: min.organizer.id,
  });
  const cancelled = await lockCollection(db, min.organizer.id, { title: 'Old notice board' });
  await cancelCollection(db, { collectionId: cancelled, organizerId: min.organizer.id });
  await setArchived(db, {
    collectionId: cancelled,
    accountId: min.organizer.id,
    archived: true,
  });

  // Opened three days ago, closed since, and nobody paid (D68).
  const today = w.chain.now;
  const made = (today - 3 * 86_400) * 1000;
  w.chain.now = made / 1000;
  const over = await activeCollection(
    w,
    {
      title: 'Farewell card for Coach Bello',
      deadlineLocal: new Date(made + 2 * 86_400_000).toISOString().slice(0, 16),
    },
    made,
  );
  w.chain.now = today;
  await checkCollection(w.deps, over.organizer.id, over.id);

  // Closes for real while the browser test runs: at the first whole minute at least 75 seconds away.
  const closesAt = Math.ceil((Date.now() + 75_000) / 60_000) * 60;
  const earlier = (closesAt - 2 * 3_600) * 1000;
  w.chain.now = earlier / 1000;
  const closing = await activeCollection(
    w,
    {
      title: 'Exam hall refreshments',
      // Lagos is one hour ahead of UTC all year.
      deadlineLocal: new Date((closesAt + 3_600) * 1000).toISOString().slice(0, 16),
    },
    earlier,
  );
  w.chain.now = Math.floor(Date.now() / 1000);
  await checkCollection(w.deps, closing.organizer.id, closing.id);

  const out = {
    people: {
      organizer: await session(min.organizer),
      recipient: await session(min.recipient),
      member: await session(ada),
      newcomer: await session(newcomer),
      flexOrganizer: await session(flex.organizer),
      organizerNoWallet: await session(tunde),
      recipientNoWallet: await session(bola),
      waitingRecipient: await session(ngozi),
      closedOrganizer: await session(over.organizer),
      closedRecipient: await session(over.recipient),
      closingOrganizer: await session(closing.organizer),
      progressOrganizer: await session(progress.organizer),
      progressRecipient: await session(progress.recipient),
      crowdOrganizer: await session(crowd.organizer),
      crowdRecipient: await session(crowd.recipient),
      crowdMember: await session(crowdMembers[0]!),
    },
    collections: {
      minimum: { id: min.id, code: await codeOf(min.id) },
      fixed: { id: fixed.id, code: await codeOf(fixed.id) },
      flexible: { id: flex.id, code: await codeOf(flex.id) },
      locked: { id: locked },
      toInvite: { id: toInvite },
      accepting: { id: accepting },
      waiting: { id: waiting },
      uninvited: { id: uninvited },
      cancelled: { id: cancelled },
      closed: { id: over.id },
      closing: { id: closing.id, code: await codeOf(closing.id), closesAt },
      progress: { id: progress.id, code: await codeOf(progress.id) },
      crowd: { id: crowd.id, code: await codeOf(crowd.id) },
    },
    invitation: openInvite,
  };
  await db.close();
  console.log(JSON.stringify(out));
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
