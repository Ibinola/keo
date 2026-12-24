// Prompt 15: wallet deployment, sponsorship, acceptance, check codes, activation and grants, run
// end to end against an in-memory chain (test/fakechain.ts) with software passkeys. Offline: these
// prove Keo's own rules and state handling, not Testnet behaviour (see docs/deployment.md for that).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { Keypair } from '@stellar/stellar-sdk';
import { KeoError, RateLimitError, type WebAuthnConfig } from '@keo/shared';
import {
  createAccountDraft,
  createAccountWithCredential,
  getChainCollection,
  getChainRequest,
  inviteRecipient,
  migrate,
  openTestDatabase,
  respondToRecipientInvitation,
  type Db,
} from '@keo/db';
import { emptyInput, type Draft, type DraftInput } from '../src/lib/draft';
import { lockDraftForAccount } from '../src/server/lock';
import { shown } from './fx';
import { CHAIN, walletAddress } from '../src/server/chain/policy';
import type { ChainDeps } from '../src/server/chain/sponsor';
import { SPONSOR_LIMITS, checkSponsorLimits, recover } from '../src/server/chain/sponsor';
import { deployWallet, walletStatus } from '../src/server/chain/wallet';
import {
  approve,
  cancelApproval,
  chainProgress,
  reconcileCollection,
  confirmCheckCode,
  newCheckCode,
  prepareApproval,
  type PreparedApproval,
} from '../src/server/chain/activation';
import { GRANT_RULES, grantStatus, reconcileGrant, requestGrant } from '../src/server/chain/grants';
import { FakeChain } from './fakechain';
import { SoftAuthenticator } from './softauthn';
import { fillSigned } from './world';

const ORIGIN = 'http://localhost:3000';
const WEBAUTHN: WebAuthnConfig = {
  rpId: 'localhost',
  rpName: 'Keo',
  origins: [ORIGIN],
  secureCookies: false,
  environment: 'local',
};

const code = async (f: () => Promise<unknown>) => {
  try {
    await f();
    return null;
  } catch (e) {
    return e instanceof KeoError ? e.code : `raw:${String((e as Error).message).slice(0, 120)}`;
  }
};

interface Person {
  id: string;
  key: SoftAuthenticator;
}

async function world() {
  const db: Db = await openTestDatabase();
  await migrate(db);
  const chain = new FakeChain(Math.floor(Date.now() / 1000));
  const treasury = Keypair.random();
  const deps: ChainDeps = {
    db,
    rpc: chain,
    config: {
      constants: CHAIN,
      rpcUrl: 'fake',
      sponsor: Keypair.random(),
      treasury,
      envelopeKey: randomBytes(32),
      sponsorship: true,
      grants: true,
    },
    now: () => chain.now,
    sleep: async () => undefined,
    pollMs: 0,
  };
  let n = 0;
  const person = async (name: string): Promise<Person> => {
    const key = new SoftAuthenticator();
    n += 1;
    const { accountId } = await createAccountWithCredential(db, {
      displayName: name,
      userHandle: 'h'.repeat(42) + String(n),
      rpId: 'localhost',
      credential: {
        credentialId: key.id,
        publicKeyHex: key.coseKey().toString('hex'),
        signCount: 0,
        transports: ['internal'],
        deviceType: 'multiDevice',
        backedUp: true,
      },
    });
    return { id: accountId, key };
  };
  return { db, chain, deps, person, treasury };
}

const input = (over: Partial<DraftInput> = {}): DraftInput => ({
  ...emptyInput('Africa/Lagos'),
  title: "Nafiu's wedding",
  expectedMembers: '20',
  deadlineLocal: '2027-06-15T18:00',
  type: 'minimum',
  currency: 'NGN',
  amount: '2000',
  recipientKind: 'other',
  recipientName: 'Nafiu',
  acknowledged: true,
  ...over,
});

async function collection(db: Db, owner: string, id: string, self = false): Promise<string> {
  const seen = await shown(db, input(self ? { recipientKind: 'self' } : {}), Date.now());
  const d: Draft = {
    v: 1,
    id,
    createdAt: '2026-12-17T09:00:00.000Z',
    updatedAt: '2026-12-17T09:00:00.000Z',
    revision: 1,
    state: 'draft',
    step: 4,
    input: seen.input,
  };
  await createAccountDraft(db, owner, id, d as unknown as Record<string, unknown>);
  const r = await lockDraftForAccount(db, owner, id, 1, seen.confirmed);
  assert.ok(r.ok, JSON.stringify(r));
  return r.ok ? r.collectionId : '';
}

