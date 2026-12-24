// Pausing new payments through Keo (F15, D72): who may do it, what it stops, what it never stops,
// and the order of a pause and a payment that is being submitted. Offline: the in-memory chain and
// software passkeys. The lock cases need two connections, so they run only on PostgreSQL.
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import type { ComponentProps } from 'react';
import { nativeToScVal } from '@stellar/stellar-sdk';
import { renderToStaticMarkup as html } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import {
  accountCollectionSummary,
  applyEvent,
  contributionsPaused,
  getAccountCollection,
  getChainCollection,
  getChainRequest,
  getCollectionByCode,
  history,
  joinCollection,
  listAccountActivity,
  loadAccounting,
  loadMigrations,
  migrate,
  openPeerDatabase,
  openTestDatabase,
  setContributionsPaused,
  testDatabaseKind,
  type SqlClient,
} from '@keo/db';
import { ManageCollection } from '../src/components/organizer/ManageCollection';
import { AccountCollection } from '../src/components/organizer/AccountCollection';
import { AccountLink } from '../src/components/contribute/AccountLink';
import { ClosingNote } from '../src/components/contribute/ClosingNote';
import { boundsText } from '../src/components/contribute/LivePayments';
import { summaryFromAccountCollection } from '../src/lib/collections';
import { FAQ } from '../src/lib/faq';
import { progressShare } from '../src/lib/progress';
import { inviteText } from '../src/lib/share';
import {
  approveContribution,
  checkCollection,
  contributionsView,
  prepareContribution,
  refreshContributions,
} from '../src/server/chain/contribute';
import { approveRelease, prepareRelease, releaseView } from '../src/server/chain/release';
import {
  WEBAUTHN,
  activeCollection,
  code,
  lockCollection,
  sign,
  world as newWorld,
  type Person,
  type World,
} from './world';

const USDC = 10_000_000n;
const PG = testDatabaseKind() === 'postgres';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const opened: World[] = [];
afterEach(async () => {
  for (const w of opened.splice(0)) await (w.db as SqlClient).close();
});

/** An open collection, flexible unless said otherwise; Ada has joined and holds test money. */
async function group(on?: World, terms = { type: 'flexible', amount: '' }) {
  const w = on ?? (await newWorld());
  opened.push(w);
  const a = await activeCollection(w, terms as Parameters<typeof activeCollection>[1]);
  const publicCode = (await getAccountCollection(w.db, a.id, a.organizer.id)).publicCode!;
  const ada = await w.person('Ada');
  await joinCollection(w.db, { code: publicCode, accountId: ada.id });
  w.chain.balances.set(ada.wallet!, 100n * USDC);
  await checkCollection(w.deps, a.organizer.id, a.id);
  const now = () => new Date(w.chain.now * 1000);
  const set = (paused: boolean, by: Person = a.organizer) =>
    setContributionsPaused(w.db, { collectionId: a.id, organizerId: by.id, paused }, now);
  let n = 0;
  const prepare = (amount = USDC, key = `pause-test-key-${String(++n).padStart(4, '0')}`) =>
    prepareContribution(w.deps, {
      accountId: ada.id,
      collectionId: a.id,
      amountBase: String(amount),
      idempotencyKey: key,
      rpId: 'localhost',
    });
  const approve = (r: { requestId: string; challenge: string }) =>
    approveContribution(w.deps, {
      accountId: ada.id,
      requestId: r.requestId,
      response: sign(ada, r.challenge),
      webauthn: WEBAUTHN,
    });
  const release = async (p: Person, key: string) => {
    const r = await prepareRelease(w.deps, {
      accountId: p.id,
      collectionId: a.id,
      idempotencyKey: key,
      rpId: 'localhost',
    });
    return approveRelease(w.deps, {
      accountId: p.id,
      requestId: r.requestId,
      response: sign(p, r.challenge),
      webauthn: WEBAUTHN,
    });
  };
  const view = (p: Person = ada) => contributionsView(w.deps, p.id, a.id);
  const status = async (id: string) => (await getChainRequest(w.db, id)).status;
  const { deadlineUnix } = await getChainCollection(w.db, a.id);
  return { w, ...a, publicCode, ada, set, prepare, approve, release, view, status, deadlineUnix };
}

const audits = async (w: World, id: string) =>
  (
    await w.db.query<{ action: string; actor_user_id: string }>(
      `select action, actor_user_id from audit_log
        where subject_id = $1 and action like 'collection.contributions_%' order by id`,
      [id],
    )
  ).map((r) => [r.action.replace('collection.contributions_', ''), r.actor_user_id]);

