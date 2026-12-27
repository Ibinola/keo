// The scenarios the 23 Dec beta left unverified, and what its feedback changed on screen
// (docs/beta-feedback.md). Offline: the in-memory chain and software passkeys, not Testnet and not
// a phone. A pass here is automated evidence only.
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { nativeToScVal } from '@stellar/stellar-sdk';
import { renderToStaticMarkup as html } from 'react-dom/server';
import {
  accountCollectionSummary,
  getAccountCollection,
  getChainCollection,
  inviteRecipient,
  joinCollection,
  loadAccounting,
  readRecipientInvitation,
  respondToRecipientInvitation,
  setArchived,
  type SqlClient,
} from '@keo/db';
import { DeclinedInvitation } from '../src/components/chain/ChainSteps';
import { CollectionProgress } from '../src/components/contribute/CollectionTerms';
import {
  openRequests,
  ReleasePanel,
  type ReleaseViewData,
} from '../src/components/contribute/ReleasePanel';
import { ContributorList } from '../src/components/organizer/ContributorList';
import { summaryFromAccountCollection } from '../src/lib/collections';
import { prepareApproval } from '../src/server/chain/activation';
import {
  approveContribution,
  checkCollection,
  contributionsView,
  prepareContribution,
} from '../src/server/chain/contribute';
import { approveRelease, prepareRelease, releaseView } from '../src/server/chain/release';
import {
  WEBAUTHN,
  activeCollection,
  approveAs,
  code,
  lockCollection,
  sign,
  world as newWorld,
  type Person,
  type World,
} from './world';

const USDC = 10_000_000n;
const opened: World[] = [];
const world = async () => {
  const w = await newWorld();
  opened.push(w);
  return w;
};
afterEach(async () => {
  for (const w of opened.splice(0)) await (w.db as SqlClient).close();
});

/** An open collection with its two people, and `names` joined and funded in that order. */
async function group(over: Parameters<typeof activeCollection>[1], ...names: string[]) {
  const w = await world();
  const a = await activeCollection(w, over);
  const publicCode = (await getAccountCollection(w.db, a.id, a.organizer.id)).publicCode!;
  const join = (p: Person) => joinCollection(w.db, { code: publicCode, accountId: p.id });
  const people: Person[] = [];
  for (const n of names) {
    const p = await w.person(n);
    await join(p);
    w.chain.balances.set(p.wallet!, 100n * USDC);
    people.push(p);
  }
  await checkCollection(w.deps, a.organizer.id, a.id);
  const direct = async (member: bigint, amount: bigint) => {
    w.chain.externalPayment(a.pot, amount, nativeToScVal(member, { type: 'u64' }));
    await checkCollection(w.deps, a.organizer.id, a.id);
  };
  const pay = {
    prepare: (p: Person, amount: bigint, key: string) =>
      prepareContribution(w.deps, {
        accountId: p.id,
        collectionId: a.id,
        amountBase: String(amount),
        idempotencyKey: key,
        rpId: 'localhost',
      }),
    approve: (p: Person, r: { requestId: string; challenge: string }) =>
      approveContribution(w.deps, {
        accountId: p.id,
        requestId: r.requestId,
        response: sign(p, r.challenge),
        webauthn: WEBAUTHN,
      }),
  };
  const release = {
    prepare: (p: Person, key: string) =>
      prepareRelease(w.deps, {
        accountId: p.id,
        collectionId: a.id,
        idempotencyKey: key,
        rpId: 'localhost',
      }),
    approve: (p: Person, r: { requestId: string; challenge: string }) =>
      approveRelease(w.deps, {
        accountId: p.id,
        requestId: r.requestId,
        response: sign(p, r.challenge),
        webauthn: WEBAUTHN,
      }),
  };
  const { deadlineUnix } = await getChainCollection(w.db, a.id);
  return { w, ...a, people, join, direct, pay, release, deadlineUnix };
}