const sign = (p: Person, prep: PreparedApproval, over = {}) =>
  p.key.get({ challenge: prep.challenge, rpId: 'localhost' }, ORIGIN, over);

type W = Awaited<ReturnType<typeof world>>;
async function prepared(w: W, p: Person, collectionId: string, op: PreparedApproval['operation']) {
  return prepareApproval(w.deps, {
    accountId: p.id,
    collectionId,
    operation: op,
    rpId: 'localhost',
  });
}
async function approveAs(w: W, p: Person, prep: PreparedApproval, over = {}) {
  return approve(w.deps, {
    accountId: p.id,
    requestId: prep.requestId,
    response: sign(p, prep, over),
    webauthn: WEBAUTHN,
  });
}

/** Organizer and an invited, bound recipient, both with deployed wallets. */
async function pair(w: W) {
  const dorcas = await w.person('Dorcas');
  const yusuf = await w.person('Yusuf');
  await deployWallet(w.deps, dorcas.id);
  await deployWallet(w.deps, yusuf.id);
  const id = await collection(w.db, dorcas.id, 'wed001');
  const inv = await inviteRecipient(w.db, {
    collectionId: id,
    organizerId: dorcas.id,
    ttlSeconds: 3600,
  });
  await respondToRecipientInvitation(w.db, {
    token: inv.token,
    accountId: yusuf.id,
    decision: 'bind',
  });
  return { dorcas, yusuf, id };
}

test('wallet: deployed from the stored passkey, verified on-chain, idempotent, envelope sealed', async () => {
  const w = await world();
  const ada = await w.person('Ada');
  const before = await walletStatus(w.deps, ada.id);
  assert.equal(before.status, 'pending');
  assert.equal(before.plannedAddress, walletAddress(Buffer.from(ada.key.id, 'base64url')));

  // Fee above the D18/E5 cap: refused before signing, nothing sent.
  w.chain.fees.deploy = 2_000_000;
  await assert.rejects(deployWallet(w.deps, ada.id), {
    code: 'POLICY_REJECTED',
    userMessage: /test network fee is higher.*Nothing was sent/,
  });
  assert.equal(w.chain.sent.length, 0);
  w.chain.fees.deploy = 400_000;

  // Sent but not yet seen: the sealed envelope is kept for an identical resend, never plain XDR.
  w.chain.sendMode = 'drop';
  const pending = await deployWallet(w.deps, ada.id);
  assert.equal(pending.status, 'uncertain');
  const row = (
    await w.db.query<{ envelope: string; status: string }>(
      `select envelope, status from transaction_requests where operation = 'wallet.deploy' and status = 'uncertain'`,
    )
  )[0]!;
  assert.match(row.envelope, /^keo-env:v1:/);
  assert.equal(row.envelope.includes('AAAA'), false);
  // A second click while uncertain signs nothing new: at most the identical envelope is resent.
  await deployWallet(w.deps, ada.id);
  assert.equal(new Set(w.chain.sent).size, 1);
  const deploys = await w.db.query(
    `select id from transaction_requests where operation = 'wallet.deploy' and status <> 'cancelled'`,
  );
  assert.equal(deploys.length, 1);
  // Recovery after "restart": the identical envelope is resent inside its time bound and lands.
  w.chain.sendMode = 'ok';
  const sends = w.chain.sent.length;
  assert.equal((await walletStatus(w.deps, ada.id)).status, 'uncertain');
  assert.equal(w.chain.sent.length, sends);
  const done = await walletStatus(w.deps, ada.id, true);
  assert.equal(done.status, 'deployed');
  assert.equal(done.address, before.plannedAddress);
  const final = (
    await w.db.query<{ envelope: string | null; status: string }>(
      `select envelope, status from transaction_requests where operation = 'wallet.deploy' and status = 'confirmed'`,
    )
  )[0]!;
  assert.equal(final.envelope, null, 'cleared once final');
  // Deploying again is a no-op.
  const n = w.chain.sent.length;
  assert.equal((await deployWallet(w.deps, ada.id)).status, 'deployed');
  assert.equal(w.chain.sent.length, n);
});