test('only the organizer pauses and resumes; repeats change nothing and are audited once', async () => {
  const g = await group();
  assert.equal((await g.view()).paused, false, 'accepting payments is the default');
  for (const who of [g.ada, g.recipient, await g.w.person('Stranger', false)])
    for (const paused of [true, false])
      assert.equal(await code(() => g.set(paused, who)), 'NOT_FOUND');
  assert.deepEqual(await g.set(false), { paused: false, changed: false });
  assert.deepEqual(await g.set(true), { paused: true, changed: true });
  assert.deepEqual(await g.set(true), { paused: true, changed: false });
  for (const who of [g.ada, g.recipient])
    assert.equal(await code(() => g.set(false, who)), 'NOT_FOUND', 'nor resumes it');
  assert.equal(await contributionsPaused(g.w.db, g.id), true);
  assert.deepEqual(
    await Promise.all([g.set(false), g.set(false)]).then((r) => r.map((x) => x.changed).sort()),
    [false, true],
  );
  assert.deepEqual(await audits(g.w, g.id), [
    ['paused', g.organizer.id],
    ['resumed', g.organizer.id],
  ]);
  const early = await lockCollection(g.w.db, g.organizer.id, { title: 'Not open yet' });
  const pauseEarly = () =>
    setContributionsPaused(g.w.db, {
      collectionId: early,
      organizerId: g.organizer.id,
      paused: true,
    });
  assert.equal(await code(pauseEarly), 'INVALID_TRANSITION');
  const wrong = { collectionId: 'nope', organizerId: g.organizer.id, paused: true };
  assert.equal(await code(() => setContributionsPaused(g.w.db, wrong)), 'NOT_FOUND');
});

test('a pause changes nothing that was agreed', async () => {
  const g = await group();
  const facts = async () =>
    JSON.stringify([
      await g.w.db.query('select * from collections order by id'),
      await g.w.db.query('select * from terms_snapshots order by collection_id'),
      await g.w.db.query('select * from collection_offers order by collection_id'),
    ]);
  const before = await facts();
  const sent = g.w.chain.sent.length;
  await g.set(true);
  await g.set(false);
  assert.equal(await facts(), before);
  assert.equal(g.w.chain.sent.length, sent, 'and sends nothing');
});

test('a review opened before the pause cannot be approved during it; resuming starts afresh', async () => {
  const g = await group();
  const review = await g.prepare();
  await g.set(true);
  const sent = g.w.chain.sent.length;
  assert.equal(await code(() => g.approve(review)), 'CONTRIBUTIONS_PAUSED');
  assert.equal(await g.status(review.requestId), 'cancelled');
  assert.equal(await code(() => g.prepare()), 'CONTRIBUTIONS_PAUSED', 'nor a new review');
  assert.equal(g.w.chain.sent.length, sent, 'nothing was sent');
  const v = await g.view();
  assert.deepEqual([v.paused, v.open], [true, false]);
  await g.set(false);
  assert.equal(await code(() => g.approve(review)), 'TRANSACTION_STATE', 'the old one stays dead');
  await g.approve(await g.prepare());
  assert.equal((await loadAccounting(g.w.db, g.id)).collectedBase, USDC);
  assert.equal(g.w.chain.sent.length, sent + 1);
});

test('a pause that lands after every earlier check still stops the payment before it is stored', async () => {
  const g = await group();
  const review = await g.prepare();
  const source = g.w.chain.sourceAccount.bind(g.w.chain);
  g.w.chain.sourceAccount = async (pk) => {
    await g.set(true); // the approval already passed its own check
    g.w.chain.sourceAccount = source;
    return source(pk);
  };
  const sent = g.w.chain.sent.length;
  assert.equal(await code(() => g.approve(review)), 'CONTRIBUTIONS_PAUSED');
  assert.equal(g.w.chain.sent.length, sent);
  const r = await getChainRequest(g.w.db, review.requestId);
  assert.deepEqual([r.status, r.hash], ['cancelled', null], 'no signed payment was kept');
});

test('a payment stored before the pause is sent, counted once and never sent again', async () => {
  const g = await group();
  const review = await g.prepare();
  const send = g.w.chain.send.bind(g.w.chain);
  g.w.chain.send = async (tx) => {
    g.w.chain.send = send;
    assert.equal((await g.set(true)).changed, true, 'the pause does not wait for the network');
    return send(tx);
  };
  const sent = g.w.chain.sent.length;
  assert.equal((await g.approve(review)).state, 'credited');
  for (let i = 0; i < 2; i++) {
    assert.equal(await code(() => g.approve(review)), 'TRANSACTION_STATE');
    await refreshContributions(g.w.deps, g.ada.id, g.id);
    await checkCollection(g.w.deps, g.organizer.id, g.id);
  }
  assert.equal(g.w.chain.sent.length, sent + 1);
  const acc = await loadAccounting(g.w.db, g.id);
  assert.deepEqual([acc.transactionCount, acc.collectedBase], [1, USDC]);
  const v = await g.view();
  assert.deepEqual([v.paused, v.receipts.length, v.attempts[0]!.state], [true, 1, 'credited']);
});

