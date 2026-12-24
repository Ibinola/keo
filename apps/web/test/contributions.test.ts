// Prompt 16: pot verification, the resumable indexer, reconciliation and guided payments, end to
// end against the in-memory chain with software passkeys. Offline: Keo's own rules, not Testnet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { Address, Keypair, StrKey, nativeToScVal, xdr } from '@stellar/stellar-sdk';
import {
  getChainRequest,
  getStream,
  joinCollection,
  latestPotVerification,
  latestReconciliation,
  loadAccounting,
  type Db,
} from '@keo/db';
import { CHAIN } from '../src/server/chain/policy';
import { verifyCollectionPot } from '../src/server/chain/verify';
import {
  FACTORY_STREAM,
  cursorCoverage,
  ensureFactoryStream,
  potStream,
  syncAll,
  syncPot,
  type StreamPass,
} from '../src/server/chain/indexer';
import { reconcilePot } from '../src/server/chain/reconcile';
import { MAX_BACKOFF_MS, POLL_MS, indexOnce, nextDelay } from '../src/server/chain/worker';
import {
  MAX_GUIDED_BASE,
  approveContribution,
  checkCollection,
  checkTransferCall,
  contributionsView,
  decodeMemberAddress,
  memberAddress,
  prepareContribution,
  refreshContributions,
  transferCall,
  type PreparedContribution,
} from '../src/server/chain/contribute';
import { WEBAUTHN, activeCollection, code, sign, world, type Person, type World } from './world';

const USDC = 10_000_000n; // 1 test USDC in base units (7 decimals)
let keys = 0;
const ik = () => `test-key-${String(++keys).padStart(8, '0')}`;

async function join(db: Db, id: string, p: Person, displayName?: string) {
  const c = (
    await db.query<{ public_code: string }>('select public_code from collections where id = $1', [
      id,
    ])
  )[0]!;
  return joinCollection(db, { code: c.public_code, accountId: p.id, displayName });
}

const prepare = (w: World, p: Person, id: string, amountBase: bigint | string, key = ik()) =>
  prepareContribution(w.deps, {
    accountId: p.id,
    collectionId: id,
    amountBase: String(amountBase),
    idempotencyKey: key,
    rpId: 'localhost',
  });

const pay = (w: World, p: Person, prep: PreparedContribution, over = {}) =>
  approveContribution(w.deps, {
    accountId: p.id,
    requestId: prep.requestId,
    response: sign(p, prep.challenge, over),
    webauthn: WEBAUTHN,
  });

/** An active Fixed (or other) collection with one joined, funded member. */
async function ready(over: Parameters<typeof activeCollection>[1] = {}) {
  const w = await world();
  const a = await activeCollection(w, over);
  const ada = await w.person('Ada');
  await join(w.db, a.id, ada);
  w.chain.balances.set(ada.wallet!, 100n * USDC);
  await checkCollection(w.deps, ada.id, a.id);
  return { w, ...a, ada };
}

// ---------------------------------------------------------------- addresses and policy

test('member addresses round-trip and the policy accepts only the exact transfer', () => {
  const realPot = 'CDLEQ3X5WPPQEZ6UJXZHYUNB2OUD7AAVKRNRDH4IF5NB6FBS5STHE26B';
  const w = memberAddress(realPot, 7);
  assert.match(w, /^W[A-Z2-7]{68}$/);
  assert.deepEqual(decodeMemberAddress(w), { pot: realPot, memberNumber: 7n });
  // The SDK reads the same pot and id from the W address.
  assert.equal(new Address(w).toString(), w);
  const payer = StrKey.encodeContract(randomBytes(32));
  const intent = { token: CHAIN.token, payer, pot: realPot, memberNumber: 7, amount: 5n * USDC };
  const call = transferCall(intent);
  checkTransferCall(call, intent);
  const bad = (over: Partial<typeof intent>, callOver: Partial<typeof intent> = {}) => {
    try {
      checkTransferCall(transferCall({ ...intent, ...callOver }), { ...intent, ...over });
      return null;
    } catch (e) {
      return (e as { code?: string }).code ?? 'raw';
    }
  };
  assert.equal(bad({}, { token: realPot }), 'POLICY_REJECTED'); // another contract
  assert.equal(bad({}, { memberNumber: 8 }), 'POLICY_REJECTED'); // another member
  assert.equal(
    bad({}, { pot: 'CBQJTPETDOARXJJMPGR6WLHH4FYO5ASCUCUZ3QKH23CTW4U4JOWWMTZ4' }),
    'POLICY_REJECTED',
  );
  assert.equal(bad({}, { amount: 5n * USDC + 1n }), 'POLICY_REJECTED'); // another amount
  assert.equal(bad({}, { payer: realPot }), 'POLICY_REJECTED'); // another payer
  assert.equal(
    bad({ amount: MAX_GUIDED_BASE + 1n }, { amount: MAX_GUIDED_BASE + 1n }),
    'POLICY_REJECTED',
  );
  assert.throws(() => memberAddress(realPot, 0), /POLICY_REJECTED/);
});