test('wallet: a contract with another signer at the address is never recorded as this wallet', async () => {
  const w = await world();
  const ada = await w.person('Ada');
  const addr = walletAddress(Buffer.from(ada.key.id, 'base64url'));
  w.chain.wasm.set(addr, CHAIN.accountWasmHash);
  w.chain.signers.set(addr, '00');
  assert.equal(await code(() => deployWallet(w.deps, ada.id)), 'CHAIN_UNAVAILABLE');
  assert.notEqual((await walletStatus(w.deps, ada.id)).status, 'deployed');
});

test('acceptance and activation: roles, passkey binding, replay, check code, pot verified', async () => {
  const w = await world();
  const { dorcas, yusuf, id } = await pair(w);

  // Wrong role, and the organizer cannot accept for the recipient.
  assert.equal(await code(() => prepared(w, dorcas, id, 'factory.accept')), 'FORBIDDEN');
  assert.equal(await code(() => prepared(w, yusuf, id, 'factory.create')), 'FORBIDDEN');

  const acc = await prepared(w, yusuf, id, 'factory.accept');
  assert.equal(acc.credentialId, yusuf.key.id);
  // The approval shows the exact terms but never the private blinding value.
  assert.equal(JSON.stringify(acc).includes('blinding'), false);
  assert.equal(acc.terms.amountBase, '12500000');
  assert.equal(acc.terms.recipient, (await walletStatus(w.deps, yusuf.id)).address);
  // Another account cannot use the request; a different passkey or challenge is refused.
  assert.equal(
    await code(() =>
      approve(w.deps, {
        accountId: dorcas.id,
        requestId: acc.requestId,
        response: sign(dorcas, acc),
        webauthn: WEBAUTHN,
      }),
    ),
    'NOT_FOUND',
  );
  assert.equal(
    await code(() =>
      approve(w.deps, {
        accountId: yusuf.id,
        requestId: acc.requestId,
        response: sign(dorcas, acc),
        webauthn: WEBAUTHN,
      }),
    ),
    'AUTH_FAILED',
  );
  assert.equal(
    await code(() => approveAs(w, yusuf, acc, { challenge: 'A'.repeat(43) })),
    'AUTH_FAILED',
  );
  assert.equal(
    await code(() => approveAs(w, yusuf, acc, { origin: 'https://evil.example' })),
    'AUTH_FAILED',
  );
  assert.equal(await code(() => approveAs(w, yusuf, acc, { uv: false })), 'AUTH_FAILED');
  // Nothing was sent by any of those.
  const sentBefore = w.chain.sent.length;
  const r = await approveAs(w, yusuf, acc);
  assert.equal(r.status, 'confirmed');
  assert.equal(w.chain.sent.length, sentBefore + 1);
  assert.equal((await getChainCollection(w.db, id)).state, 'accepted');
  // Replaying the same approval does nothing.
  assert.equal(await code(() => approveAs(w, yusuf, acc)), 'TRANSACTION_STATE');

  // Creation needs the out-of-band check code first (D31).
  assert.equal(await code(() => prepared(w, dorcas, id, 'factory.create')), 'CHECK_CODE_INVALID');
  const six = await newCheckCode(w.deps, yusuf.id, id);
  assert.match(six, /^\d{6}$/);
  assert.equal(await code(() => newCheckCode(w.deps, dorcas.id, id)), 'NOT_FOUND');
  const wrong = six === '000000' ? '111111' : '000000';
  assert.equal(
    await code(() => confirmCheckCode(w.deps, dorcas.id, id, wrong)),
    'CHECK_CODE_INVALID',
  );
  assert.equal(await code(() => confirmCheckCode(w.deps, yusuf.id, id, six)), 'NOT_FOUND');
  await confirmCheckCode(w.deps, dorcas.id, id, six);

  // A fee above the D35 create cap is refused before signing; the collection returns to accepted.
  const tooDear = await prepared(w, dorcas, id, 'factory.create');
  w.chain.fees.create = 31_000_000; // the price rose after the review
  assert.equal(await code(() => approveAs(w, dorcas, tooDear)), 'POLICY_REJECTED');
  assert.equal((await getChainCollection(w.db, id)).state, 'accepted');
  w.chain.fees.create = 15_000_000;

  const create = await prepared(w, dorcas, id, 'factory.create');
  assert.notEqual(create.requestId, tooDear.requestId);
  await approveAs(w, dorcas, create);
  const c = await getChainCollection(w.db, id);
  assert.equal(c.state, 'active');
  assert.equal(
    c.potAddress,
    w.chain.potAddress((await walletStatus(w.deps, dorcas.id)).address!, c.salt!),
  );
  assert.equal(c.createdTxHash, (await getChainRequest(w.db, create.requestId)).hash);
  const p = await chainProgress(w.deps, dorcas.id, id);
  assert.equal(p.state, 'active');
  const stranger = await w.person('Stranger');
  assert.equal(await code(() => chainProgress(w.deps, stranger.id, id)), 'NOT_FOUND');
});

