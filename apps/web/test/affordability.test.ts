// The wallet affordability check: the same fee rule as the real deployment, no Keo key, nothing
// stored or sent, and never a substitute for the cap check before signing. Offline (fakechain.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  inviteRecipient,
  joinCollection,
  respondToRecipientInvitation,
  getAccountWallet,
} from '@keo/db';
import {
  ANSWER_MS,
  FAILED_ANSWER_MS,
  forgetAffordability,
  walletAffordability,
  type AffordabilityDeps,
} from '../src/server/chain/affordability';
import { CHAIN, DEPLOY_MAX_FEE, checkFee, withinFeeCap } from '../src/server/chain/policy';
import { chainProgress, prepareApproval } from '../src/server/chain/activation';
import { contributionsView, prepareContribution } from '../src/server/chain/contribute';
import { deployWallet, walletStatus } from '../src/server/chain/wallet';
import { STALE_MS, isStale, mayCheckAgain, xlm } from '../src/lib/wallet-setup';
import { activeCollection, code, lockCollection, world, type World } from './world';

/** Only what the check may touch: reads of the fake network, counted; any other call fails. */
function reader(w: World, over: Partial<AffordabilityDeps> = {}) {
  const seen = { simulations: 0, at: 1_000_000 };
  const deps: AffordabilityDeps = {
    db: w.db,
    rpc: {
      simulate: (tx, mode) => {
        seen.simulations += 1;
        return w.chain.simulate(tx, mode);
      },
    } as AffordabilityDeps['rpc'],
    config: { constants: CHAIN },
    now: () => w.chain.now,
    sponsorship: true,
    configured: true,
    clock: () => seen.at,
    ...over,
  };
  return { deps, seen };
}
const requests = async (w: World) =>
  Number(
    (await w.db.query<{ n: string }>('select count(*)::text as n from transaction_requests'))[0]!.n,
  );
/** The fake network adds this inclusion fee to the resource fee. */
const inclusion = async (w: World, id: string) => {
  w.chain.fees.deploy = 400_000;
  const { deps } = reader(w);
  const fee = Number((await walletAffordability(deps, id)).feeStroops) - 400_000;
  forgetAffordability(id);
  return fee;
};

test('fee rule: the cap is allowed, one stroop more and unreadable fees are not', () => {
  assert.equal(withinFeeCap(DEPLOY_MAX_FEE, String(DEPLOY_MAX_FEE)), true);
  assert.equal(withinFeeCap(DEPLOY_MAX_FEE, String(DEPLOY_MAX_FEE + 1)), false);
  for (const bad of ['', ' ', 'abc', 'NaN', 'Infinity', '-1'])
    assert.equal(withinFeeCap(DEPLOY_MAX_FEE, bad), false, JSON.stringify(bad));
  assert.throws(() => checkFee(DEPLOY_MAX_FEE, DEPLOY_MAX_FEE + 1));
  assert.equal(DEPLOY_MAX_FEE, 1_100_000, 'the cap itself is unchanged');
});

test('boundary: the check and the real deployment agree at the cap and one stroop above', async () => {
  const w = await world();
  const at = await w.person('At', false);
  const above = await w.person('Above', false);
  const extra = await inclusion(w, at.id);

  w.chain.fees.deploy = DEPLOY_MAX_FEE - extra;
  const ok = await walletAffordability(reader(w).deps, at.id);
  assert.deepEqual([ok.state, ok.feeStroops], ['affordable', '1100000']);
  await deployWallet(w.deps, at.id);
  assert.equal((await walletStatus(w.deps, at.id)).status, 'deployed');

  const sent = w.chain.sent.length;
  w.chain.fees.deploy = DEPLOY_MAX_FEE - extra + 1;
  const no = await walletAffordability(reader(w).deps, above.id);
  assert.deepEqual([no.state, no.feeStroops], ['too-expensive', '1100001']);
  assert.equal(await code(() => deployWallet(w.deps, above.id)), 'POLICY_REJECTED');
  assert.equal(w.chain.sent.length, sent, 'nothing sent above the cap');
  await w.db.close();
});

test('the check stores nothing, sends nothing and needs no Keo key', async () => {
  const w = await world();
  const p = await w.person('Ada', false);
  const { deps, seen } = reader(w);
  assert.equal('sponsor' in deps.config, false);
  assert.equal((await walletAffordability(deps, p.id)).state, 'affordable');
  assert.equal(seen.simulations, 2, 'one record and one enforce simulation');
  assert.equal(await requests(w), 0);
  assert.equal(w.chain.sent.length, 0);
  assert.equal((await getAccountWallet(w.db, p.id))!.deployRequestId, null);
  await w.db.close();
});

test('a passing check never replaces the cap check before signing', async () => {
  const w = await world();
  const p = await w.person('Ada', false);
  const { deps } = reader(w);
  assert.equal((await walletAffordability(deps, p.id)).state, 'affordable');
  w.chain.fees.deploy = 300_000_000; // the price jumps after the check
  assert.equal((await walletAffordability(deps, p.id)).state, 'affordable', 'still the old answer');
  assert.equal(await code(() => deployWallet(w.deps, p.id)), 'POLICY_REJECTED');
  assert.equal(w.chain.sent.length, 0);
  const states = await w.db.query<{ status: string; signed: boolean }>(
    'select status, envelope is not null as signed from transaction_requests',
  );
  assert.deepEqual(states, [{ status: 'cancelled', signed: false }], 'nothing was signed');
  await w.db.close();
});