// ---------------------------------------------------------------- verification

test('verification: the active pot passes; tampering, wrong network and outages fail closed', async () => {
  const w = await world();
  const { id, pot, organizer } = await activeCollection(w);
  const v = await verifyCollectionPot(w.deps, id);
  assert.equal(v.pot, pot);
  assert.equal(v.proof.factoryWasmHash, CHAIN.factoryWasmHash);
  assert.equal(v.proof.asset, CHAIN.tokenAsset);
  assert.ok(v.createdLedger > 0);
  assert.equal((await latestPotVerification(w.db, id))!.status, 'verified');

  // The pot's configuration names another recipient: mismatch, recorded, nothing trusted.
  w.chain.configOverride.set(pot, { recipient: new Address(organizer.wallet!).toScVal() });
  assert.equal(await code(() => verifyCollectionPot(w.deps, id)), 'POT_UNVERIFIED');
  assert.equal((await latestPotVerification(w.db, id))!.status, 'mismatch');
  w.chain.configOverride.delete(pot);
  // Wrong decimals in the pot.
  w.chain.configOverride.set(pot, { decimals: xdr.ScVal.scvU32(6) });
  assert.equal(await code(() => verifyCollectionPot(w.deps, id)), 'POT_UNVERIFIED');
  w.chain.configOverride.delete(pot);
  // Different pot code at the address.
  w.chain.wasm.set(pot, '00'.repeat(32));
  assert.equal(await code(() => verifyCollectionPot(w.deps, id)), 'POT_UNVERIFIED');
  w.chain.wasm.set(pot, CHAIN.potWasmHash);
  // Another factory executable.
  w.chain.wasm.set(CHAIN.factory, '11'.repeat(32));
  assert.equal(await code(() => verifyCollectionPot(w.deps, id)), 'POT_UNVERIFIED');
  w.chain.wasm.set(CHAIN.factory, CHAIN.factoryWasmHash);
  // Not Testnet.
  w.chain.passphrase = 'Public Global Stellar Network ; September 2015';
  assert.equal(await code(() => verifyCollectionPot(w.deps, id)), 'POT_UNVERIFIED');
  assert.equal((await latestPotVerification(w.db, id))!.status, 'mismatch');
  w.chain.passphrase = CHAIN.network;
  // RPC outage: unavailable, not mismatch.
  w.chain.down = true;
  assert.equal(await code(() => verifyCollectionPot(w.deps, id)), 'POT_UNVERIFIED');
  assert.equal((await latestPotVerification(w.db, id))!.status, 'unavailable');
  w.chain.down = false;
  // Stored terms tampered with after activation: mismatch.
  await w.db.query(`alter table collections disable trigger collections_guard`);
  await w.db.query(`update collections set title = 'Changed' where id = $1`, [id]);
  await w.db.query(`alter table collections enable trigger collections_guard`);
  assert.equal(await code(() => verifyCollectionPot(w.deps, id)), 'POT_UNVERIFIED');
  assert.equal((await latestPotVerification(w.db, id))!.status, 'mismatch');
});

// ---------------------------------------------------------------- indexer and reconciliation