test('revocation (D34): pending revoke keeps the acceptance live; confirmed revoke is read back', async () => {
  const w = await world();
  const { dorcas, yusuf, id } = await pair(w);
  await approveAs(w, yusuf, await prepared(w, yusuf, id, 'factory.accept'));
  const rev = await prepared(w, yusuf, id, 'factory.revoke');
  w.chain.sendMode = 'drop';
  const r = await approveAs(w, yusuf, rev);
  assert.equal(r.status, 'uncertain');
  assert.equal((await getChainCollection(w.db, id)).state, 'revocation_pending');
  // Organizer cannot create from revocation_pending in this build, and nothing is resent twice.
  const six = await newCheckCode(w.deps, yusuf.id, id).catch(() => null);
  assert.equal(six, null, 'no new code while revoking');
  assert.equal(await code(() => prepared(w, dorcas, id, 'factory.create')), 'INVALID_TRANSITION');
  w.chain.sendMode = 'ok';
  const beforeCheck = w.chain.sent.length;
  assert.match((await chainProgress(w.deps, dorcas.id, id)).state, /_pending$/);
  assert.equal(w.chain.sent.length, beforeCheck);
  await reconcileCollection(w.deps, dorcas.id, id);
  assert.equal((await getChainCollection(w.db, id)).state, 'revoked');
  // The organizer may now invite again (replacement).
  await inviteRecipient(w.db, { collectionId: id, organizerId: dorcas.id, ttlSeconds: 3600 });
  assert.equal((await getChainCollection(w.db, id)).state, 'invitation_pending');
});

test('self-collection: no invitation or code, both approvals still required', async () => {
  const w = await world();
  const me = await w.person('Ife');
  assert.equal(
    await code(() =>
      collection(w.db, me.id, 'self01', true).then((cid) => prepared(w, me, cid, 'factory.accept')),
    ),
    'WALLET_REQUIRED',
  );
  await deployWallet(w.deps, me.id);
  const id = (await w.db.query<{ id: string }>('select id from collections')).at(0)!.id;
  assert.equal((await getChainCollection(w.db, id)).state, 'draft');
  assert.equal(await code(() => prepared(w, me, id, 'factory.create')), 'INVALID_TRANSITION');
  await approveAs(w, me, await prepared(w, me, id, 'factory.accept'));
  assert.equal((await getChainCollection(w.db, id)).state, 'accepted');
  await approveAs(w, me, await prepared(w, me, id, 'factory.create'));
  assert.equal((await getChainCollection(w.db, id)).state, 'active');
});