test('recovery during a pause finishes a stored payment: lost answer, and a stop before sending', async () => {
  const g = await group();
  // The connection dropped while sending: unknown until the hash is looked up, then sent once more.
  const lost = await g.prepare();
  g.w.chain.sendMode = 'throw';
  assert.equal((await g.approve(lost)).state, 'uncertain');
  await g.set(true);
  g.w.chain.sendMode = 'ok';
  const sent = g.w.chain.sent.length;
  await refreshContributions(g.w.deps, g.ada.id, g.id);
  await refreshContributions(g.w.deps, g.ada.id, g.id);
  assert.equal(await g.status(lost.requestId), 'confirmed');
  assert.equal(g.w.chain.sent.length, sent + 1);
  await g.set(false);

  // The server stopped after storing the signed payment and before its first send.
  const stopped = await g.prepare(2n * USDC);
  g.w.chain.send = async () => {
    throw new Error('stopped');
  };
  await g.approve(stopped);
  await g.w.db.query(
    `update transaction_requests set status = 'submitting', sends = 0 where id = $1`,
    [stopped.requestId],
  );
  delete (g.w.chain as { send?: unknown }).send;
  await g.set(true);
  await refreshContributions(g.w.deps, g.ada.id, g.id);
  assert.equal(await g.status(stopped.requestId), 'confirmed');
  assert.equal(g.w.chain.sent.length, sent + 2);
  assert.equal((await loadAccounting(g.w.db, g.id)).collectedBase, 3n * USDC);
});

test('direct transfers, receipts and payouts go on; a top-up after a payout waits for resume', async () => {
  const g = await group();
  await g.approve(await g.prepare());
  await g.set(true);
  g.w.chain.externalPayment(g.pot, 2n * USDC, nativeToScVal(1n, { type: 'u64' }));
  await checkCollection(g.w.deps, g.organizer.id, g.id);
  assert.equal((await loadAccounting(g.w.db, g.id)).collectedBase, 3n * USDC, 'it still counts');
  assert.equal((await g.view()).receipts.length, 2);
  // Who may send is unchanged: before the first payout and the closing date, only the organizer.
  assert.equal(await code(() => g.release(g.ada, 'pause-release-0001')), 'RELEASE_NOT_ALLOWED');
  await g.release(g.organizer, 'pause-release-0002');
  assert.equal(g.w.chain.balances.get(g.recipient.wallet!), 3n * USDC);
  assert.equal((await releaseView(g.w.deps, g.recipient.id, g.id)).payouts.length, 1);
  assert.equal(
    (await listAccountActivity(g.w.db, g.recipient.id)).filter((a) => a.received).length,
    1,
  );
  // Paid out, still paused and still open.
  const s = summaryFromAccountCollection(
    await accountCollectionSummary(g.w.db, g.id, g.ada.id),
    false,
  );
  assert.deepEqual(
    [s.status.label, s.tags.map((t) => t.label), s.tab, s.next.label],
    ['Active', ['Contributions paused', 'Paid out'], 'active', 'View collection'],
  );
  assert.match(s.status.detail, /^Contributions are paused for now\. Everything so far was sent/);
  assert.equal(await code(() => g.prepare()), 'CONTRIBUTIONS_PAUSED');
  await g.set(false);
  await g.approve(await g.prepare());
  await g.set(true);
  await g.release(g.ada, 'pause-release-0003'); // late funds: anyone, pause or not
  assert.equal(g.w.chain.balances.get(g.recipient.wallet!), 4n * USDC);
});

test('the closing date wins over a pause: closed, not resumable, and anyone may send', async () => {
  const g = await group();
  await g.approve(await g.prepare());
  const review = await g.prepare();
  await g.set(true);
  g.w.chain.now = g.deadlineUnix;
  assert.equal(await code(() => g.set(false)), 'COLLECTION_CLOSED');
  assert.equal(await code(() => g.set(true)), 'COLLECTION_CLOSED');
  assert.equal(await code(() => g.prepare()), 'COLLECTION_CLOSED');
  assert.equal(await code(() => g.approve(review)), 'COLLECTION_CLOSED');
  const v = await g.view();
  assert.deepEqual([v.paused, v.open], [false, false]);
  const facts = await accountCollectionSummary(g.w.db, g.id, g.ada.id);
  const s = summaryFromAccountCollection(facts, true);
  assert.equal(s.status.label, 'Closed');
  assert.ok(!s.tags.some((t) => /paused/i.test(t.label)));
  assert.ok(!/paused/i.test(s.status.detail));
  await g.release(g.ada, 'pause-closed-0001');
  assert.equal(g.w.chain.balances.get(g.recipient.wallet!), USDC);
});

test('a member who paid in full is told about the pause too, until the closing date', async () => {
  const g = await group(undefined, { type: 'fixed', amount: '1600' });
  await g.approve(await g.prepare()); // 1 USDC at the demo rate: the whole amount
  await g.set(true);
  const v = await g.view();
  assert.deepEqual([v.paused, v.open, v.bounds?.allowed], [true, false, false]);
  const passed = async () => (await releaseView(g.w.deps, g.ada.id, g.id)).deadlinePassed;
  assert.equal(await passed(), false);
  g.w.chain.now = g.deadlineUnix;
  const after = await g.view();
  assert.deepEqual([after.paused, after.open, await passed()], [false, false, true]);
});