test('indexer: D16 buckets, releases, failed calls, replay and restart never double-count', async () => {
  const { w, id, pot, ada, organizer } = await ready();
  const ext = (amount: bigint, muxed?: xdr.ScVal | null) =>
    w.chain.externalPayment(pot, amount, muxed);
  ext(USDC, nativeToScVal(1n, { type: 'u64' })); // member 1 (Ada), paid outside Keo
  ext(2n * USDC, nativeToScVal(99n, { type: 'u64' })); // unregistered number: unknown member
  ext(3n * USDC, xdr.ScVal.scvString('Rebalance')); // non-numeric muxed id: Unassigned
  ext(4n * USDC); // plain C address: Unassigned
  // Another token's transfer to the pot: another asset, never in the USDC total.
  w.chain.ledger += 1;
  w.chain.emitTransfer({
    token: 'CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75',
    asset: 'KEOTEST:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
    from: Keypair.random().publicKey(),
    to: pot,
    amount: 50n * USDC,
  });
  // An event from a failed contract call is never counted.
  w.chain.ledger += 1;
  w.chain.emitTransfer({
    from: Keypair.random().publicKey(),
    to: pot,
    amount: 9n * USDC,
    successful: false,
  });

  await syncPot(w.deps, pot);
  const acc = await loadAccounting(w.db, id);
  assert.equal(acc.collectedBase, 10n * USDC);
  assert.equal(acc.transactionCount, 4);
  assert.equal(acc.members.find((m) => m.memberNumber === '1')!.paidBase, USDC);
  assert.deepEqual(acc.unknownMembers, [{ memberNumber: '99', payments: 1, totalBase: 2n * USDC }]);
  assert.deepEqual(acc.unassigned, { payments: 2, totalBase: 7n * USDC });
  assert.equal(acc.foreignAssets.length, 1);
  assert.equal(acc.foreignAssets[0]!.rawAmount, 50n * USDC);
  assert.equal((await reconcilePot(w.deps, id, pot)).outcome, 'reconciled');

  // Replays (same pages again, a rescan by ledger, a second worker) change nothing.
  const s = (await getStream(w.db, 'testnet', potStream(pot)))!;
  assert.notEqual(s.rpcCursor, s.lastEventId, 'the continuation is not the last event id');
  await syncPot(w.deps, pot);
  await Promise.all([syncPot(w.deps, pot), syncPot(w.deps, pot)]);
  assert.equal((await loadAccounting(w.db, id)).collectedBase, 10n * USDC);
  // Restart: a new process (new deps) on the same database resumes from the stored cursor.
  const again = await world(w.db);
  Object.assign(again.chain, { events: w.chain.events });
  w.chain.externalPayment(pot, USDC, nativeToScVal(1n, { type: 'u64' }));
  await syncPot({ ...w.deps }, pot);
  const after = await loadAccounting(w.db, id);
  assert.equal(after.members.find((m) => m.memberNumber === '1')!.payments, 2);
  assert.equal(after.collectedBase, 11n * USDC);

  // A confirmed release is counted once; held = collected - released.
  w.chain.release(pot, organizer.wallet!);
  await syncAll(w.deps);
  const rel = await loadAccounting(w.db, id);
  assert.equal(rel.releasedBase, 11n * USDC);
  assert.equal(rel.heldBase, 0n);
  assert.equal((await reconcilePot(w.deps, id, pot)).outcome, 'reconciled');

  // Privacy: exception details reach the organizer only.
  const orgView = await contributionsView(w.deps, organizer.id, id);
  assert.equal(orgView.exceptions!.unknownMembers[0]!.memberNumber, '99');
  const adaView = await contributionsView(w.deps, ada.id, id);
  assert.equal(adaView.exceptions, null);
  assert.equal(adaView.receipts.length, 2);
  assert.equal(
    adaView.receipts.every((r) => !r.guided),
    true,
    'external payments are kept, not guided',
  );
});

test('indexer: same-ledger pages, stalled cursors, empty pages and the factory stream', async () => {
  const { w, pot } = await ready();
  // 150 payments in ONE ledger: two pages; the checkpoint never skips the second half.
  w.chain.ledger += 1;
  for (let i = 0; i < 150; i++)
    w.chain.emitTransfer({ from: Keypair.random().publicKey(), to: pot, amount: 1n });
  const first = await syncPot(w.deps, pot);
  assert.ok(first.pages >= 2, JSON.stringify(first));
  const n = (
    await w.db.query<{ n: string }>(
      `select count(*)::text as n from chain_events where pot_address = $1`,
      [pot],
    )
  )[0]!.n;
  assert.equal(n, '150');
  // Empty pages advance coverage, never the position.
  const before = (await getStream(w.db, 'testnet', potStream(pot)))!;
  w.chain.ledger += 5;
  await syncPot(w.deps, pot);
  const later = (await getStream(w.db, 'testnet', potStream(pot)))!;
  assert.equal(later.lastLedger, before.lastLedger);
  assert.equal(later.lastEventId, before.lastEventId);
  assert.ok(later.coveredLedger! > before.coveredLedger!);
  // A stalled RPC (returns the cursor it was given, nothing else) changes nothing.
  const real = w.chain.getEvents.bind(w.chain);
  w.chain.getEvents = async (req) =>
    req.cursor
      ? { events: [], cursor: req.cursor, latestLedger: w.chain.ledger, oldestLedger: 1 }
      : real(req);
  w.chain.ledger += 3;
  const stalled = await syncPot(w.deps, pot);
  assert.equal(stalled.outcome, 'stalled');
  assert.deepEqual(await getStream(w.db, 'testnet', potStream(pot)), later);
  w.chain.getEvents = real;
  // A getEvents outage is bounded and reports unavailable; nothing moves.
  w.chain.eventsDown = true;
  const calls = w.chain.eventCalls;
  assert.equal((await syncPot(w.deps, pot)).outcome, 'unavailable');
  assert.equal(w.chain.eventCalls - calls, 3, 'three tries with backoff, then stop');
  w.chain.eventsDown = false;
  // Factory stream: the creation event is recorded.
  await ensureFactoryStream(w.deps, Math.min(...w.chain.events.map((e) => e.ledger)));
  await syncAll(w.deps);
  const pots = await w.db.query<{ pot_address: string }>('select pot_address from factory_pots');
  assert.deepEqual(
    pots.map((p) => p.pot_address),
    [pot],
  );
  assert.ok(await getStream(w.db, 'testnet', FACTORY_STREAM));
});