test('cancelled, expired and concurrent approvals; send outage resolved by hash', async () => {
  const w = await world();
  const { dorcas, yusuf, id } = await pair(w);
  const a1 = await prepared(w, yusuf, id, 'factory.accept');
  // The same approval is reused while still valid.
  assert.equal((await prepared(w, yusuf, id, 'factory.accept')).requestId, a1.requestId);
  await cancelApproval(w.deps, yusuf.id, a1.requestId);
  assert.equal(await code(() => approveAs(w, yusuf, a1)), 'TRANSACTION_STATE');
  // Expired signature window.
  const a2 = await prepared(w, yusuf, id, 'factory.accept');
  w.chain.advance(400);
  assert.equal(await code(() => approveAs(w, yusuf, a2)), 'APPROVAL_EXPIRED');
  assert.equal((await getChainRequest(w.db, a2.requestId)).status, 'expired');
  // Two approvals racing for one request: exactly one is sent.
  const a3 = await prepared(w, yusuf, id, 'factory.accept');
  const sent = w.chain.sent.length;
  const both = await Promise.allSettled([approveAs(w, yusuf, a3), approveAs(w, yusuf, a3)]);
  assert.equal(both.filter((x) => x.status === 'fulfilled').length, 1);
  assert.equal(w.chain.sent.length, sent + 1);
  assert.equal((await getChainCollection(w.db, id)).state, 'accepted');

  // Create while the RPC connection drops on send: uncertain, never re-signed, resolved by hash.
  await confirmCheckCode(w.deps, dorcas.id, id, await newCheckCode(w.deps, yusuf.id, id));
  const cr = await prepared(w, dorcas, id, 'factory.create');
  w.chain.sendMode = 'throw';
  const r = await approveAs(w, dorcas, cr);
  assert.equal(r.status, 'uncertain');
  assert.equal((await getChainCollection(w.db, id)).state, 'activation_pending');
  assert.equal(await code(() => prepared(w, dorcas, id, 'factory.create')), 'INVALID_TRANSITION');
  w.chain.sendMode = 'ok';
  const after = await recover(w.deps, cr.requestId);
  assert.equal(after.status, 'confirmed');
  const beforeCheck = w.chain.sent.length;
  assert.match((await chainProgress(w.deps, dorcas.id, id)).state, /_pending$/);
  assert.equal(w.chain.sent.length, beforeCheck);
  await reconcileCollection(w.deps, dorcas.id, id);
  assert.equal((await getChainCollection(w.db, id)).state, 'active');
});

const limitOf = async (f: () => Promise<unknown>) => {
  try {
    await f();
    return null;
  } catch (e) {
    return e instanceof RateLimitError ? { limit: e.limit, seconds: e.retryAfterSeconds } : e;
  }
};
const DAY = 86_400;

test('sponsor limits per account (D35, F11): the right limit, and when it opens', async () => {
  const w = await world();
  const { yusuf, id } = await pair(w);
  await w.db.query(`update transaction_requests set signed_at = null where actor_user_id = $1`, [
    yusuf.id,
  ]);
  const a = await prepared(w, yusuf, id, 'factory.accept');
  const { perActorPerDay } = SPONSOR_LIMITS;
  await fillSigned(w.db, yusuf.id, perActorPerDay - 1, 0, 'mine');
  assert.equal(await limitOf(() => checkSponsorLimits(w.db, yusuf.id)), null, 'one place left');
  // An eleventh and an older one: the place that opens next is the tenth-newest, not the oldest.
  await fillSigned(w.db, yusuf.id, 2, 3600, 'older');
  const r = await limitOf(() => checkSponsorLimits(w.db, yusuf.id));
  assert.ok(r && 'limit' in (r as object));
  const { limit, seconds } = r as { limit: string; seconds: number };
  assert.equal(limit, 'account');
  assert.ok(Math.abs(seconds - (DAY - 3600)) <= 5, String(seconds));
  // Refused before a passkey is asked for, and again if the approval was already open.
  assert.equal(await code(() => prepared(w, yusuf, id, 'factory.accept')), 'RATE_LIMITED');
  const sent = w.chain.sent.length;
  assert.equal(await code(() => approveAs(w, yusuf, a)), 'RATE_LIMITED');
  assert.equal(w.chain.sent.length, sent);
  // Rows outside the window do not count.
  await w.db.query(
    `update transaction_requests set signed_at = signed_at - interval '1 day' where idempotency_key like 'fill-older%'`,
  );
  assert.equal(await limitOf(() => checkSponsorLimits(w.db, yusuf.id)), null);
});