test('screens: the link explains the pause to a visitor; only the organizer gets the controls', async () => {
  const g = await group();
  await g.set(true);
  const link = async (who: Person | null, closed = false) =>
    html(
      <AccountLink
        fx={null}
        c={await getCollectionByCode(g.w.db, g.publicCode, who?.id ?? null)}
        code={g.publicCode}
        signedIn={who !== null}
        closed={closed}
      />,
    );
  const visitor = await link(null);
  assert.match(visitor, /Contributions paused/);
  assert.match(visitor, /The organizer has paused new payments through Keo/);
  assert.match(visitor, /Sign in to join/, 'a pause does not stop people from joining');
  assert.ok(!/Contributions paused/.test(await link(null, true)), 'closed says closed');
  await g.set(false);
  assert.ok(!/paused/i.test(await link(null)));

  const manage = (contributions: { paused: boolean; deadlineUnix: number } | null) =>
    html(
      <ManageCollection
        state="active"
        self={false}
        recipient="Nafiu"
        organizer={contributions !== null}
        archived={false}
        mayArchive={false}
        choicesShown={false}
        contributions={contributions}
        actions={{ busy: null, error: null, run: () => undefined }}
      />,
    );
  const { deadlineUnix } = g;
  assert.match(manage({ paused: false, deadlineUnix }), /<button[^>]*>.*Pause contributions/);
  assert.match(manage({ paused: true, deadlineUnix }), /Resume contributions/);
  assert.equal(manage(null), '', 'nobody else sees a control');
});

test('sharing: the invitation and the progress message follow the pause, and closing wins', async () => {
  const g = await group(undefined, { type: 'fixed', amount: '1600' });
  await g.approve(await g.prepare()); // Ada pays in full
  const bola = await g.w.person('Bola');
  await joinCollection(g.w.db, { code: g.publicCode, accountId: bola.id });
  await checkCollection(g.w.deps, g.organizer.id, g.id);
  // Only so that the page's buttons can be drawn; nothing here is pressed.
  const router = {} as ComponentProps<typeof AppRouterContext.Provider>['value'];
  const read = async (closed = false) => {
    const c = await getAccountCollection(g.w.db, g.id, g.organizer.id);
    const facts = await accountCollectionSummary(g.w.db, g.id, g.organizer.id);
    const share = progressShare(c, facts, closed);
    assert.ok(share?.ready);
    const page = html(
      <AppRouterContext.Provider value={router}>
        <AccountCollection c={c} facts={facts} origin={null} closed={closed} live fx={null} />
      </AppRouterContext.Provider>,
    );
    return { page, text: share.text };
  };

  const running = await read();
  assert.match(running.page, /<h2>Invite people to contribute<\/h2>/);
  assert.match(running.page, /join and pay from their own Keo wallet/);
  assert.match(running.text, /^Joined and still to pay: Bola\.$/m);
  assert.ok(!/paused/i.test(running.text));

  await g.set(true);
  const paused = await read();
  assert.match(paused.page, /<h2>Invite people to join<\/h2>/);
  assert.match(paused.page, /Payments through Keo are paused for now\./);
  assert.ok(!/Invite people to contribute|join and pay from their own/.test(paused.page));
  assert.ok(paused.page.includes(`/c/${g.publicCode}`), 'the link can still be copied');
  assert.match(paused.page, />Copy</);
  assert.match(paused.page, /Share link/);
  assert.match(paused.text, /^Contributions through Keo are paused for now\./m);
  assert.ok(!/still to pay|Bola/.test(paused.text), paused.text);

  await g.set(false);
  assert.deepEqual(await read(), running, 'a resume restores both exactly');

  const closed = await read(true);
  await g.set(true);
  const both = await read(true);
  assert.equal(both.text, closed.text);
  assert.ok(!/paused|still to pay/i.test(both.text), both.text);
  assert.match(both.text, /^Collection closed: /m);
  assert.ok(!/Invite people to|Share link|paused for now/.test(both.page), 'no invitation');
});

test('the shared invitation asks for a payment only while payments are taken', () => {
  assert.equal(
    inviteText('Ward fund', false),
    'Contribute to Ward fund on Keo (test version, no real money).',
  );
  const paused = inviteText('Ward fund', true);
  assert.match(paused, /^Join Ward fund on Keo \(test version, no real money\)\./);
  assert.match(paused, /You can join now\. Payments through Keo are paused/);
  assert.ok(!/contribute/i.test(paused));
});

test('0012 is additive: open collections from before it keep taking payments', async () => {
  const db = await openTestDatabase();
  await migrate(db);
  const g = await group(await newWorld(db));
  await db.query('drop table contribution_pauses');
  await db.query(`delete from keo_migrations where name = '0012_contribution_pauses.sql'`);
  const rows = async () => JSON.stringify(await db.query('select * from collections order by id'));
  const before = await rows();
  assert.deepEqual(await migrate(db), ['0012_contribution_pauses.sql']);
  assert.deepEqual(await migrate(db, loadMigrations()), []);
  assert.equal(await rows(), before);
  await g.approve(await g.prepare());
  assert.equal((await loadAccounting(db, g.id)).collectedBase, USDC);
});

// ------------------------------------------------ two connections, one row (PostgreSQL only)

