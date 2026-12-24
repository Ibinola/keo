// Steps that stop before anything is signed (a crash, a busy signer) must never leave a wallet or a
// collection waiting for a transaction that cannot exist; and a silent RPC must not hold Keo up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Networks } from '@stellar/stellar-sdk';
import {
  getAccountWallet,
  getChainCollection,
  getChainRequest,
  inviteRecipient,
  loadMigrations,
  migrate,
  openTestDatabase,
  respondToRecipientInvitation,
  tryAcquireLease,
  releaseLease,
  recordPotVerification,
} from '@keo/db';
import { deployWallet, walletStatus } from '../src/server/chain/wallet';
import { walletAffordability, withTimeout } from '../src/server/chain/affordability';
import { prepareApproval, reconcileCollection } from '../src/server/chain/activation';
import { submit, type ChainDeps } from '../src/server/chain/sponsor';
import { RPC_TIMEOUT_MS, createRpc } from '../src/server/chain/rpc';
import { activeCollection, approveAs, code, lockCollection, world, type World } from './world';

/** Lets `real` pass until the write matching `sql` has happened, then every query fails: a crash. */
function crashAfter(w: World, sql: RegExp): ChainDeps {
  let dead = false;
  const wrap = (db: World['db']): World['db'] =>
    new Proxy(db, {
      get(t, k) {
        if (k === 'query')
          return async (q: string, a?: unknown[]) => {
            if (dead) throw new Error('process gone');
            return t.query(q, a);
          };
        if (k === 'transaction')
          return async (fn: (tx: World['db']) => Promise<unknown>) => {
            if (dead) throw new Error('process gone');
            let hit = false;
            const out = await t.transaction((tx) =>
              fn(
                new Proxy(tx, {
                  get(x, kk) {
                    if (kk !== 'query') return Reflect.get(x, kk);
                    return (q: string, a?: unknown[]) => {
                      if (sql.test(`${q} ${JSON.stringify(a ?? [])}`)) hit = true;
                      return x.query(q, a);
                    };
                  },
                }),
              ),
            );
            if (hit) dead = true;
            return out;
          };
        const v = Reflect.get(t, k) as unknown;
        return typeof v === 'function' ? v.bind(t) : v;
      },
    });
  return { ...w.deps, db: wrap(w.db) };
}

/** The dead process's leases, which would expire by themselves after a minute. */
const expireLeases = (w: World) => w.db.query('delete from coordination_leases');

async function invited(w: World, over: Parameters<typeof lockCollection>[2] = {}) {
  const organizer = await w.person('Dorcas');
  const recipient = await w.person('Nafiu');
  const id = await lockCollection(w.db, organizer.id, over);
  const inv = await inviteRecipient(w.db, {
    collectionId: id,
    organizerId: organizer.id,
    ttlSeconds: 3600,
  });
  await respondToRecipientInvitation(w.db, {
    token: inv.token,
    accountId: recipient.id,
    decision: 'bind',
  });
  const prep = (operation: 'factory.accept' | 'factory.revoke' = 'factory.accept') =>
    prepareApproval(w.deps, {
      accountId: recipient.id,
      collectionId: id,
      operation,
      rpId: 'localhost',
    });
  return { organizer, recipient, id, prep };
}

test('a crash after a collection moved but before signing is undone, then the step works again', async () => {
  const w = await world();
  const { recipient, id, prep } = await invited(w);
  const first = await prep();
  const dying = { ...w, deps: crashAfter(w, /collection\.submit_acceptance/) };
  await assert.rejects(approveAs(dying, recipient, first));
  assert.equal((await getChainCollection(w.db, id)).state, 'acceptance_pending');
  const stuck = await getChainRequest(w.db, first.requestId);
  assert.equal(stuck.status, 'awaiting_authorization');
  assert.equal(stuck.hash, null);

  // While the approval may still be running (it holds this lease) nothing is undone.
  await expireLeases(w);
  const lease = `request:${first.requestId}`;
  const token = await tryAcquireLease(w.db, lease, 'other', 60_000);
  await reconcileCollection(w.deps, recipient.id, id);
  assert.equal((await getChainCollection(w.db, id)).state, 'acceptance_pending');
  await releaseLease(w.db, lease, 'other', token!);

  const sent = w.chain.sent.length;
  await reconcileCollection(w.deps, recipient.id, id);
  assert.equal((await getChainCollection(w.db, id)).state, 'invitation_pending');
  assert.equal((await getChainRequest(w.db, first.requestId)).status, 'cancelled');
  assert.equal(w.chain.sent.length, sent, 'undoing sends nothing');
  // The old approval is dead; a new one goes through.
  assert.equal(await code(() => approveAs(w, recipient, first)), 'TRANSACTION_STATE');
  await approveAs(w, recipient, await prep());
  assert.equal((await getChainCollection(w.db, id)).state, 'accepted');
});