test('answers are shared while reading, reused for a minute, and dropped after an attempt', async () => {
  const w = await world();
  const p = await w.person('Ada', false);
  const { deps, seen } = reader(w);
  const both = await Promise.all([
    walletAffordability(deps, p.id),
    walletAffordability(deps, p.id),
    walletAffordability(deps, p.id),
  ]);
  assert.equal(seen.simulations, 2, 'simultaneous requests share one reading');
  assert.equal(new Set(both.map((b) => b.checkedAt)).size, 1);
  seen.at += ANSWER_MS - 1;
  await walletAffordability(deps, p.id);
  assert.equal(seen.simulations, 2);
  seen.at += 1;
  await walletAffordability(deps, p.id);
  assert.equal(seen.simulations, 4, 'read again after a minute');
  forgetAffordability(p.id);
  await walletAffordability(deps, p.id);
  assert.equal(seen.simulations, 6);
  await w.db.close();
});

test('network trouble is "unavailable", never a price, and is retried sooner', async () => {
  const w = await world();
  const p = await w.person('Ada', false);
  const { deps, seen } = reader(w);
  w.chain.down = true;
  const down = await walletAffordability(deps, p.id);
  assert.deepEqual([down.state, down.feeStroops], ['unavailable', null]);
  w.chain.down = false;
  seen.at += FAILED_ANSWER_MS;
  assert.equal((await walletAffordability(deps, p.id)).state, 'affordable');

  const q = await w.person('Slow', false);
  const hung = reader(w, {
    timeoutMs: 20,
    rpc: { simulate: () => new Promise(() => undefined) } as unknown as AffordabilityDeps['rpc'],
  });
  assert.equal((await walletAffordability(hung.deps, q.id)).state, 'unavailable', 'no answer');
  await w.db.close();
});

test('paused, unconfigured, finished and in-flight wallets never read the network', async () => {
  const w = await world();
  const p = await w.person('Ada', false);
  const off = reader(w, { sponsorship: false, configured: false });
  assert.equal((await walletAffordability(off.deps, p.id)).state, 'paused');
  const none = reader(w, { configured: false });
  assert.equal((await walletAffordability(none.deps, p.id)).state, 'not-configured');

  const done = await w.person('Done');
  w.chain.sendMode = 'drop';
  await deployWallet(w.deps, p.id); // sent, outcome unknown
  const r = reader(w);
  assert.equal((await walletAffordability(r.deps, p.id)).state, 'not-needed');
  assert.equal((await walletAffordability(r.deps, done.id)).state, 'not-needed');
  assert.equal(off.seen.simulations + none.seen.simulations + r.seen.simulations, 0);
  await w.db.close();
});

test('two setups at once send one wallet', async () => {
  const w = await world();
  const p = await w.person('Ada', false);
  await Promise.allSettled([deployWallet(w.deps, p.id), deployWallet(w.deps, p.id)]);
  assert.equal(w.chain.sent.length, 1);
  await w.db.close();
});

test('without a wallet: lock, invite, join as recipient and as member; approvals wait', async () => {
  const w = await world();
  const org = await w.person('Dorcas', false);
  const rec = await w.person('Nafiu');
  const id = await lockCollection(w.db, org.id);
  const inv = await inviteRecipient(w.db, {
    collectionId: id,
    organizerId: org.id,
    ttlSeconds: 3600,
  });
  await respondToRecipientInvitation(w.db, {
    token: inv.token,
    accountId: rec.id,
    decision: 'bind',
  });
  const wallets = async () => (await chainProgress(w.deps, rec.id, id)).wallets;
  assert.deepEqual(await wallets(), { organizer: false, recipient: true });
  const accept = () =>
    prepareApproval(w.deps, {
      accountId: rec.id,
      collectionId: id,
      operation: 'factory.accept',
      rpId: 'localhost',
    });
  assert.equal(await code(accept), 'WALLET_REQUIRED', 'still refused on the server');
  await deployWallet(w.deps, org.id);
  assert.deepEqual(await wallets(), { organizer: true, recipient: true });
  assert.ok((await accept()).challenge);

  const live = await activeCollection(w);
  const member = await w.person('Ada', false);
  const [{ public_code }] = (await w.db.query<{ public_code: string }>(
    'select public_code from collections where id = $1',
    [live.id],
  )) as [{ public_code: string }];
  await joinCollection(w.db, { code: public_code, accountId: member.id });
  assert.equal((await contributionsView(w.deps, member.id, live.id)).walletReady, false);
  const pay = () =>
    prepareContribution(w.deps, {
      accountId: member.id,
      collectionId: live.id,
      amountBase: '20000000',
      idempotencyKey: 'a'.repeat(32),
      rpId: 'localhost',
    });
  assert.equal(await code(pay), 'WALLET_REQUIRED');
  await w.db.close();
});

test('page timing: stale after five minutes, sooner after a failure, with a cooldown on taps', () => {
  const ok = { state: 'affordable', at: 1_000 } as const;
  const bad = { state: 'unavailable', at: 1_000 } as const;
  assert.equal(isStale(null, 0), true);
  assert.equal(isStale(ok, 1_000 + STALE_MS - 1), false);
  assert.equal(isStale(ok, 1_000 + STALE_MS), true);
  assert.equal(isStale(bad, 61_000), true);
  assert.equal(isStale(ok, 999), true, 'a clock set back does not freeze the answer');
  assert.equal(mayCheckAgain(ok, 60_999), false);
  assert.equal(mayCheckAgain(ok, 61_000), true);
  assert.equal(mayCheckAgain(bad, 16_000), true);
  assert.deepEqual([xlm('1100000'), xlm('336856211'), xlm('10000000')], ['0.11', '33.686', '1']);
});