// ------------------------------------------------------------ scenarios the beta did not settle

test('below the minimum: only a direct payment can do it, it counts, and Keo then asks for the rest', async () => {
  const g = await group({ type: 'minimum', amount: '800' }, 'Ada'); // 0.50 test USDC at the demo rate
  const ada = g.people[0]!;
  assert.equal(
    await code(() => g.pay.prepare(ada, 4_999_999n, 'below-minimum-0001')),
    'CONTRIBUTION_TOO_LOW',
  );
  await g.direct(1n, 2_000_000n);
  let acc = await loadAccounting(g.w.db, g.id);
  assert.deepEqual(
    [acc.members[0]!.status, acc.members[0]!.outstandingBase, acc.contributorCount],
    ['below-minimum', 3_000_000n, 1],
  );
  assert.deepEqual([acc.meetingRuleCount, acc.collectedBase], [0, 2_000_000n]);
  assert.equal(
    (await contributionsView(g.w.deps, ada.id, g.id)).bounds!.minBase,
    '3000000',
    'the next payment has to reach the minimum',
  );
  assert.equal(
    await code(() => g.pay.prepare(ada, 2_999_999n, 'below-minimum-0002')),
    'CONTRIBUTION_TOO_LOW',
  );
  await g.pay.approve(ada, await g.pay.prepare(ada, 3_000_000n, 'below-minimum-0003'));
  acc = await loadAccounting(g.w.db, g.id);
  assert.deepEqual(
    [acc.members[0]!.status, acc.members[0]!.payments, acc.contributorCount, acc.collectedBase],
    ['complete', 2, 1, 5_000_000n],
  );
});

test('first payout: a recipient who also contributes still waits for the organizer or the closing date', async () => {
  const g = await group({ type: 'flexible', amount: '' }, 'Ada');
  await g.join(g.recipient);
  await g.direct(1n, USDC);
  await g.direct(2n, USDC);
  for (const [i, who] of [g.recipient, g.people[0]!].entries()) {
    assert.equal(
      await code(() => g.release.prepare(who, `first-payout-0000${i}`)),
      'RELEASE_NOT_ALLOWED',
    );
    assert.deepEqual((await releaseView(g.w.deps, who.id, g.id)).decision, {
      allowed: false,
      reason: 'organizer-only-before-deadline',
    });
  }
  // After the closing date the recipient can do it themself, and Keo takes no more payments.
  g.w.chain.now = g.deadlineUnix;
  assert.equal(
    await code(() => g.pay.prepare(g.people[0]!, USDC, 'after-closing-0001')),
    'COLLECTION_CLOSED',
  );
  const r = await g.release.prepare(g.recipient, 'after-closing-payout');
  assert.equal(r.review.reason, 'after-deadline');
  assert.equal((await g.release.approve(g.recipient, r)).state, 'done');
  assert.equal(g.w.chain.balances.get(g.recipient.wallet!), 2n * USDC);
});

test('a lost answer: repeating a payment or a payout that went through never sends it again', async () => {
  const g = await group({ type: 'flexible', amount: '' }, 'Ada');
  const ada = g.people[0]!;
  // The server finished; the browser never heard. It keeps its key and tries everything again.
  const p = await g.pay.prepare(ada, USDC, 'lost-answer-pay-01');
  assert.equal((await g.pay.approve(ada, p)).state, 'credited');
  const sent = g.w.chain.sent.length;
  assert.equal(await code(() => g.pay.approve(ada, p)), 'TRANSACTION_STATE');
  assert.equal(
    await code(() => g.pay.prepare(ada, USDC, 'lost-answer-pay-01')),
    'TRANSACTION_STATE',
  );
  assert.equal(g.w.chain.sent.length, sent);
  let acc = await loadAccounting(g.w.db, g.id);
  assert.deepEqual([acc.collectedBase, acc.memberPaymentCount], [USDC, 1]);
  // What the page reads when it is back online: the payment, counted.
  const seen = (await contributionsView(g.w.deps, ada.id, g.id)).attempts;
  assert.deepEqual(
    seen.map((a) => [a.requestId, a.state]),
    [[p.requestId, 'credited']],
  );

  const r = await g.release.prepare(g.organizer, 'lost-answer-out-01');
  assert.equal((await g.release.approve(g.organizer, r)).state, 'done');
  const after = g.w.chain.sent.length;
  assert.equal(await code(() => g.release.approve(g.organizer, r)), 'TRANSACTION_STATE');
  assert.notEqual(await code(() => g.release.prepare(g.organizer, 'lost-answer-out-01')), null);
  assert.equal(g.w.chain.sent.length, after);
  acc = await loadAccounting(g.w.db, g.id);
  assert.deepEqual([acc.releasedBase, acc.heldBase], [USDC, 0n]);
});

