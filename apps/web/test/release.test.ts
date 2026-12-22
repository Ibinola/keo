// Guided release (payout, D04, D53) end to end against the in-memory chain with software passkeys.
// Offline: Keo's own rules and the fake pot's D04 rule, not Testnet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { StrKey, nativeToScVal } from '@stellar/stellar-sdk';
import {
  getChainCollection,
  getChainRequest,
  joinCollection,
  loadAccounting,
  type Db,
} from '@keo/db';
import { checkCollection } from '../src/server/chain/contribute';
import { syncPot } from '../src/server/chain/indexer';
import {
  FIRST_RECIPIENT_MAX_FEE,
  RELEASE_MAX_FEE,
  approveRelease,
  checkReleaseCall,
  prepareRelease,
  refreshReleases,
  releaseCall,
  releaseView,
  type PreparedRelease,
} from '../src/server/chain/release';
import { WEBAUTHN, activeCollection, code, sign, world, type Person, type World } from './world';

const USDC = 10_000_000n;
let keys = 0;
const ik = () => `release-key-${String(++keys).padStart(8, '0')}`;

async function join(db: Db, id: string, p: Person) {
  const c = (
    await db.query<{ public_code: string }>('select public_code from collections where id = $1', [
      id,
    ])
  )[0]!;
  return joinCollection(db, { code: c.public_code, accountId: p.id });
}

const prepare = (w: World, p: Person, id: string, key = ik()) =>
  prepareRelease(w.deps, {
    accountId: p.id,
    collectionId: id,
    idempotencyKey: key,
    rpId: 'localhost',
  });

const approve = (w: World, p: Person, prep: PreparedRelease) =>
  approveRelease(w.deps, {
    accountId: p.id,
    requestId: prep.requestId,
    response: sign(p, prep.challenge),
    webauthn: WEBAUTHN,
  });

/** An active collection holding `amount` paid to member 1 (Ada), indexed. */
async function funded(amount = 3n * USDC) {
  const w = await world();
  const a = await activeCollection(w);
  const ada = await w.person('Ada');
  await join(w.db, a.id, ada);
  w.chain.externalPayment(a.pot, amount, nativeToScVal(1n, { type: 'u64' }));
  await checkCollection(w.deps, ada.id, a.id); // verifies, opens the pot index, reconciles
  return { w, ...a, ada };
}

const pastDeadline = async (w: World, id: string) => {
  // Clock only: the fake would otherwise jump millions of ledgers past its 10,000-ledger scan window.
  w.chain.now = (await getChainCollection(w.db, id)).deadlineUnix + 10;
};

test('policy: only release on this pot, with the caller wallet as its one argument', () => {
  const pot = StrKey.encodeContract(randomBytes(32));
  const caller = StrKey.encodeContract(randomBytes(32));
  checkReleaseCall(releaseCall(pot, caller), pot, caller);
  const other = StrKey.encodeContract(randomBytes(32));
  assert.throws(() => checkReleaseCall(releaseCall(other, caller), pot, caller), /POLICY_REJECTED/);
  assert.throws(() => checkReleaseCall(releaseCall(pot, other), pot, caller), /POLICY_REJECTED/);
  assert.equal(RELEASE_MAX_FEE, 2_000_000);
});

test('before the deadline only the organizer releases; it pays the whole balance to the recipient once', async () => {
  const { w, id, pot, organizer, recipient, ada } = await funded();
  // A member and the recipient are refused before the deadline (D04), nothing prepared.
  assert.equal(await code(() => prepare(w, ada, id)), 'RELEASE_NOT_ALLOWED');
  assert.equal(await code(() => prepare(w, recipient, id)), 'RELEASE_NOT_ALLOWED');
  const before = (await releaseView(w.deps, ada.id, id)).decision;
  assert.deepEqual(before, { allowed: false, reason: 'organizer-only-before-deadline' });

  // A payment counted after the last check makes the stored balance stale: no amount is shown.
  w.chain.externalPayment(pot, USDC, nativeToScVal(1n, { type: 'u64' }));
  await syncPot(w.deps, pot);
  const stale = await releaseView(w.deps, organizer.id, id);
  assert.equal(stale.balanceBase, null);
  assert.equal(stale.decision, null);
  await checkCollection(w.deps, organizer.id, id);
  assert.equal((await releaseView(w.deps, organizer.id, id)).balanceBase, (4n * USDC).toString());

  const prep = await prepare(w, organizer, id);
  assert.equal(prep.review.amountBase, (4n * USDC).toString());
  assert.equal(prep.review.recipient, recipient.wallet);
  assert.equal(prep.review.caller, organizer.wallet);
  assert.equal(prep.review.reason, 'organizer-before-deadline');
  const sent = w.chain.sent.length;
  const r = await approve(w, organizer, prep);
  assert.equal(r.state, 'done');
  assert.equal(w.chain.sent.length, sent + 1);
  assert.equal(w.chain.balances.get(pot), 0n);
  assert.equal(w.chain.balances.get(recipient.wallet!), 4n * USDC);

  // Indexed once, reconciled, and visible to every role as a payout with its hash.
  const acc = await loadAccounting(w.db, id);
  assert.equal(acc.releasedBase, 4n * USDC);
  assert.equal(acc.heldBase, 0n);
  const v = await releaseView(w.deps, ada.id, id);
  assert.equal(v.payouts.length, 1);
  assert.equal(v.payouts[0]!.amountBase, (4n * USDC).toString());
  assert.equal(v.payouts[0]!.txHash, (await getChainRequest(w.db, prep.requestId)).hash);
  assert.equal(v.balanceBase, '0');
  assert.deepEqual(v.decision, { allowed: false, reason: 'nothing-to-release' });

  // A zero balance unlocks nothing: the organizer cannot "release" again.
  assert.equal(await code(() => prepare(w, organizer, id)), 'NOTHING_TO_RELEASE');
});