const signed = (g: { w: World }) => ({
  type: 'signed' as const,
  envelope: 'sealed',
  hash: 'a'.repeat(64),
  maxTime: g.w.chain.now + 60,
  at: g.w.chain.now,
});

test(
  'a payment waits for a pause that is being saved, and is then refused',
  { skip: !PG },
  async () => {
    const g = await group();
    const review = await g.prepare();
    const peer = await openPeerDatabase(g.w.db as SqlClient);
    let store: Promise<string | null> | undefined;
    let done = false;
    await peer.transaction(async (tx) => {
      // The pause itself, inside a transaction that has not committed yet.
      const nested = { ...tx, transaction: <T,>(f: (t: typeof tx) => Promise<T>) => f(tx) };
      await setContributionsPaused(
        { ...nested, query: tx.query.bind(tx) } as never,
        { collectionId: g.id, organizerId: g.organizer.id, paused: true },
        () => new Date(g.w.chain.now * 1000),
      );
      store = code(() => applyEvent(g.w.db, review.requestId, signed(g))).finally(() => {
        done = true;
      });
      await sleep(250);
      assert.equal(done, false, 'storing the payment waits');
    });
    assert.equal(await store, 'CONTRIBUTIONS_PAUSED');
    assert.equal(await g.status(review.requestId), 'awaiting_authorization');
    await peer.close();
  },
);

test(
  'a pause waits for a payment that is being stored, which then counts as submitted',
  { skip: !PG },
  async () => {
    const g = await group();
    const review = await g.prepare();
    const peer = await openPeerDatabase(g.w.db as SqlClient);
    let pause: Promise<unknown> | undefined;
    let done = false;
    await peer.transaction(async (tx) => {
      const same = {
        query: tx.query.bind(tx),
        transaction: <T,>(f: (t: typeof tx) => Promise<T>) => f(tx),
      };
      await applyEvent(same as never, review.requestId, signed(g));
      pause = g.set(true).finally(() => {
        done = true;
      });
      await sleep(250);
      assert.equal(done, false, 'the pause waits');
    });
    assert.deepEqual(await pause, { paused: true, changed: true });
    assert.equal(await g.status(review.requestId), 'submitting', 'stored first, so it goes on');
    await peer.close();
  },
);

test(
  'a request that waits for the lock past the closing date is refused as closed',
  { skip: !PG },
  async () => {
    for (const paused of [false, true]) {
      const g = await group();
      if (!paused) await g.set(true); // resuming needs a pause to lift
      const before = await audits(g.w, g.id);
      const peer = await openPeerDatabase(g.w.db as SqlClient);
      const closes = g.deadlineUnix * 1000;
      let clock = closes - 1;
      let request: Promise<string | null> | undefined;
      await peer.transaction(async (tx) => {
        await tx.query('select 1 from collections where id = $1 for update', [g.id]);
        request = code(() =>
          setContributionsPaused(
            g.w.db,
            { collectionId: g.id, organizerId: g.organizer.id, paused },
            () => new Date(clock),
          ),
        );
        // PostgreSQL itself says that the request is waiting for this very transaction.
        for (let i = 0; ; i++) {
          const waiting = await tx.query(
            `select 1 from pg_locks
              where not granted and pg_backend_pid() = any(pg_blocking_pids(pid))`,
          );
          if (waiting.length > 0) break;
          assert.ok(i < 500, 'the request never waited for the lock');
          await sleep(10);
        }
        clock = closes;
      });
      assert.equal(await request, 'COLLECTION_CLOSED');
      assert.equal(await contributionsPaused(g.w.db, g.id), !paused, 'nothing changed');
      assert.deepEqual(await audits(g.w, g.id), before, 'and nothing was audited');
      await peer.close();
    }
  },
);

test(
  'many pauses and approvals at once: every payment is refused unsent or counted once',
  { skip: !PG },
  async () => {
    const g = await group();
    const peer = await openPeerDatabase(g.w.db as SqlClient);
    let refused = 0;
    let paid = 0;
    for (let i = 0; i < 8; i++) {
      const review = await g.prepare();
      const sent = g.w.chain.sent.length;
      const [result] = await Promise.all([
        code(() => g.approve(review)),
        sleep(i * 12).then(() =>
          setContributionsPaused(
            peer,
            { collectionId: g.id, organizerId: g.organizer.id, paused: true },
            () => new Date(g.w.chain.now * 1000),
          ),
        ),
      ]);
      if (result === null) paid += 1;
      else {
        assert.equal(result, 'CONTRIBUTIONS_PAUSED');
        refused += 1;
      }
      assert.equal(g.w.chain.sent.length - sent, result === null ? 1 : 0);
      const steps = (await history(g.w.db, review.requestId)).map((h) => h.event_type);
      assert.equal(steps.includes('signed'), result === null);
      await g.set(false);
    }
    assert.equal(paid + refused, 8);
    assert.equal((await loadAccounting(g.w.db, g.id)).collectedBase, BigInt(paid) * USDC);
    await peer.close();
  },
);

// ------------------------------------------------ the closing date and a payment on its way (D76)