test('reconciliation: lag, mismatch, retention gaps and outages block guided payments', async () => {
  const { w, id, pot, ada } = await ready({ type: 'flexible', amount: '' });
  // Balance changed without any event (or the index missed it): mismatch, never adjusted.
  w.chain.balances.set(pot, (w.chain.balances.get(pot) ?? 0n) + 5n);
  assert.equal((await reconcilePot(w.deps, id, pot)).outcome, 'mismatch');
  assert.equal(await code(() => prepare(w, ada, id, USDC)), 'NOT_RECONCILED');
  w.chain.balances.set(pot, (w.chain.balances.get(pot) ?? 0n) - 5n);
  assert.equal((await reconcilePot(w.deps, id, pot)).outcome, 'reconciled');
  // Index behind the balance read (events unavailable): lag.
  w.chain.externalPayment(pot, USDC);
  w.chain.eventsDown = true;
  assert.equal((await reconcilePot(w.deps, id, pot)).outcome, 'lag');
  w.chain.eventsDown = false;
  assert.equal((await reconcilePot(w.deps, id, pot)).outcome, 'reconciled');
  // Balance unreadable.
  w.chain.down = true;
  assert.equal((await reconcilePot(w.deps, id, pot)).outcome, 'unavailable');
  w.chain.down = false;
  // The stored continuation fell out of retention: a history gap, recorded and never guessed.
  w.chain.externalPayment(pot, USDC);
  w.chain.oldestLedger = w.chain.ledger + 1;
  w.chain.ledger += 2;
  assert.equal((await reconcilePot(w.deps, id, pot)).outcome, 'history_gap');
  assert.equal((await latestReconciliation(w.db, id))!.outcome, 'history_gap');
  assert.equal(await code(() => prepare(w, ada, id, USDC)), 'NOT_RECONCILED');
  const audit = await w.db.query(`select 1 from audit_log where action = 'indexer.history_gap'`);
  assert.equal(audit.length, 1);
});

test('a node a few ledgers behind is never recorded as lost history (F13)', async () => {
  const { w, id, pot, ada } = await ready({ type: 'flexible', amount: '' });
  w.chain.externalPayment(pot, USDC);
  w.chain.ledger += 5;
  assert.equal((await reconcilePot(w.deps, id, pot)).outcome, 'reconciled');
  const before = await getStream(w.db, 'testnet', potStream(pot));
  // Another node answers, still on earlier ledgers: it refuses the position in the same words as
  // for an expired one. Nothing is recorded, dropped or moved.
  w.chain.oldestLedger = 1;
  w.chain.eventsBehind = 4;
  assert.equal((await syncPot(w.deps, pot)).outcome, 'ahead');
  assert.deepEqual(await getStream(w.db, 'testnet', potStream(pot)), before);
  // The worker polls again at its ordinary pace: this is no outage.
  assert.equal(nextDelay(POLL_MS, [await syncPot(w.deps, pot)]), POLL_MS);
  w.chain.eventsBehind = 0;
  w.chain.externalPayment(pot, USDC);
  assert.equal((await reconcilePot(w.deps, id, pot)).outcome, 'reconciled');
  await prepare(w, ada, id, USDC);
  const audit = await w.db.query(`select 1 from audit_log where action like 'indexer.%gap%'`);
  assert.equal(audit.length, 0);
});