test('a failed acceptance can be tried again; one that is alive or finished cannot be replaced', async () => {
  const w = await world();
  const { recipient, id, prep } = await invited(w);
  // Refused by the fee cap before signing, then rejected by the network: both end the attempt.
  const fee = w.chain.fees.accept!;
  const costly = await prep();
  w.chain.fees.accept = 50_000_000;
  assert.equal(await code(() => approveAs(w, recipient, costly)), 'POLICY_REJECTED');
  assert.equal((await getChainCollection(w.db, id)).state, 'invitation_pending');
  w.chain.fees.accept = fee;
  w.chain.sendMode = 'fail_onchain';
  assert.equal((await approveAs(w, recipient, await prep())).status, 'failed');
  w.chain.sendMode = 'ok';
  const last = await prep();
  await approveAs(w, recipient, last);
  assert.equal((await getChainCollection(w.db, id)).state, 'accepted');

  // A live or confirmed acceptance keeps its own request, whatever asks.
  await assert.rejects(
    w.db.query(
      `update recipient_acceptances set status = 'pending', accept_request_id = $2 where collection_id = $1`,
      [id, costly.requestId],
    ),
    /identity and evidence cannot change/,
  );
});

test('a failed revocation can be tried again', async () => {
  const w = await world();
  const { recipient, id, prep } = await invited(w);
  await approveAs(w, recipient, await prep());
  w.chain.sendMode = 'fail_onchain';
  assert.equal((await approveAs(w, recipient, await prep('factory.revoke'))).status, 'failed');
  assert.equal((await getChainCollection(w.db, id)).state, 'accepted');
  w.chain.sendMode = 'ok';
  assert.equal((await approveAs(w, recipient, await prep('factory.revoke'))).status, 'confirmed');
  const { status, revoke_request_id: linked } = (
    await w.db.query<{ status: string; revoke_request_id: string }>(
      'select status, revoke_request_id from recipient_acceptances where collection_id = $1',
      [id],
    )
  )[0]!;
  assert.equal(status, 'revoked');
  assert.equal((await getChainRequest(w.db, linked)).status, 'confirmed');
});

test('collections already stuck under the old rule recover once migration 0011 is applied', async () => {
  const db = await openTestDatabase();
  await migrate(
    db,
    loadMigrations().filter((m) => m.name < '0011'),
  );
  const w = await world(db);
  const { recipient, id, prep } = await invited(w);
  // A failed acceptance could not be repeated.
  w.chain.sendMode = 'fail_onchain';
  await approveAs(w, recipient, await prep());
  w.chain.sendMode = 'ok';
  const again = await prep();
  await assert.rejects(approveAs(w, recipient, again), /identity and evidence cannot change/);
  assert.deepEqual(await migrate(db), [
    '0011_approval_retry.sql',
    '0012_contribution_pauses.sql',
    '0013_fx_snapshots.sql',
  ]);
  await approveAs(w, recipient, again);
  assert.equal((await getChainCollection(db, id)).state, 'accepted');
  await db.close();

  // A repeated revocation landed but was never recorded.
  const old = await openTestDatabase();
  await migrate(
    old,
    loadMigrations().filter((m) => m.name < '0011'),
  );
  const x = await world(old);
  const s = await invited(x);
  await approveAs(x, s.recipient, await s.prep());
  x.chain.sendMode = 'fail_onchain';
  await approveAs(x, s.recipient, await s.prep('factory.revoke'));
  x.chain.sendMode = 'ok';
  await assert.rejects(approveAs(x, s.recipient, await s.prep('factory.revoke')));
  assert.equal((await getChainCollection(old, s.id)).state, 'revocation_pending');
  const sent = x.chain.sent.length;
  await migrate(old);
  await reconcileCollection(x.deps, s.recipient.id, s.id);
  assert.equal((await getChainCollection(old, s.id)).state, 'revoked');
  assert.equal(x.chain.sent.length, sent, 'recovery sends nothing');
  await old.close();
});