test('PR9: deadline crossed after approval checks but before signed storage stops the payment', async () => {
  const g = await group();
  g.w.chain.now = g.deadlineUnix - 1;
  const review = await g.prepare();
  const sent = g.w.chain.sent.length;
  const source = g.w.chain.sourceAccount.bind(g.w.chain);
  g.w.chain.sourceAccount = async (pk) => {
    g.w.chain.now = g.deadlineUnix;
    g.w.chain.sourceAccount = source;
    return source(pk);
  };
  const result = await code(() => g.approve(review));
  const request = await getChainRequest(g.w.db, review.requestId);
  assert.deepEqual(
    [result, request.status, request.hash === null, g.w.chain.sent.length - sent],
    ['COLLECTION_CLOSED', 'cancelled', true, 0],
  );
  const kept = await g.w.db.query<{ envelope: string | null }>(
    'select envelope from transaction_requests where id = $1',
    [review.requestId],
  );
  assert.equal(kept[0]!.envelope, null, 'no signed payment was kept');
  const steps = (await history(g.w.db, review.requestId)).map((h) => h.event_type);
  assert.ok(!steps.includes('signed'), steps.join());
  // The member's attempt is over, so nothing is left waiting; the refusal stands.
  assert.equal((await g.view()).attempts[0]!.state, 'not_sent');
  await refreshContributions(g.w.deps, g.ada.id, g.id);
  assert.equal(g.w.chain.sent.length, sent);
});

test('closed wins over a pause at the last moment too', async () => {
  const g = await group();
  const review = await g.prepare();
  const source = g.w.chain.sourceAccount.bind(g.w.chain);
  g.w.chain.sourceAccount = async (pk) => {
    await g.set(true);
    g.w.chain.now = g.deadlineUnix;
    g.w.chain.sourceAccount = source;
    return source(pk);
  };
  assert.equal(await code(() => g.approve(review)), 'COLLECTION_CLOSED');
  assert.equal(await g.status(review.requestId), 'cancelled');
});

test('a payment stored one second before closing is finished after it, and counted once', async () => {
  // Stored in time, then the closing date passes while it is being sent.
  const g = await group();
  g.w.chain.now = g.deadlineUnix - 1;
  const review = await g.prepare();
  const send = g.w.chain.send.bind(g.w.chain);
  g.w.chain.send = async (tx) => {
    g.w.chain.send = send;
    g.w.chain.now = g.deadlineUnix;
    return send(tx);
  };
  const sent = g.w.chain.sent.length;
  assert.equal((await g.approve(review)).state, 'credited');
  assert.equal(g.w.chain.sent.length, sent + 1);

  // Stored in time, but the answer was lost: recovery after closing sends the identical transaction.
  const h = await group();
  h.w.chain.now = h.deadlineUnix - 1;
  const lost = await h.prepare();
  h.w.chain.sendMode = 'throw';
  assert.equal((await h.approve(lost)).state, 'uncertain');
  const { hash } = await getChainRequest(h.w.db, lost.requestId);
  h.w.chain.now = h.deadlineUnix + 1;
  h.w.chain.sendMode = 'ok';
  for (let i = 0; i < 2; i++) await refreshContributions(h.w.deps, h.ada.id, h.id);
  const after = await getChainRequest(h.w.db, lost.requestId);
  assert.deepEqual([after.status, after.hash], ['confirmed', hash]);
  assert.equal((await loadAccounting(h.w.db, h.id)).collectedBase, USDC);
  // Late direct money and the payout are untouched by any of this.
  h.w.chain.externalPayment(h.pot, 3n * USDC, nativeToScVal(1n, { type: 'u64' }));
  await checkCollection(h.w.deps, h.organizer.id, h.id);
  await h.release(h.ada, 'pr9-closed-release-01');
  assert.equal(h.w.chain.balances.get(h.recipient.wallet!), 4n * USDC);
});

for (const [row, held] of [
  ['collection', 'select 1 from collections where id = $1 for no key update'],
  ['payment request', 'select 1 from transaction_requests where id = $1 for no key update'],
] as const)
  test(
    `an approval that waits for the ${row} past the closing date is refused, unsent`,
    { skip: !PG },
    async () => {
      for (const crosses of [true, false]) {
        const g = await group();
        g.w.chain.now = g.deadlineUnix - 1;
        const review = await g.prepare();
        const sent = g.w.chain.sent.length;
        const peer = await openPeerDatabase(g.w.db as SqlClient);
        let approval: Promise<string | null> | undefined;
        await peer.transaction(async (tx) => {
          await tx.query(held, [row === 'collection' ? g.id : review.requestId]);
          approval = code(() => g.approve(review));
          // PostgreSQL itself says that storing the payment is what waits for this transaction.
          for (let i = 0; ; i++) {
            await tx.query('select pg_stat_clear_snapshot()');
            const waiting = await tx.query<{ query: string }>(
              `select a.query from pg_stat_activity a
                where pg_backend_pid() = any(pg_blocking_pids(a.pid))`,
            );
            if (waiting.length > 0) {
              assert.match(waiting[0]!.query, /for (share of c|update)/);
              break;
            }
            assert.ok(i < 500, 'the approval never waited for the lock');
            await sleep(10);
          }
          if (crosses) g.w.chain.now = g.deadlineUnix;
        });
        assert.equal(await approval, crosses ? 'COLLECTION_CLOSED' : null);
        const r = await getChainRequest(g.w.db, review.requestId);
        assert.deepEqual(
          [r.status, r.hash === null, g.w.chain.sent.length - sent],
          crosses ? ['cancelled', true, 0] : ['confirmed', false, 1],
        );
        await peer.close();
      }
    },
  );