test('archive: the recipient and a contributor each put away their own copy only', async () => {
  const g = await group({ type: 'flexible', amount: '' }, 'Ada');
  const ada = g.people[0]!;
  await g.direct(1n, USDC);
  await g.release.approve(g.organizer, await g.release.prepare(g.organizer, 'archive-payout-01'));
  await checkCollection(g.w.deps, g.organizer.id, g.id);
  const everyone = [g.organizer, g.recipient, ada];
  const see = async (closed = true) =>
    Promise.all(
      everyone.map(async (p) => {
        const s = summaryFromAccountCollection(
          await accountCollectionSummary(g.w.db, g.id, p.id),
          closed,
        );
        return [s.tab, s.archived, s.mayArchive];
      }),
    );
  const put = (p: Person, archived: boolean, now = new Date((g.deadlineUnix + 60) * 1000)) =>
    setArchived(g.w.db, { collectionId: g.id, accountId: p.id, archived }, now);
  // While it is open nobody can, whatever their role.
  assert.deepEqual(
    (await see(false)).map((s) => s[2]),
    [false, false, false],
  );
  for (const p of everyone)
    assert.equal(await code(() => put(p, true, new Date())), 'ARCHIVE_REFUSED');
  assert.deepEqual(await see(), Array(3).fill(['history', false, true]));
  await put(g.recipient, true);
  await put(ada, true);
  assert.deepEqual(
    (await see()).map((s) => s[1]),
    [false, true, true],
  );
  // It is still theirs to open, with the same figures, and restoring is theirs too.
  const c = await getAccountCollection(g.w.db, g.id, g.recipient.id);
  assert.deepEqual([c.view.roles.recipient, c.view.aggregate.releasedBase], [true, USDC]);
  await put(g.recipient, false);
  assert.deepEqual(
    (await see()).map((s) => s[1]),
    [false, false, true],
  );
});

test('replacing an invitation shuts out the old link and whoever had joined with it', async () => {
  const w = await world();
  const organizer = await w.person('Dorcas');
  const first = await w.person('Tunde');
  const second = await w.person('Nafiu');
  const id = await lockCollection(w.db, organizer.id);
  const invite = () =>
    inviteRecipient(w.db, { collectionId: id, organizerId: organizer.id, ttlSeconds: 3600 });
  const join = (token: string, who: Person) =>
    respondToRecipientInvitation(w.db, { token, accountId: who.id, decision: 'bind' });
  const accept = (who: Person) =>
    prepareApproval(w.deps, {
      accountId: who.id,
      collectionId: id,
      operation: 'factory.accept',
      rpId: 'localhost',
    });
  const old = await invite();
  await join(old.token, first);
  const prepared = await accept(first); // reviewed, not yet approved
  const fresh = await invite();
  assert.equal(await code(() => join(old.token, second)), 'INVITATION_INVALID');
  assert.equal(await code(() => join(old.token, first)), 'INVITATION_INVALID');
  assert.equal((await readRecipientInvitation(w.db, old.token, first.id)).boundToYou, false);
  assert.equal(await code(() => accept(first)), 'FORBIDDEN');
  const sent = w.chain.sent.length;
  assert.notEqual(await code(() => approveAs(w, first, prepared)), null);
  assert.equal(w.chain.sent.length, sent, 'an approval reviewed under the old link sends nothing');
  await join(fresh.token, second);
  await approveAs(w, second, await accept(second));
  const c = await getChainCollection(w.db, id);
  assert.deepEqual([c.state, c.recipientId], ['accepted', second.id]);
});