test('close to the deadline, a revoked recipient can be invited and accept again', async () => {
  const w = await world();
  const deadline = new Date((w.chain.now + 2 * 86_400) * 1000).toISOString().slice(0, 16);
  const { organizer, recipient, id, prep } = await invited(w, { deadlineLocal: deadline });
  await approveAs(w, recipient, await prep());
  await approveAs(w, recipient, await prep('factory.revoke'));
  assert.equal((await getChainCollection(w.db, id)).state, 'revoked');
  const inv = await inviteRecipient(w.db, {
    collectionId: id,
    organizerId: organizer.id,
    ttlSeconds: 3600,
  });
  await respondToRecipientInvitation(w.db, {
    token: inv.token,
    accountId: recipient.id,
    decision: 'bind',
  });
  await approveAs(w, recipient, await prep());
  assert.equal((await getChainCollection(w.db, id)).state, 'accepted');
});

test('a submission that never reaches signing leaves no open request', async () => {
  const w = await world();
  const { prep } = await invited(w);
  const p = await prep();
  // The signer's lease cannot be taken: the database refuses it, as when it stays busy.
  const busy: ChainDeps = {
    ...w.deps,
    db: new Proxy(w.db, {
      get(t, k) {
        if (k === 'query')
          return async (q: string, a?: unknown[]) => {
            if (/into coordination_leases/.test(q)) throw new Error('busy');
            return t.query(q, a);
          };
        const v = Reflect.get(t, k) as unknown;
        return typeof v === 'function' ? v.bind(t) : v;
      },
    }),
  };
  const sent = w.chain.sent.length;
  await assert.rejects(
    submit(busy, {
      requestId: p.requestId,
      signer: w.deps.config.sponsor,
      maxFee: 1,
      auth: [],
      build: () => assert.fail('never built'),
    }),
  );
  assert.equal((await getChainRequest(w.db, p.requestId)).status, 'cancelled');
  assert.equal(w.chain.sent.length, sent);
});

test('a wallet setup that stopped before signing can be started again and sends one wallet', async () => {
  const w = await world();
  const ada = await w.person('Ada', false);
  await assert.rejects(deployWallet(crashAfter(w, /set prepared_entry/), ada.id));
  await expireLeases(w);
  const stopped = await getAccountWallet(w.db, ada.id);
  assert.ok(stopped?.deployRequestId, 'the attempt is linked before it is prepared');
  assert.equal((await walletStatus(w.deps, ada.id)).status, 'pending');
  const again = await walletAffordability(
    {
      db: w.db,
      rpc: w.chain,
      now: w.deps.now,
      config: w.deps.config,
      sponsorship: true,
      configured: true,
      source: w.deps.config.sponsor.publicKey(),
    } as unknown as Parameters<typeof walletAffordability>[0],
    ada.id,
  );
  assert.notEqual(again.state, 'not-needed');
  assert.equal(w.chain.sent.length, 0);
  assert.equal((await deployWallet(w.deps, ada.id)).status, 'deployed');
  assert.equal(w.chain.sent.length, 1);
});

test('a silent RPC server is given up on, and a slow balance is left out', async () => {
  const real = globalThis.fetch;
  // Accepts the request and never answers; it ends only when the caller gives up.
  globalThis.fetch = (_url, init) =>
    new Promise((_, no) => {
      init?.signal?.addEventListener('abort', () => no(init.signal!.reason));
    });
  try {
    const rpc = createRpc('https://rpc.invalid', Networks.TESTNET, 100);
    await assert.rejects(rpc.latestLedger(), /timeout/);
    assert.ok(RPC_TIMEOUT_MS <= 30_000);
  } finally {
    globalThis.fetch = real;
  }
  await assert.rejects(withTimeout(20, new Promise(() => undefined)), /timeout/);
  assert.equal(await withTimeout(1_000, Promise.resolve(7)), 7);
});

test('a pot that keeps failing verification is recorded once, and every change is recorded', async () => {
  const w = await world();
  const { id } = await activeCollection(w);
  const rows = async () =>
    (
      await w.db.query<{ status: string }>(
        'select status from pot_verifications where collection_id = $1 order by checked_at, id',
        [id],
      )
    ).map((r) => r.status);
  const base = (await rows()).length;
  const put = (status: 'verified' | 'mismatch' | 'unavailable', reason: string | null) =>
    recordPotVerification(w.db, {
      collectionId: id,
      status,
      ledger: status === 'verified' ? 5 : null,
      reason,
      proof: {},
    });
  for (let i = 0; i < 5; i++) await put('unavailable', 'network error');
  assert.equal((await rows()).length, base + 1);
  for (let i = 0; i < 3; i++) await put('mismatch', 'pot code');
  assert.equal((await rows()).length, base + 2);
  await put('verified', null);
  await put('verified', null);
  await put('unavailable', 'network error');
  assert.equal((await rows()).length, base + 5);
});