async function closedWithNoMembers() {
  const w = await newWorld();
  opened.push(w);
  const today = w.chain.now;
  const made = (today - 3 * 86_400) * 1000;
  w.chain.now = made / 1000;
  const a = await activeCollection(
    w,
    { deadlineLocal: new Date(made + 2 * 86_400_000).toISOString().slice(0, 16) },
    made,
  );
  w.chain.now = today;
  await checkCollection(w.deps, a.organizer.id, a.id);
  const c = await getAccountCollection(w.db, a.id, a.organizer.id);
  assert.ok(c.deadlineUnix < today);
  return { w, a, c };
}

test('PR9: stale join page cannot create a new membership after closing', async () => {
  const { w, c } = await closedWithNoMembers();
  const person = await w.person('Bola', false);
  const result = await code(() =>
    joinCollection(w.db, { code: c.publicCode!, accountId: person.id }),
  );
  assert.equal(result, 'COLLECTION_CLOSED');
  assert.equal((await loadAccounting(w.db, c.id)).registeredMembers, 0);
});

test('PR9: an empty closed collection does not prompt the organizer to share a link', async () => {
  const { w, a, c } = await closedWithNoMembers();
  const facts = await accountCollectionSummary(w.db, a.id, a.organizer.id);
  const router = {} as ComponentProps<typeof AppRouterContext.Provider>['value'];
  const page = html(
    <AppRouterContext.Provider value={router}>
      <AccountCollection c={c} facts={facts} origin={null} closed live fx={null} />
    </AppRouterContext.Provider>,
  );
  assert.ok(!page.includes('Share the contribution link to start'));
  assert.ok(page.includes('Nobody joined before this collection closed.'));
});

test('PR9: a fully paid fixed member is not prompted to contribute after resume', async () => {
  const g = await group(undefined, { type: 'fixed', amount: '1600' });
  await g.approve(await g.prepare());
  await checkCollection(g.w.deps, g.ada.id, g.id);
  await g.set(true);
  await g.set(false);
  assert.equal((await g.view()).bounds?.allowed, false);
  const facts = await accountCollectionSummary(g.w.db, g.id, g.ada.id);
  assert.notEqual(summaryFromAccountCollection(facts, false).next.label, 'View and contribute');
});

// --------------------------------------------------------- joining and the closing date (D77)

test('joining ends at the closing date: refused without a trace; members keep their number', async () => {
  const g = await group();
  const at = (unix: number) => () => new Date(unix * 1000);
  const trace = async () =>
    JSON.stringify([
      await g.w.db.query('select next_member_number from collections where id = $1', [g.id]),
      await g.w.db.query('select member_number, user_id from members where collection_id = $1', [
        g.id,
      ]),
      await g.w.db.query('select count(*)::int as n from audit_log'),
    ]);
  const join = (p: Person, unix: number) =>
    joinCollection(g.w.db, { code: g.publicCode, accountId: p.id }, at(unix));
  const [bola, chidi] = [await g.w.person('Bola', false), await g.w.person('Chidi', false)];
  // A pause does not stop anyone from joining, up to the last second.
  await g.set(true);
  assert.deepEqual(
    [(await join(bola, g.deadlineUnix - 1)).memberNumber, (await g.view()).paused],
    [2, true],
  );
  const before = await trace();
  for (const unix of [g.deadlineUnix, g.deadlineUnix + 86_400])
    for (const who of [chidi, g.organizer, g.recipient])
      assert.equal(await code(() => join(who, unix)), 'COLLECTION_CLOSED');
  assert.equal(await trace(), before, 'no number used, no member, nothing audited');
  const again = await join(bola, g.deadlineUnix + 1);
  assert.deepEqual([again.memberNumber, again.created], [2, false]);
});

test('a join that waits for the lock past the closing date is refused', { skip: !PG }, async () => {
  for (const crosses of [true, false]) {
    const g = await group();
    const bola = await g.w.person('Bola', false);
    const peer = await openPeerDatabase(g.w.db as SqlClient);
    let clock = g.deadlineUnix * 1000 - 1;
    let request: Promise<string | null> | undefined;
    await peer.transaction(async (tx) => {
      await tx.query('select 1 from collections where id = $1 for update', [g.id]);
      request = code(() =>
        joinCollection(g.w.db, { code: g.publicCode, accountId: bola.id }, () => new Date(clock)),
      );
      for (let i = 0; ; i++) {
        const waiting = await tx.query(
          `select 1 from pg_locks
              where not granted and pg_backend_pid() = any(pg_blocking_pids(pid))`,
        );
        if (waiting.length > 0) break;
        assert.ok(i < 500, 'the request never waited for the lock');
        await sleep(10);
      }
      if (crosses) clock += 1;
    });
    assert.equal(await request, crosses ? 'COLLECTION_CLOSED' : null);
    assert.equal((await loadAccounting(g.w.db, g.id)).registeredMembers, crosses ? 1 : 2);
    await peer.close();
  }
});