test('an existing gap flag from before the collection was created covers nothing (F13)', async () => {
  const { w, id, pot, ada } = await ready({ type: 'flexible', amount: '' });
  w.chain.externalPayment(pot, 2n * USDC);
  w.chain.ledger += 5;
  assert.equal((await reconcilePot(w.deps, id, pot)).outcome, 'reconciled');
  const stream = potStream(pot);
  const s = (await getStream(w.db, 'testnet', stream))!;
  // Exactly what the beta wrote on 23 Dec: a flag at the node's oldest ledger, before the start
  // ledger, with the continuation dropped and the position kept.
  const flag = (ledger: number) =>
    w.db.query(
      `update indexer_cursors set gap_before_ledger = $2, rpc_cursor = null where stream = $1`,
      [stream, ledger],
    );
  await flag(s.startLedger! - 1);
  const healed = await reconcilePot(w.deps, id, pot);
  assert.equal(healed.outcome, 'reconciled');
  assert.equal(healed.projectedBase, 2n * USDC, 're-read events are not counted twice');
  await prepare(w, ada, id, USDC);
  const after = (await getStream(w.db, 'testnet', stream))!;
  assert.equal(after.gapBeforeLedger, s.startLedger! - 1, 'the flag is kept as evidence');
  await reconcilePot(w.deps, id, pot);
  const audit = await w.db.query<{ details: Record<string, unknown> }>(
    `select details from audit_log where action = 'indexer.gap_outside_stream'`,
  );
  assert.equal(audit.length, 1, 'written down once');
  assert.equal(audit[0]!.details.startLedger, s.startLedger);
  // Equal balances never excuse a gap inside the collection's own range.
  await flag(s.startLedger! + 1);
  assert.equal((await reconcilePot(w.deps, id, pot)).outcome, 'history_gap');
  assert.equal(await code(() => prepare(w, ada, id, USDC)), 'NOT_RECONCILED');
  // And with the flag cleared of doubt, a real difference in the balance still pauses payments.
  await flag(s.startLedger!);
  w.chain.balances.set(pot, (w.chain.balances.get(pot) ?? 0n) + 1n);
  assert.equal((await reconcilePot(w.deps, id, pot)).outcome, 'mismatch');
});

// ---------------------------------------------------------------- guided payments

test('fixed: exact outstanding only, sponsored, credited once from its own event, then complete', async () => {
  const { w, id, ada, pot, recipient } = await ready({ type: 'fixed' });
  // 1.25 USDC each (₦2,000 at the demo rate).
  const amount = 12_500_000n;
  assert.equal(await code(() => prepare(w, ada, id, amount - 1n)), 'CONTRIBUTION_TOO_LOW');
  assert.equal(await code(() => prepare(w, ada, id, amount + 1n)), 'CONTRIBUTION_TOO_HIGH');
  assert.equal(await code(() => prepare(w, ada, id, '1.5')), 'INVALID_AMOUNT');
  const prep = await prepare(w, ada, id, amount);
  assert.equal(prep.review.amountBase, String(amount));
  assert.equal(prep.review.destination, memberAddress(pot, 1));
  assert.equal(prep.review.recipient, recipient.wallet);
  assert.equal(prep.review.payer, ada.wallet);
  // Wrong passkey, origin or no user verification: nothing sent.
  const sent = w.chain.sent.length;
  assert.equal(
    await code(() => pay(w, ada, prep, { origin: 'https://evil.example' })),
    'AUTH_FAILED',
  );
  assert.equal(await code(() => pay(w, ada, prep, { uv: false })), 'AUTH_FAILED');
  assert.equal(w.chain.sent.length, sent);
  const t0 = w.chain.now;
  const done = await pay(w, ada, prep);
  assert.equal(done.state, 'credited');
  assert.ok(done.secondsToCredit !== null && done.secondsToCredit <= 30);
  assert.equal(w.chain.now - t0 <= 30, true);
  assert.equal(w.chain.sent.length, sent + 1);
  // Replaying the approval does nothing.
  assert.equal(await code(() => pay(w, ada, prep)), 'TRANSACTION_STATE');
  const acc = await loadAccounting(w.db, id);
  assert.equal(acc.members[0]!.status, 'complete');
  assert.equal(acc.collectedBase, amount);
  assert.equal(acc.transactionCount, 1);
  // Fixed stops when complete.
  assert.equal(await code(() => prepare(w, ada, id, 1n)), 'CONTRIBUTION_TOO_HIGH');
  // Receipt: exact amount, hash, ledger; guided.
  const v = await contributionsView(w.deps, ada.id, id);
  // The view is sent as JSON: no bigint may remain anywhere in it.
  assert.doesNotThrow(() => JSON.stringify(v));
  assert.equal(v.reconciliation?.outcome, 'reconciled');
  assert.equal(v.receipts.length, 1);
  assert.equal(v.receipts[0]!.guided, true);
  assert.equal(v.receipts[0]!.txHash, done.txHash);
  assert.equal(v.member!.paidBase, String(amount));
  assert.deepEqual(v.bounds, { minBase: '0', maxBase: '0', allowed: false, outstandingBase: '0' });
});