test('sponsor limits: the shared limit is named apart, and the later of two is reported', async () => {
  const w = await world();
  const ada = await w.person('Ada');
  const others: Person[] = [];
  const { perActorPerDay, perDay } = SPONSOR_LIMITS;
  for (let i = 0; i < perDay / perActorPerDay; i++) {
    const p = await w.person(`P${i}`);
    others.push(p);
    await fillSigned(w.db, p.id, perActorPerDay, 7200, `o${i}`);
  }
  const shared = (await limitOf(() => checkSponsorLimits(w.db, ada.id))) as { limit: string };
  assert.equal(shared.limit, 'everyone');
  // This account's own limit opens later than the shared one: that is the time that matters.
  await fillSigned(w.db, others[0]!.id, perActorPerDay, 0, 'late');
  await w.db.query(
    `update transaction_requests set signed_at = signed_at - interval '20 hours'
      where idempotency_key not like 'fill-late%' and signed_at is not null`,
  );
  const own = (await limitOf(() => checkSponsorLimits(w.db, others[0]!.id))) as { limit: string };
  assert.equal(own.limit, 'account');
});

test('sponsor limits are counted again under the signer lease, so parallel approvals cannot pass together', async () => {
  const w = await world();
  const { yusuf, id } = await pair(w);
  await w.db.query(`update transaction_requests set signed_at = null`);
  await fillSigned(w.db, yusuf.id, SPONSOR_LIMITS.perActorPerDay - 1, 0, 'mine');
  const a = await prepared(w, yusuf, id, 'factory.accept');
  // Another request of theirs is signed after this one passed the first check.
  const source = w.chain.sourceAccount.bind(w.chain);
  w.chain.sourceAccount = async (pk) => {
    await fillSigned(w.db, yusuf.id, 1, 0, 'other');
    w.chain.sourceAccount = source;
    return source(pk);
  };
  const sent = w.chain.sent.length;
  assert.equal(await code(() => approveAs(w, yusuf, a)), 'RATE_LIMITED');
  assert.equal(w.chain.sent.length, sent, 'nothing was sent');
  assert.equal((await getChainRequest(w.db, a.requestId)).status, 'cancelled');
  // The collection is not left waiting: the same step works once a place opens.
  await w.db.query(
    `update transaction_requests set signed_at = signed_at - interval '1 day' where idempotency_key like 'fill-%'`,
  );
  const again = await approveAs(w, yusuf, await prepared(w, yusuf, id, 'factory.accept'));
  assert.equal(again.status, 'confirmed');
});

test('grants: own verified wallet only, floor with fresh balance, once per account, no double send', async () => {
  const w = await world();
  const ada = await w.person('Ada');
  assert.equal(
    await code(() => requestGrant(w.deps, { accountId: ada.id, clientKey: 'k1' })),
    'WALLET_REQUIRED',
  );
  await deployWallet(w.deps, ada.id);
  // The real Testnet treasury holds 18.2975 USDC: below the 20 USDC floor, so refused (no faucet).
  w.chain.balances.set(w.treasury.publicKey(), 182_975_000n);
  assert.equal(
    await code(() => requestGrant(w.deps, { accountId: ada.id, clientKey: 'k1' })),
    'GRANT_REFUSED',
  );
  assert.equal((await grantStatus(w.deps, ada.id)).status, 'none', 'nothing reserved');
  w.chain.balances.set(w.treasury.publicKey(), 1_000_000_000n);
  const sent = w.chain.sent.length;
  const [g1, g2] = await Promise.all([
    requestGrant(w.deps, { accountId: ada.id, clientKey: 'k1' }),
    requestGrant(w.deps, { accountId: ada.id, clientKey: 'k1' }).catch((e: KeoError) => e.code),
  ]);
  assert.equal((g1 as { status: string }).status, 'confirmed');
  void g2;
  assert.equal(w.chain.sent.length, sent + 1, 'one transfer only');
  const wallet = (await walletStatus(w.deps, ada.id)).address!;
  assert.equal(w.chain.balances.get(wallet), GRANT_RULES.amountBase);
  assert.equal(
    (await requestGrant(w.deps, { accountId: ada.id, clientKey: 'k1' })).status,
    'confirmed',
  );
  assert.equal(w.chain.sent.length, sent + 1);
  // Missing treasury configuration fails closed.
  const noTreasury = { ...w.deps, config: { ...w.deps.config, treasury: null } };
  assert.equal(
    await code(() => requestGrant(noTreasury, { accountId: ada.id, clientKey: 'k1' })),
    'CHAIN_NOT_CONFIGURED',
  );
});