test('after the first payout anyone may release late funds; after the deadline anyone may release', async () => {
  const { w, id, pot, organizer, recipient, ada } = await funded();
  await approve(w, organizer, await prepare(w, organizer, id));
  // Late funds arrive after the first payout: a member may now release them (D04).
  w.chain.externalPayment(pot, USDC, nativeToScVal(1n, { type: 'u64' }));
  const late = await prepare(w, ada, id);
  assert.equal(late.review.reason, 'late-funds');
  assert.equal((await approve(w, ada, late)).state, 'done');
  assert.equal(w.chain.balances.get(recipient.wallet!), 4n * USDC);

  // Another collection, no payout yet: after the deadline a member may release.
  const b = await funded(2n * USDC);
  await pastDeadline(b.w, b.id);
  const prep = await prepare(b.w, b.ada, b.id);
  assert.equal(prep.review.reason, 'after-deadline');
  assert.equal((await approve(b.w, b.ada, prep)).state, 'done');
  assert.equal(b.w.chain.balances.get(b.recipient.wallet!), 2n * USDC);
});

test('a balance change between review and approval withdraws the release unsigned', async () => {
  const { w, id, pot, organizer } = await funded();
  const prep = await prepare(w, organizer, id);
  w.chain.externalPayment(pot, USDC, nativeToScVal(1n, { type: 'u64' }));
  const sent = w.chain.sent.length;
  assert.equal(await code(() => approve(w, organizer, prep)), 'TERMS_MISMATCH');
  assert.equal(w.chain.sent.length, sent);
  assert.equal((await getChainRequest(w.db, prep.requestId)).status, 'cancelled');
  // A fresh review shows the new balance and goes through.
  const again = await prepare(w, organizer, id);
  assert.equal(again.review.amountBase, (4n * USDC).toString());
  assert.equal((await approve(w, organizer, again)).state, 'done');
});

test('fees above the cap are refused before sending; an in-flight release blocks another', async () => {
  const { w, id, organizer, ada } = await funded();
  const prep = await prepare(w, organizer, id);
  w.chain.fees.release = RELEASE_MAX_FEE + 1; // the price rose after the review
  const sent = w.chain.sent.length;
  assert.equal(await code(() => approve(w, organizer, prep)), 'POLICY_REJECTED');
  assert.equal(w.chain.sent.length, sent);

  w.chain.fees.release = 600_000;
  w.chain.sendMode = 'drop'; // sent, but the network has not included it yet
  const r = await approve(w, organizer, await prepare(w, organizer, id));
  assert.notEqual(r.state, 'done');
  await pastDeadline(w, id);
  assert.equal(await code(() => prepare(w, ada, id)), 'TRANSACTION_UNCERTAIN');
});

test('two approved releases at once: exactly one sends, the other is withdrawn unsigned', async () => {
  const { w, id, organizer, recipient, ada } = await funded();
  await pastDeadline(w, id); // anyone may release: the organizer and Ada both review
  const a = await prepare(w, organizer, id);
  const b = await prepare(w, ada, id);
  const sent = w.chain.sent.length;
  const [ra, rb] = await Promise.allSettled([approve(w, organizer, a), approve(w, ada, b)]);
  const done = [ra, rb].filter((r) => r.status === 'fulfilled' && r.value.state === 'done');
  assert.equal(done.length, 1, 'one release goes through');
  assert.equal(w.chain.sent.length, sent + 1, 'only one transaction reaches the network');
  const loser = ra.status === 'rejected' ? ra : rb;
  assert.equal(loser.status, 'rejected');
  assert.equal(loser.reason.code, 'NOTHING_TO_RELEASE');
  assert.equal(w.chain.balances.get(recipient.wallet!), 3n * USDC);
  // The payout is indexed once and the totals add up: 3.00 in, 3.00 out, 0 held.
  const acc = await loadAccounting(w.db, id);
  assert.equal(acc.releasedBase, 3n * USDC);
  assert.equal(acc.heldBase, 0n);
  const v = await releaseView(w.deps, ada.id, id);
  assert.equal(v.payouts.length, 1);
  assert.equal(v.othersInFlight, false);
});