test('a joined recipient cannot accept after the closing date, and is told why (F10)', async () => {
  const w = await world();
  const organizer = await w.person('Dorcas');
  const recipient = await w.person('Nafiu');
  const id = await lockCollection(w.db, organizer.id);
  const { token } = await inviteRecipient(w.db, {
    collectionId: id,
    organizerId: organizer.id,
    ttlSeconds: 3600,
  });
  await respondToRecipientInvitation(w.db, {
    token,
    accountId: recipient.id,
    decision: 'bind',
  });
  w.chain.now = (await getChainCollection(w.db, id)).deadlineUnix;
  assert.equal(
    await code(() =>
      prepareApproval(w.deps, {
        accountId: recipient.id,
        collectionId: id,
        operation: 'factory.accept',
        rpId: 'localhost',
      }),
    ),
    'DEADLINE_PASSED',
  );
});

// ------------------------------------------------------------ what the feedback changed on screen

const text = (s: string) =>
  s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;/g, '’')
    .replace(/\s+/g, ' ')
    .trim();

test('contributed, paid in full, joined and expected are separate facts (F01, F07, D78)', async () => {
  const g = await group({ type: 'fixed', amount: '3200', expectedMembers: '2' }, 'Ada', 'Bola');
  /** The people part of the page, as this account sees it, and how full its one bar is. */
  const page = async (who: Person) => {
    const c = await getAccountCollection(g.w.db, g.id, who.id);
    const out = html(<CollectionProgress c={c} fx={null} />);
    assert.ok(!/\d+ of (the )?2\b/.test(text(out)), 'never a count against the expected number');
    return {
      c,
      people: /\d+ (?:person|people) contributed.*/.exec(text(out))?.[0],
      bar: Number(/aria-valuenow="(\d+)"/.exec(out)?.[1]),
    };
  };
  const organizer = async () => {
    const { people, bar } = await page(g.organizer);
    return [people, bar];
  };

  // Fewer than expected have contributed: Ada in two goes, which is still one person.
  await g.direct(1n, USDC);
  await g.direct(1n, USDC);
  assert.deepEqual(await organizer(), [
    '1 person contributed Paid in full 1 Based on people who joined Joined 2 Joined, still to pay in full 1 Contributors expected 2',
    50,
  ]);
  // Exactly as many as expected, but Bola has paid only part.
  await g.direct(2n, USDC);
  assert.deepEqual(await organizer(), [
    '2 people contributed Paid in full 1 Based on people who joined Joined 2 Joined, still to pay in full 1 Contributors expected 2',
    50,
  ]);
  await g.direct(2n, USDC);
  assert.deepEqual(await organizer(), [
    '2 people contributed Paid in full 2 Based on people who joined Joined 2 Contributors expected 2',
    100,
  ]);
  // As many paid as were expected, and Dorcas has now joined without paying: the bar is not full.
  await g.join(g.organizer);
  assert.deepEqual(await organizer(), [
    '2 people contributed Paid in full 2 Based on people who joined Joined 3 Joined, still to pay in full 1 Contributors expected 2',
    66,
  ]);
  // Everyone else sees the same counts, but not how many are left.
  for (const who of [g.recipient, g.people[0]!]) {
    const seen = await page(who);
    assert.equal(
      seen.people,
      '2 people contributed Paid in full 2 Based on people who joined Joined 3 Contributors expected 2',
    );
    assert.equal(seen.c.view.accounting, null);
  }
  // More than expected: nobody is turned away.
  await g.direct(3n, 2n * USDC);
  assert.deepEqual(await organizer(), [
    '3 people contributed Paid in full 3 Based on people who joined Joined 3 Contributors expected 2',
    100,
  ]);

  // Payment counts are the organizer's: only their projection carries members at all.
  const { c } = await page(g.organizer);
  const list = text(html(<ContributorList type="fixed" acc={c.view.accounting!} />));
  assert.match(
    list,
    /Ada Member 1 2\.00 test USDC 2 payments Paid Bola Member 2 .* 2 payments Paid Dorcas .* 1 payment Paid/,
  );
});