test('minimum and flexible: shortfall first, top-ups from 0.01; flexible from 0.01, no debt', async () => {
  const m = await ready({ type: 'minimum' });
  assert.equal(await code(() => prepare(m.w, m.ada, m.id, 12_499_999n)), 'CONTRIBUTION_TOO_LOW');
  await pay(m.w, m.ada, await prepare(m.w, m.ada, m.id, 12_500_000n));
  assert.equal(await code(() => prepare(m.w, m.ada, m.id, 99_999n)), 'CONTRIBUTION_TOO_LOW');
  const top = await pay(m.w, m.ada, await prepare(m.w, m.ada, m.id, 100_000n));
  assert.equal(top.state, 'credited');
  const acc = await loadAccounting(m.w.db, m.id);
  assert.equal(acc.members[0]!.paidBase, 12_600_000n);
  assert.equal(acc.members[0]!.payments, 2);
  assert.equal(acc.contributorCount, 1, 'one contributor, two payments');

  const f = await ready({ type: 'flexible', amount: '' });
  assert.equal(await code(() => prepare(f.w, f.ada, f.id, 99_999n)), 'CONTRIBUTION_TOO_LOW');
  await pay(f.w, f.ada, await prepare(f.w, f.ada, f.id, 100_000n));
  const v = await contributionsView(f.w.deps, f.ada.id, f.id);
  assert.deepEqual(v.bounds, {
    minBase: '100000',
    maxBase: null,
    allowed: true,
    outstandingBase: null,
  });
});

test('roles, organizer participation, funds, deadline and isolation', async () => {
  const { w, id, ada, organizer, recipient } = await ready({ type: 'flexible', amount: '' });
  const stranger = await w.person('Stranger');
  assert.equal(await code(() => prepare(w, stranger, id, USDC)), 'NOT_FOUND');
  assert.equal(await code(() => contributionsView(w.deps, stranger.id, id)), 'NOT_FOUND');
  // The recipient sees totals, never members' payments or exceptions.
  const rv = await contributionsView(w.deps, recipient.id, id);
  assert.equal(rv.member, null);
  assert.equal(rv.exceptions, null);
  assert.equal(await code(() => prepare(w, recipient, id, USDC)), 'FORBIDDEN');
  // The organizer joins once, with a name for this collection; expected count unchanged.
  const j1 = await join(w.db, id, organizer, 'Dorcas (organizer)');
  const j2 = await join(w.db, id, organizer);
  assert.equal(j1.memberNumber, j2.memberNumber);
  const exp = (
    await w.db.query<{ e: number }>('select expected_members as e from collections where id=$1', [
      id,
    ])
  )[0]!.e;
  assert.equal(Number(exp), 20);
  assert.equal(await code(() => prepare(w, organizer, id, USDC)), 'INSUFFICIENT_FUNDS');
  // Another account cannot approve Ada's payment.
  const prep = await prepare(w, ada, id, USDC);
  assert.equal(
    await code(() =>
      approveContribution(w.deps, {
        accountId: organizer.id,
        requestId: prep.requestId,
        response: sign(organizer, prep.challenge),
        webauthn: WEBAUTHN,
      }),
    ),
    'NOT_FOUND',
  );
  // Ada's own passkey but a different challenge: refused.
  assert.equal(await code(() => pay(w, ada, prep, { challenge: 'A'.repeat(43) })), 'AUTH_FAILED');
  // Balance drops below the amount before signing: withdrawn, nothing sent.
  w.chain.balances.set(ada.wallet!, 0n);
  const sent = w.chain.sent.length;
  assert.equal(await code(() => pay(w, ada, prep)), 'INSUFFICIENT_FUNDS');
  assert.equal(w.chain.sent.length, sent);
  assert.equal((await getChainRequest(w.db, prep.requestId)).status, 'cancelled');
  w.chain.balances.set(ada.wallet!, 10n * USDC);
  // After the deadline Keo stops guiding payments.
  w.chain.now = Number(
    (
      await w.db.query<{ d: string }>(
        'select deadline_unix::text as d from collections where id=$1',
        [id],
      )
    )[0]!.d,
  );
  assert.equal(await code(() => prepare(w, ada, id, USDC)), 'COLLECTION_CLOSED');
});