// ------------------------------------------------------------ what each member is asked for

test('the next step offers paying only while the amount rule is known to allow it', async () => {
  const label = async (g: Awaited<ReturnType<typeof group>>, p: Person) => {
    const facts = await accountCollectionSummary(g.w.db, g.id, p.id);
    return [facts.mayPay, summaryFromAccountCollection(facts, false).next.label];
  };
  const pay = async (g: Awaited<ReturnType<typeof group>>, amount: bigint) => {
    g.w.chain.externalPayment(g.pot, amount, nativeToScVal(1n, { type: 'u64' }));
    await checkCollection(g.w.deps, g.ada.id, g.id);
  };
  const fixed = await group(undefined, { type: 'fixed', amount: '1600' }); // 1 test USDC
  assert.deepEqual(await label(fixed, fixed.ada), [true, 'View and contribute']);
  await pay(fixed, USDC / 2n);
  assert.deepEqual(await label(fixed, fixed.ada), [true, 'View and contribute']);
  await fixed.set(true);
  assert.deepEqual(await label(fixed, fixed.ada), [true, 'View collection']);
  await fixed.set(false);
  await pay(fixed, USDC); // half of it more than asked
  assert.deepEqual(await label(fixed, fixed.ada), [false, 'View collection']);
  assert.deepEqual(await label(fixed, fixed.recipient), [null, 'View collection']);
  // Late money after a payout is still everyone's to send on.
  await fixed.release(fixed.organizer, 'pr9-next-release-01');
  await pay(fixed, USDC);
  assert.deepEqual(await label(fixed, fixed.ada), [false, 'Send the money on']);
  // Reaching a minimum never ends top-ups, and Flexible has no amount to reach.
  for (const terms of [
    { type: 'minimum', amount: '1600' },
    { type: 'flexible', amount: '' },
  ]) {
    const g = await group(undefined, terms);
    await pay(g, 5n * USDC);
    assert.deepEqual(await label(g, g.ada), [true, 'View and contribute']);
  }
});

test('below a minimum the shortfall is asked for, not an optional top-up', async () => {
  const g = await group(undefined, { type: 'minimum', amount: '2000' }); // 1.25 test USDC
  const says = async (paused = false) => {
    const v = await g.view();
    return boundsText('minimum', v.bounds!, BigInt(v.member!.paidBase), paused);
  };
  assert.equal(await says(), 'Pay at least 1.25 test USDC. You can add more later.');
  assert.equal(await says(true), 'The minimum is 1.25 test USDC.');
  const pay = async (amount: bigint) => {
    g.w.chain.externalPayment(g.pot, amount, nativeToScVal(1n, { type: 'u64' }));
    await checkCollection(g.w.deps, g.ada.id, g.id);
  };
  await pay(USDC);
  assert.equal((await g.view()).bounds!.outstandingBase, '2500000');
  assert.equal(
    await says(),
    'You are 0.25 test USDC short of the minimum. Pay at least 0.25 test USDC to reach it.',
  );
  assert.equal(await says(true), 'You are 0.25 test USDC short of the minimum.');
  // Even the smallest shortfall is one, and only that is asked for.
  await pay(USDC / 4n - 1n);
  assert.equal(
    await says(),
    'You are 0.0000001 test USDC short of the minimum. Pay at least 0.0000001 test USDC to reach it.',
  );
  await pay(1n);
  assert.equal(await says(), 'You have reached the minimum. Optional top-up, from 0.01 test USDC.');
  assert.equal(await says(true), 'You have reached the minimum.');
  const fixed = { minBase: '0', maxBase: '0', allowed: false, outstandingBase: '0' };
  assert.match(boundsText('fixed', fixed, USDC, true)!, /^You have paid the full amount/);
  const flexible = { minBase: '100000', maxBase: null, allowed: true, outstandingBase: null };
  assert.equal(boundsText('flexible', flexible, 0n, true), null);
  assert.match(boundsText('flexible', flexible, USDC, false)!, /^Any amount you choose/);
});

test('words: paying after a payout and below the minimum depends on the pause', () => {
  const open = html(<ClosingNote recipient="Nafiu" closed={false} />);
  assert.match(open, /keep paying after one, except while the organizer has paused contributions/);
  const closed = html(<ClosingNote recipient="Nafiu" closed />);
  assert.ok(!/keep paying/.test(closed));
  const answer = (id: string) => FAQ.find((f) => f.id === id)!.a.join(' ');
  assert.match(answer('below-minimum'), /except while the organizer has paused contributions/);
  assert.match(answer('abroad'), /homepage and in the demo use fixed, illustrative rates/);
});
