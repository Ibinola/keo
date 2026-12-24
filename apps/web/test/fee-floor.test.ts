// The early fee refusal (D65): certain overruns stop before a passkey, everything unclear goes on,
// and the check before signing is unchanged. Offline (fakechain.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { nativeToScVal } from '@stellar/stellar-sdk';
import { inviteRecipient, joinCollection, respondToRecipientInvitation } from '@keo/db';
import {
  confirmCheckCode,
  newCheckCode,
  prepareApproval,
  type PreparedApproval,
} from '../src/server/chain/activation';
import {
  CONTRIBUTION_MAX_FEE,
  approveContribution,
  checkCollection,
  prepareContribution,
} from '../src/server/chain/contribute';
import {
  RENEW_BELOW_LEDGERS,
  feeFloor,
  refuseCertainOverrun,
  walletRuleKeys,
} from '../src/server/chain/fee-floor';
import { FACTORY_OPS } from '../src/server/chain/policy';
import { RELEASE_MAX_FEE, prepareRelease, releaseCall } from '../src/server/chain/release';
import {
  WEBAUTHN,
  activeCollection,
  approveAs,
  code,
  lockCollection,
  sign,
  world,
  type Person,
  type World,
} from './world';

const USDC = 10_000_000n;
const key = () => randomBytes(16).toString('hex');
/** The floor of a step that costs `fee`: plus the inclusion fee of 100, less one for rounding. */
const FLOOR_OVER_FEE = 99;

const rows = async (w: World) =>
  Number(
    (await w.db.query<{ n: string }>('select count(*)::text as n from transaction_requests'))[0]!.n,
  );

/** Prepares at exactly the cap (allowed) and one stroop over (refused, nothing kept or sent). */
async function boundary(w: World, fn: string, cap: number, prepare: () => Promise<unknown>) {
  const [stored, sent] = [await rows(w), w.chain.sent.length];
  w.chain.fees[fn] = cap - FLOOR_OVER_FEE + 1;
  assert.equal(await code(prepare), 'POLICY_REJECTED', `${fn} over the cap`);
  await assert.rejects(prepare(), { userMessage: /network fee is higher.*Nothing was sent/ });
  assert.equal(await rows(w), stored, `${fn}: no request is stored`);
  assert.equal(w.chain.sent.length, sent, `${fn}: nothing is sent`);
  w.chain.fees[fn] = cap - FLOOR_OVER_FEE;
  assert.equal(await code(prepare), null, `${fn} at the cap`);
}

test('accepting and opening: refused above their caps before a request exists', async () => {
  const w = await world();
  const organizer = await w.person('Dorcas');
  const recipient = await w.person('Nafiu');
  const id = await lockCollection(w.db, organizer.id);
  const { token } = await inviteRecipient(w.db, {
    collectionId: id,
    organizerId: organizer.id,
    ttlSeconds: 3600,
  });
  await respondToRecipientInvitation(w.db, { token, accountId: recipient.id, decision: 'bind' });
  const prep = (p: Person, operation: PreparedApproval['operation']) =>
    prepareApproval(w.deps, { accountId: p.id, collectionId: id, operation, rpId: 'localhost' });

  await boundary(w, 'accept', FACTORY_OPS['factory.accept'].maxFee, () =>
    prep(recipient, 'factory.accept'),
  );
  w.chain.fees.accept = 500_000;
  await approveAs(w, recipient, await prep(recipient, 'factory.accept'));
  await confirmCheckCode(w.deps, organizer.id, id, await newCheckCode(w.deps, recipient.id, id));
  await boundary(w, 'create', FACTORY_OPS['factory.create'].maxFee, () =>
    prep(organizer, 'factory.create'),
  );
});

/** An active collection with Ada joined and funded, and 3 test USDC already inside. */
async function running() {
  const w = await world();
  const a = await activeCollection(w);
  const ada = await w.person('Ada');
  const [c] = await w.db.query<{ public_code: string }>(
    'select public_code from collections where id = $1',
    [a.id],
  );
  await joinCollection(w.db, { code: c!.public_code, accountId: ada.id });
  w.chain.balances.set(ada.wallet!, 100n * USDC);
  w.chain.externalPayment(a.pot, 3n * USDC, nativeToScVal(1n, { type: 'u64' }));
  await checkCollection(w.deps, ada.id, a.id);
  const pay = (idempotencyKey = key()) =>
    prepareContribution(w.deps, {
      accountId: ada.id,
      collectionId: a.id,
      amountBase: String(5n * USDC),
      idempotencyKey,
      rpId: 'localhost',
    });
  const release = () =>
    prepareRelease(w.deps, {
      accountId: a.organizer.id,
      collectionId: a.id,
      idempotencyKey: key(),
      rpId: 'localhost',
    });
  const floor = () =>
    feeFloor(w.deps, {
      call: releaseCall(a.pot, a.organizer.wallet!),
      wallet: a.organizer.wallet!,
    });
  return { w, ...a, ada, pay, release, floor };
}