test('one unresolved attempt per member; uncertain sends recover by hash without a second send', async () => {
  const { w, id, ada, pot } = await ready({ type: 'flexible', amount: '' });
  // Same key: the same prepared payment comes back.
  const key = ik();
  const a = await prepare(w, ada, id, USDC, key);
  const b = await prepare(w, ada, id, USDC, key);
  assert.equal(a.requestId, b.requestId);
  // A different amount under a new key withdraws the unsigned one; the old key cannot come back.
  const c = await prepare(w, ada, id, 2n * USDC);
  assert.notEqual(c.requestId, a.requestId);
  assert.equal((await getChainRequest(w.db, a.requestId)).status, 'cancelled');
  assert.equal(await code(() => prepare(w, ada, id, USDC, key)), 'TRANSACTION_STATE');
  // The send is dropped: uncertain; a new payment is refused until it is resolved.
  w.chain.sendMode = 'drop';
  const before = w.chain.sent.length;
  const r = await pay(w, ada, c);
  assert.equal(r.state, 'uncertain');
  assert.equal(await code(() => prepare(w, ada, id, USDC)), 'TRANSACTION_UNCERTAIN');
  const fresh = () => new Set(w.chain.sent.slice(before));
  assert.equal(fresh().size, 1, 'one transaction, never re-signed');
  // The network included it after all; explicit refresh reconciles by hash and credits once.
  w.chain.sendMode = 'ok';
  const envelope = (
    await w.db.query<{ tx_hash: string }>(`select tx_hash from transaction_requests where id=$1`, [
      c.requestId,
    ])
  )[0]!;
  assert.ok(envelope.tx_hash);
  await refreshContributions(w.deps, ada.id, id);
  await refreshContributions(w.deps, ada.id, id);
  assert.equal(fresh().size, 1, 'recovery resends only the identical envelope');
  const v = await contributionsView(w.deps, ada.id, id);
  const s = v.attempts.find((x) => x.requestId === c.requestId)!;
  assert.equal(s.state, 'credited');
  const acc = await loadAccounting(w.db, id);
  assert.equal(acc.collectedBase, 2n * USDC, 'counted exactly once');
  assert.equal(acc.transactionCount, 1);
  assert.equal((await reconcilePot(w.deps, id, pot)).outcome, 'reconciled');
});

test('a confirmed payment whose event never appears is marked unmatched, never credited by guess', async () => {
  const { w, id, ada, pot } = await ready({ type: 'flexible', amount: '' });
  const prep = await prepare(w, ada, id, USDC);
  // The RPC "loses" the transfer event (the index cannot see it): the attempt is not credited.
  const realEmit = w.chain.emitTransfer.bind(w.chain);
  w.chain.emitTransfer = ((p: Parameters<typeof realEmit>[0]) => {
    if (p.from === ada.wallet) return undefined as never;
    return realEmit(p);
  }) as typeof realEmit;
  const r = await pay(w, ada, prep);
  assert.equal(r.state, 'unmatched');
  assert.equal((await loadAccounting(w.db, id)).collectedBase, 0n);
  // The balance moved without an indexed event: reconciliation shows a mismatch, not an adjustment.
  assert.equal((await reconcilePot(w.deps, id, pot)).outcome, 'mismatch');
});

test('database: a credit must match its own transaction exactly', async () => {
  const { w, id, ada, pot } = await ready({ type: 'flexible', amount: '' });
  const done = await pay(w, ada, await prepare(w, ada, id, USDC));
  assert.equal(done.state, 'credited');
  // A second attempt cannot be credited with an event of another transaction or amount.
  w.chain.externalPayment(pot, 2n * USDC, nativeToScVal(1n, { type: 'u64' }));
  await syncPot(w.deps, pot);
  const prep = await prepare(w, ada, id, 2n * USDC);
  const att = (
    await w.db.query<{ id: string }>(`select id from contribution_attempts where request_id=$1`, [
      prep.requestId,
    ])
  )[0]!;
  const ev = (
    await w.db.query<{ id: string }>(`select id from chain_events where amount = $1`, [
      String(2n * USDC),
    ])
  )[0]!;
  await assert.rejects(
    w.db.query(
      `update contribution_attempts set credited_event=$2, credited_at=now(), resolved_at=now() where id=$1`,
      [att.id, ev.id],
    ),
    /does not match/,
  );
  // Facts are immutable and attempts cannot be deleted.
  await assert.rejects(
    w.db.query(`update contribution_attempts set amount_base = 1 where id=$1`, [att.id]),
    /immutable/,
  );
  await assert.rejects(w.db.query(`delete from contribution_attempts where id=$1`, [att.id]));
  // A second open attempt for the same member is impossible.
  const open = await w.db.query(
    `select 1 from contribution_attempts where member_id = (select member_id from contribution_attempts where id=$1) and resolved_at is null`,
    [att.id],
  );
  assert.equal(open.length, 1);
});

// ---------------------------------------------------------------- worker

