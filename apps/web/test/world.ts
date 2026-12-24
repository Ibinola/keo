// Shared offline test world for Prompt 16 (contributions, indexer, verification): an in-memory
// chain (fakechain.ts), software passkeys and a fresh PGlite database. Offline only: it proves
// Keo's own rules, never Testnet behaviour.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { Keypair } from '@stellar/stellar-sdk';
import { KeoError, type WebAuthnConfig } from '@keo/shared';
import {
  createAccountDraft,
  createAccountWithCredential,
  getChainCollection,
  inviteRecipient,
  migrate,
  openTestDatabase,
  respondToRecipientInvitation,
  type Db,
} from '@keo/db';
import { emptyInput, type Draft, type DraftInput } from '../src/lib/draft';
import { lockDraftForAccount } from '../src/server/lock';
import { CHAIN } from '../src/server/chain/policy';
import type { ChainDeps } from '../src/server/chain/sponsor';
import { deployWallet, walletStatus } from '../src/server/chain/wallet';
import {
  approve,
  confirmCheckCode,
  newCheckCode,
  prepareApproval,
  type PreparedApproval,
} from '../src/server/chain/activation';
import { FakeChain } from './fakechain';
import { shown } from './fx';
import { SoftAuthenticator } from './softauthn';

export const ORIGIN = 'http://localhost:3000';
export const WEBAUTHN: WebAuthnConfig = {
  rpId: 'localhost',
  rpName: 'Keo',
  origins: [ORIGIN],
  secureCookies: false,
  environment: 'local',
};

export const code = async (f: () => Promise<unknown>) => {
  try {
    await f();
    return null;
  } catch (e) {
    return e instanceof KeoError ? e.code : `raw:${String((e as Error).message).slice(0, 160)}`;
  }
};

export interface Person {
  id: string;
  key: SoftAuthenticator;
  wallet?: string;
}

export async function world(db?: Db) {
  const store = db ?? (await openTestDatabase());
  if (!db) await migrate(store);
  const chain = new FakeChain(Math.floor(Date.now() / 1000));
  const deps: ChainDeps = {
    db: store,
    rpc: chain,
    config: {
      constants: CHAIN,
      rpcUrl: 'fake',
      sponsor: Keypair.random(),
      treasury: null,
      envelopeKey: randomBytes(32),
      sponsorship: true,
      grants: true,
    },
    now: () => chain.now,
    sleep: async () => undefined,
    pollMs: 0,
  };
  let n = 0;
  const person = async (name: string, withWallet = true): Promise<Person> => {
    const key = new SoftAuthenticator();
    n += 1;
    const { accountId } = await createAccountWithCredential(store, {
      displayName: name,
      userHandle: 'p'.repeat(41) + String(n).padStart(2, '0'),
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
    const p: Person = { id: accountId, key };
    if (withWallet) {
      await deployWallet(deps, accountId);
      p.wallet = (await walletStatus(deps, accountId)).address!;
    }
    return p;
  };
  return { db: store, chain, deps, person };
}
export type World = Awaited<ReturnType<typeof world>>;

export const input = (over: Partial<DraftInput> = {}): DraftInput => ({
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

let drafts = 0;
export async function lockCollection(
  db: Db,
  owner: string,
  over: Partial<DraftInput> = {},
  now?: number,
) {
  drafts += 1;
  const id = `draft${String(drafts).padStart(4, '0')}`;
  const seen = await shown(db, input(over), now ?? Date.now());
  const d: Draft = {
    v: 1,
    id,
    createdAt: '2026-12-19T09:00:00.000Z',
    updatedAt: '2026-12-19T09:00:00.000Z',
    revision: 1,
    state: 'draft',
    step: 4,
    input: seen.input,
  };
  await createAccountDraft(db, owner, id, d as unknown as Record<string, unknown>);
  const r = await lockDraftForAccount(db, owner, id, 1, seen.confirmed, now);
  assert.ok(r.ok, JSON.stringify(r));
  return r.ok ? r.collectionId : '';
}

const sign = (p: Person, challenge: string, over = {}) =>
  p.key.get({ challenge, rpId: 'localhost' }, ORIGIN, over);

export async function approveAs(w: World, p: Person, prep: PreparedApproval) {
  return approve(w.deps, {
    accountId: p.id,
    requestId: prep.requestId,
    response: sign(p, prep.challenge),
    webauthn: WEBAUTHN,
  });
}

/** An organizer and recipient with wallets, and an ACTIVE collection on the fake factory. */
/** `now` (ms): when it was made, for one that has closed since. The chain's clock must match. */
export async function activeCollection(w: World, over: Partial<DraftInput> = {}, now?: number) {
  const organizer = await w.person('Dorcas');
  const recipient = await w.person('Nafiu');
  const id = await lockCollection(w.db, organizer.id, over, now);
  const at = now === undefined ? new Date() : new Date(now);
  const inv = await inviteRecipient(
    w.db,
    { collectionId: id, organizerId: organizer.id, ttlSeconds: 3600 },
    at,
  );
  await respondToRecipientInvitation(
    w.db,
    { token: inv.token, accountId: recipient.id, decision: 'bind' },
    at,
  );
  const prep = (who: Person, operation: PreparedApproval['operation']) =>
    prepareApproval(w.deps, { accountId: who.id, collectionId: id, operation, rpId: 'localhost' });
  await approveAs(w, recipient, await prep(recipient, 'factory.accept'));
  await confirmCheckCode(w.deps, organizer.id, id, await newCheckCode(w.deps, recipient.id, id));
  await approveAs(w, organizer, await prep(organizer, 'factory.create'));
  const c = await getChainCollection(w.db, id);
  assert.equal(c.state, 'active');
  return { organizer, recipient, id, pot: c.potAddress! };
}

/** `n` signed sponsored steps of an account, the newest `age` seconds old, one minute apart. */
export async function fillSigned(db: Db, actorId: string, n: number, age: number, tag: string) {
  for (let i = 0; i < n; i++)
    await db.query(
      `insert into transaction_requests(idempotency_key, actor_user_id, operation, network, intent, intent_hash, signed_at)
       values ($1,$2,'factory.accept','testnet','{"x":1}',$3, now() - make_interval(secs => $4))`,
      [`fill-${tag}:${i}`, actorId, 'f'.repeat(64), age + i * 60],
    );
}

export { sign };