test('paying and sending: refused above their caps before a request exists', async () => {
  const { w, pay, release } = await running();
  await boundary(w, 'transfer', CONTRIBUTION_MAX_FEE, pay);
  await boundary(w, 'release', RELEASE_MAX_FEE, release);
});

test('a refused key is not used up: the same payment can be reviewed when fees fall', async () => {
  const { w, pay } = await running();
  const k = key();
  w.chain.fees.transfer = CONTRIBUTION_MAX_FEE * 2;
  assert.equal(await code(() => pay(k)), 'POLICY_REJECTED');
  w.chain.fees.transfer = 500_000;
  const first = await pay(k);
  assert.equal((await pay(k)).requestId, first.requestId, 'and it still prepares only once');
});

test('the approval overestimate is taken out and a due wallet renewal is added', async () => {
  const { w, floor } = await running();
  w.chain.fees.release = 600_000;
  w.chain.approvalOverestimate = 360_300_709; // measured on Testnet, 22 Dec 2026
  w.chain.renewalFee = 1_300_000;

  w.chain.walletLife = RENEW_BELOW_LEDGERS; // not due yet
  const fresh = Number(await floor());
  assert.ok(fresh <= 600_100 && fresh >= 600_095, `never above the real fee: ${fresh}`);

  w.chain.walletLife = RENEW_BELOW_LEDGERS - 1;
  const due = Number(await floor());
  assert.ok(due <= 1_900_100 && due >= 1_900_095, `with the renewal: ${due}`);
});

test('a price that rises after a passing review is still refused before signing', async () => {
  const { w, id, ada, pay } = await running();
  const prep = await pay();
  const sent = w.chain.sent.length;
  w.chain.fees.transfer = CONTRIBUTION_MAX_FEE + 1;
  const approve = () =>
    approveContribution(w.deps, {
      accountId: ada.id,
      requestId: prep.requestId,
      response: sign(ada, prep.challenge),
      webauthn: WEBAUTHN,
    });
  assert.equal(await code(approve), 'POLICY_REJECTED');
  assert.equal(w.chain.sent.length, sent);
  w.chain.fees.transfer = 500_000;
  assert.equal(await code(approve), 'TRANSACTION_STATE', 'the approval cannot be replayed');
  assert.equal(w.chain.sent.length, sent);
  assert.ok(id);
});

test('unclear readings never block a step, and never approve one', async () => {
  const { w, pot, organizer, floor } = await running();
  const wallet = organizer.wallet!;
  const check = (over: Partial<World['deps']['rpc']> = {}, timeoutMs?: number) => {
    const rpc = Object.assign(Object.create(w.chain) as World['deps']['rpc'], over);
    return code(() =>
      refuseCertainOverrun(
        { ...w.deps, rpc },
        { call: releaseCall(pot, wallet), wallet, maxFee: 1, timeoutMs },
      ),
    );
  };
  assert.equal(await check(), 'POLICY_REJECTED', 'the control: a clear reading refuses');
  assert.equal(await check({ lifetimes: async () => Promise.reject(new Error('down')) }), null);
  assert.equal(await check({ simulate: async () => ({ ok: false, error: 'budget' }) }), null);
  assert.equal(await check({ simulate: () => new Promise(() => undefined) }, 20), null);

  // Prices from different ledgers are never mixed: three tries, then the step goes on. (The first
  // ledger below answers the reading that plans the sample.)
  const [a, b] = [w.chain.ledger, w.chain.ledger + 1];
  w.chain.simLedgers = [a, a, b, b, a, b, b, a, b, b];
  assert.equal(await floor(), null);
  w.chain.simLedgers = [a, a, b, b];
  assert.notEqual(await floor(), null, 'a second, consistent reading is used');
});

test('the check reads the wallet rule and its signer, and nothing it does is signed by Keo', async () => {
  const { w, organizer, floor } = await running();
  const names = walletRuleKeys(organizer.wallet!).map((k) => k.toXDR('base64'));
  assert.equal(new Set(names).size, 2);
  const [stored, sent] = [await rows(w), w.chain.sent.length];
  w.chain.simulations = [];
  w.chain.walletLife = 1_000;
  await floor();
  assert.deepEqual([...w.chain.simulations].sort(), [
    'enforce:deploy',
    'record:deploy', // plans the sample
    'record:deploy',
    'record:release',
    'renew:1',
    'renew:518400',
  ]);
  assert.equal(await rows(w), stored);
  assert.equal(w.chain.sent.length, sent);
});