test('worker: opens the factory and verified pot streams once, skips tampered pots, backs off', async () => {
  const w = await world();
  w.deps.config = { ...w.deps.config, constants: { ...CHAIN, factoryLedger: w.chain.ledger } };
  const good = await activeCollection(w);
  const bad = await activeCollection(w);
  w.chain.configOverride.set(bad.pot, { recipient: new Address(bad.organizer.wallet!).toScVal() });
  w.chain.emitTransfer({ from: Keypair.random().publicKey(), to: good.pot, amount: 7n });
  const passes = await indexOnce(w.deps);
  assert.ok(await getStream(w.db, 'testnet', FACTORY_STREAM));
  assert.ok(await getStream(w.db, 'testnet', potStream(good.pot)), 'verified pot indexed');
  assert.equal(await getStream(w.db, 'testnet', potStream(bad.pot)), null, 'tampered pot not');
  assert.ok(
    passes.every((p) => p.outcome === 'caught_up'),
    JSON.stringify(passes),
  );
  const count = async () =>
    (
      await w.db.query<{ n: string }>(
        `select count(*)::text as n from chain_events where pot_address = $1`,
        [good.pot],
      )
    )[0]!.n;
  assert.equal(await count(), '1');
  await indexOnce(w.deps); // a second pass re-reads nothing twice
  assert.equal(await count(), '1');
  const created = await w.db.query<{ pot_address: string }>(
    'select pot_address from factory_pots order by pot_address',
  );
  assert.deepEqual(created.map((r) => r.pot_address).sort(), [good.pot, bad.pot].sort());
  // Backoff: failures double up to 60 s; a pass with more pages polls again soon.
  assert.equal(nextDelay(5_000, null), 10_000);
  assert.equal(nextDelay(40_000, null), MAX_BACKOFF_MS);
  assert.equal(nextDelay(60_000, [{ outcome: 'caught_up' } as StreamPass]), POLL_MS);
  assert.equal(nextDelay(5_000, [{ outcome: 'more' } as StreamPass]), 500);
  assert.equal(nextDelay(5_000, [{ outcome: 'unavailable' } as StreamPass]), 10_000);
});

// ---------------------------------------------------------------- RPC scan windows (live finding)

test('indexer: bounded RPC scan windows never skip events; the head is caught up, not stalled', async () => {
  assert.equal(cursorCoverage('0027004078592622591-4294967295'), 6_287_376); // live Testnet cursor
  assert.equal(cursorCoverage(`${(6_300_000n << 32n) + 4096n}-0000000002`), 6_299_999);
  assert.equal(cursorCoverage('c:1:2'), null);
  assert.equal(cursorCoverage(null), null);

  const { w, pot, ada, id } = await ready();
  w.chain.scanWindow = 3; // tiny windows: many short pages before the head
  w.chain.headExclusive = true; // as Testnet: events only through the ledger before the latest
  const ledgers: number[] = [];
  for (let i = 0; i < 4; i++) {
    w.chain.ledger += 7;
    ledgers.push(w.chain.ledger);
    w.chain.emitTransfer({ from: Keypair.random().publicKey(), to: pot, amount: 2n });
    w.chain.balances.set(pot, (w.chain.balances.get(pot) ?? 0n) + 2n);
  }
  w.chain.ledger += 1; // the last payment is now before the head
  let pass = await syncPot(w.deps, pot);
  for (let i = 0; pass.outcome === 'more' && i < 10; i++) pass = await syncPot(w.deps, pot);
  assert.equal(pass.outcome, 'caught_up', JSON.stringify(pass));
  const n = await w.db.query<{ n: string }>(
    `select count(*)::text as n from chain_events where pot_address = $1 and amount = 2`,
    [pot],
  );
  assert.equal(n[0]!.n, '4', 'every windowed payment indexed');
  // At the head the RPC hands back the same cursor: that is caught up, and nothing moves.
  const s = (await getStream(w.db, 'testnet', potStream(pot)))!;
  assert.equal(s.coveredLedger, w.chain.ledger - 1);
  assert.equal((await syncPot(w.deps, pot)).outcome, 'caught_up');
  assert.deepEqual(await getStream(w.db, 'testnet', potStream(pot)), s);

  // Reconciliation reads the balance at the latest ledger, then waits (bounded) for coverage.
  w.deps.sleep = async () => {
    w.chain.ledger += 1;
  };
  const r = await reconcilePot(w.deps, id, pot);
  assert.equal(
    r.outcome,
    'reconciled',
    JSON.stringify(r, (_, v) => (typeof v === 'bigint' ? `${v}` : v)),
  );
  // Without new ledgers it reports lag (never mismatch, never a guess).
  w.deps.sleep = async () => undefined;
  w.chain.ledger += 1;
  assert.equal((await reconcilePot(w.deps, id, pot)).outcome, 'lag');
  void ada;
});