test('a wallet status read during grant simulation leaves the payment in flight', async () => {
  const w = await world(),
    a = await w.person('Ada');
  await deployWallet(w.deps, a.id);
  w.chain.balances.set(w.treasury.publicKey(), 250000000n);
  const sim = w.chain.simulate.bind(w.chain);
  let observed: string | undefined;
  w.chain.simulate = async (tx, mode) => {
    if (!observed) observed = (await grantStatus(w.deps, a.id)).status;
    return sim(tx, mode);
  };
  const count = w.chain.sent.length;
  const grant = await requestGrant(w.deps, { accountId: a.id, clientKey: 'test' });
  assert.ok(observed && observed !== 'failed');
  assert.equal(grant.status, 'confirmed');
  assert.equal(w.chain.sent.length - count, 1);
});

test('a grant honours the exact floor and a repeat returns the original hash', async () => {
  const w = await world(),
    a = await w.person('Mina');
  await deployWallet(w.deps, a.id);
  const request = () => requestGrant(w.deps, { accountId: a.id, clientKey: 'test' });
  const count = w.chain.sent.length;
  w.chain.balances.set(w.treasury.publicKey(), 249999999n);
  assert.equal(await code(request), 'GRANT_REFUSED');
  w.chain.balances.set(w.treasury.publicKey(), 250000000n);
  const g = await request();
  assert.equal(g.status, 'confirmed');
  assert.equal((await request()).txHash, g.txHash);
  assert.equal(w.chain.sent.length - count, 1);
  assert.equal(w.chain.balances.get((await walletStatus(w.deps, a.id)).address!), 50000000n);
});

test('self renewal preserves terms, requires fresh acceptance and separate creation', async () => {
  const w = await world(),
    me = await w.person('Ada'),
    other = await w.person('Ben');
  await deployWallet(w.deps, me.id);
  const id = await collection(w.db, me.id, 'renew01', true);
  const first = await prepared(w, me, id, 'factory.accept');
  await approveAs(w, me, first);
  const old = (await chainProgress(w.deps, me.id, id)).offer!;
  w.chain.now = old.expiresAtUnix + 1;
  assert.equal((await chainProgress(w.deps, me.id, id)).state, 'approval_expired');
  assert.equal((await getChainCollection(w.db, id)).state, 'accepted');
  assert.equal(await code(() => reconcileCollection(w.deps, other.id, id)), 'NOT_FOUND');
  await reconcileCollection(w.deps, me.id, id);
  assert.equal((await getChainCollection(w.db, id)).state, 'approval_expired');
  assert.equal(await code(() => prepared(w, me, id, 'factory.create')), 'INVALID_TRANSITION');
  const second = await prepared(w, me, id, 'factory.accept');
  assert.notEqual(first.requestId, second.requestId);
  assert.notEqual((await chainProgress(w.deps, me.id, id)).offer!.digest, old.digest);
  assert.equal(second.terms.termsHash, first.terms.termsHash);
  await approveAs(w, me, second);
  assert.equal((await getChainCollection(w.db, id)).state, 'accepted');
  await approveAs(w, me, await prepared(w, me, id, 'factory.create'));
  assert.equal((await getChainCollection(w.db, id)).state, 'active');
});

test('uncertain grant stays reserved on reads and explicit recovery reuses its envelope', async () => {
  const w = await world(),
    ada = await w.person('Ada');
  await deployWallet(w.deps, ada.id);
  w.chain.balances.set(w.treasury.publicKey(), 250000000n);
  w.chain.sendMode = 'drop';
  const start = w.chain.sent.length;
  const pending = await requestGrant(w.deps, { accountId: ada.id, clientKey: 'client' });
  assert.equal(pending.status, 'uncertain');
  const sent = w.chain.sent.length;
  w.chain.sendMode = 'ok';
  assert.deepEqual(await grantStatus(w.deps, ada.id), pending);
  assert.equal(w.chain.sent.length, sent);
  await reconcileGrant(w.deps, ada.id);
  const confirmed = await grantStatus(w.deps, ada.id);
  assert.equal(confirmed.status, 'confirmed');
  assert.equal(confirmed.txHash, w.chain.sent[start]);
  assert.equal(new Set(w.chain.sent.slice(start)).size, 1);
  assert.equal(w.chain.balances.get(w.treasury.publicKey()), 200000000n);
});