test('a duplicate approval of the same release sends once', async () => {
  const { w, id, organizer, recipient } = await funded();
  const prep = await prepare(w, organizer, id);
  const sent = w.chain.sent.length;
  const results = await Promise.allSettled([
    approve(w, organizer, prep),
    approve(w, organizer, prep),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(w.chain.sent.length, sent + 1);
  assert.equal(w.chain.balances.get(recipient.wallet!), 3n * USDC);
});

test('another person’s release in flight is shown to others and blocks their review', async () => {
  const { w, id, organizer, ada } = await funded();
  w.chain.sendMode = 'drop'; // sent, not yet included
  await approve(w, organizer, await prepare(w, organizer, id));
  const v = await releaseView(w.deps, ada.id, id);
  assert.equal(v.othersInFlight, true);
  assert.equal((await releaseView(w.deps, organizer.id, id)).othersInFlight, false);
  await pastDeadline(w, id);
  assert.equal(await code(() => prepare(w, ada, id)), 'TRANSACTION_UNCERTAIN');
});

test('an unsettled release is settled by its hash for anyone, never re-signed, paid once', async () => {
  const { w, id, organizer, recipient, ada } = await funded();
  w.chain.sendMode = 'drop'; // sent, but the network has not included it (e.g. the server restarted)
  const before = w.chain.sent.length;
  const r = await approve(w, organizer, await prepare(w, organizer, id));
  assert.notEqual(r.state, 'done');
  assert.equal((await releaseView(w.deps, ada.id, id)).othersInFlight, true);
  // Ada presses "Check now" (it settles open releases): recovery resends only the identical
  // envelope, so there is one distinct transaction and one payout.
  w.chain.sendMode = 'ok';
  await refreshReleases(w.deps, ada.id, id);
  await refreshReleases(w.deps, ada.id, id);
  assert.equal(new Set(w.chain.sent.slice(before)).size, 1, 'never re-signed');
  assert.equal((await releaseView(w.deps, organizer.id, id)).requests[0]!.state, 'done');
  assert.equal(w.chain.balances.get(recipient.wallet!), 3n * USDC);
  const v = await releaseView(w.deps, ada.id, id);
  assert.equal(v.othersInFlight, false);
  assert.equal(v.payouts.length, 1);
  assert.equal((await loadAccounting(w.db, id)).releasedBase, 3n * USDC);
});

test('first post-deadline recipient release accepts B2 fee only within its bounded allowance', async () => {
  const { w, id, recipient, ada, pot } = await funded(USDC);
  assert.equal(FIRST_RECIPIENT_MAX_FEE, 8_000_000);
  await pastDeadline(w, id);
  const count = w.chain.sent.length;
  const refuse = async (person: Person, fee: number) => {
    // Too dear already at the review: refused before a passkey, under the same cap (D65).
    w.chain.fees.release = fee;
    assert.equal(await code(() => prepare(w, person, id)), 'POLICY_REJECTED');
    // Too dear only after the review: the final check still refuses it.
    w.chain.fees.release = 600_000;
    const review = await prepare(w, person, id);
    w.chain.fees.release = fee;
    assert.equal(await code(() => approve(w, person, review)), 'POLICY_REJECTED');
    const request = await getChainRequest(w.db, review.requestId);
    assert.equal(request.status, 'cancelled');
    assert.equal(request.hash, null);
  };
  await refuse(ada, 6_042_823);
  await refuse(recipient, FIRST_RECIPIENT_MAX_FEE + 1);
  assert.equal(w.chain.sent.length, count);
  w.chain.fees.release = 6_042_823;
  const review = await prepare(w, recipient, id);
  assert.equal(review.review.reason, 'after-deadline');
  assert.equal((await approve(w, recipient, review)).state, 'done');
  assert.equal(w.chain.balances.get(pot), 0n);
  w.chain.externalPayment(pot, USDC, nativeToScVal(1n, { type: 'u64' }));
  await refuse(recipient, RELEASE_MAX_FEE + 1);
  assert.equal(w.chain.sent.length, count + 1);
});