const HASH = (n: string) => n.repeat(64);
const request = (over: Partial<ReleaseViewData['requests'][number]>) => ({
  requestId: 'r',
  state: 'done' as const,
  amountBase: '10000000',
  txHash: HASH('a'),
  createdAt: '2026-12-23T10:00:00.000Z',
  ...over,
});
const payout = (txHash: string, closedAt: string) => ({
  txHash,
  closedAt,
  ledger: 1,
  amountBase: '10000000',
});
const panel = (youReceive: boolean, over: Partial<ReleaseViewData> = {}) =>
  text(
    html(
      <ReleasePanel
        path="/x"
        recipientName="Tunde"
        youReceive={youReceive}
        recipient={'C' + 'A'.repeat(55)}
        release={{
          role: 'other',
          deadlineUnix: 1000,
          deadlinePassed: true,
          payouts: [],
          balanceBase: '10000000',
          decision: { allowed: true, reason: 'after-deadline' },
          requests: [],
          ...over,
        }}
        unsure={null}
        onSent={() => {}}
        onReviewed={() => {}}
        onView={() => {}}
        busy={null}
        run={async () => ({ ran: false, heldBy: 'check' })}
      />,
    ),
  );

test('each payout is listed once, and equal amounts can be told apart (F02)', () => {
  const payouts = [
    payout(HASH('b'), '2026-12-23T10:02:00.000Z'),
    payout(HASH('a'), '2026-12-23T09:00:00.000Z'),
  ];
  const requests = [
    request({ requestId: 'new', state: 'sent', txHash: HASH('c') }),
    request({ requestId: 'not indexed yet', txHash: HASH('d') }),
    request({ requestId: 'listed below', txHash: HASH('b') }),
    request({ requestId: 'broken', state: 'failed', txHash: HASH('e') }),
  ];
  assert.deepEqual(
    openRequests({ payouts, requests }).map((q) => q.requestId),
    ['new', 'not indexed yet', 'broken'],
    'only one that already has its receipt is left out',
  );
  const out = panel(false, { payouts, requests: [request({})] });
  assert.ok(!out.includes('reviewed'), out);
  assert.match(out, /payout 2 .* payout 1 /);
  assert.ok(out.includes('bbbbbb…bbbbbb') && out.includes('aaaaaa…aaaaaa'));
});

test('the recipient is spoken to as "you", everyone else sees the name (F12)', () => {
  const you = panel(true, { payouts: [payout(HASH('a'), '2026-12-23T09:00:00.000Z')] });
  assert.match(you, /Only you can receive this money/);
  assert.match(you, /only you can receive it/);
  assert.match(you, /Sent to you/);
  assert.ok(!/Tunde|the recipient/.test(you), you);
  const other = panel(false);
  assert.match(other, /Only Tunde can receive this money\. The recipient is fixed\./);
});

test('declining is confirmed on screen, with what it means (F17)', () => {
  const out = html(<DeclinedInvitation title="Weekend hangout" organizer="Michael" />);
  assert.match(out, /<h1 tabindex="-1">You declined this invitation<\/h1>/i);
  assert.match(text(out), /Michael can see that it was declined and can invite someone else/);
});
