// Guided release (payout, D04, D53). A signed-in organizer, recipient or member asks Keo to call the
// pot's `release(caller)` from their OWN verified passkey wallet, sponsored by Keo. The pot pays its
// whole settlement-token balance to the immutable recipient; no function takes a destination. The
// app pre-checks D04 (shared `releaseDecision`) on freshly read chain state; the contract enforces
// it again. Before preparing and again before signing: the pot is re-verified, the index reconciled
// and the balance, payout count and deadline re-read. Nothing here accepts a host function, XDR,
// destination, caller or amount from the client.
import { Address, StrKey, scValToNative, xdr } from '@stellar/stellar-sdk';
import {
  applyEvent,
  createRequest,
  getAccountWallet,
  getChainCollection,
  getChainRequest,
  latestReconciliation,
  loadAccounting,
  memberOf,
  setPrepared,
  type ChainCollection,
  type ChainRequest,
  type Db,
} from '@keo/db';
import {
  KeoError,
  TERMINAL,
  releaseDecision,
  type ReleaseCaller,
  type ReleaseDecision,
  type WebAuthnConfig,
} from '@keo/shared';
import { signWithPasskey } from './approvals';
import { buildTx, checkTransferAuth } from './contribute';
import { ensurePotStream, syncPot } from './indexer';
import { authDigest, checkSignedEntry } from './policy';
import { reconcilePot } from './reconcile';
import { refuseCertainOverrun } from './fee-floor';
import { checkSponsorLimits, recover, serialised, submit, type ChainDeps } from './sponsor';
import { verifyCollectionPot } from './verify';

export const RELEASE_OPERATION = 'pot.release';
/**
 * Release fee cap (stroops), D53. A release transfers the balance, extends the pot instance and
 * may extend a first-time caller wallet's rule entries (about 0.7M each, see D52), so it shares
 * the guided-payment cap.
 */
export const RELEASE_MAX_FEE = 2_000_000;

// D61. Testnet storage rent can spike. Bound the extra sponsorship to the
// verified recipient claiming the first payout after closing, never a late sweep.
// The enforce simulation and normal sponsor limits still apply before signing.
export const FIRST_RECIPIENT_MAX_FEE = 8_000_000;

const no = (detail: string): never => {
  throw new KeoError('POLICY_REJECTED', detail);
};
const final = (s: string) => (TERMINAL as readonly string[]).includes(s);

// ---------------------------------------------------------------- the exact call

/** `pot.release(caller)`: the only call this module ever sponsors. */
export function releaseCall(pot: string, caller: string): xdr.InvokeContractArgs {
  return new xdr.InvokeContractArgs({
    contractAddress: new Address(pot).toScAddress(),
    functionName: 'release',
    args: [new Address(caller).toScVal()],
  });
}

/** Policy check of a call: this verified pot, `release`, one argument that is the caller wallet. */
export function checkReleaseCall(call: xdr.InvokeContractArgs, pot: string, caller: string): void {
  if (Address.fromScAddress(call.contractAddress).toString() !== pot)
    no('only this collection’s pot can be called');
  if (call.functionName.toString() !== 'release') no('only release is sponsored');
  if (call.args.length !== 1) no('release takes one argument');
  const who = Address.fromScVal(call.args[0]!).toString();
  if (!StrKey.isValidContract(who) || who !== caller) no('caller must be the account wallet');
}

// ---------------------------------------------------------------- guard (re-run before signing)

interface ReleaseGuarded {
  collection: ChainCollection;
  pot: string;
  recipient: string;
  caller: string;
  role: ReleaseCaller;
  balanceBase: bigint;
  positivePayouts: number;
  decision: ReleaseDecision;
}

async function access(deps: Pick<ChainDeps, 'db'>, accountId: string, collectionId: string) {
  const c = await getChainCollection(deps.db, collectionId).catch(() => {
    throw new KeoError('NOT_FOUND');
  });
  const member = await memberOf(deps.db, c.id, accountId);
  if (!member && c.organizerId !== accountId && c.recipientId !== accountId)
    throw new KeoError('NOT_FOUND');
  return c;
}

/** The pot's own payout count, read live (`state().payouts`; only positive releases count). */
async function livePayouts(deps: ChainDeps, pot: string): Promise<number> {
  const v = await deps.rpc.view(pot, 'state', []).catch(() => null);
  if (!v?.ok) throw new KeoError('CHAIN_UNAVAILABLE', 'pot state unreadable');
  const st = scValToNative(v.value) as Record<string, unknown> | null;
  const n = Number(st?.payouts ?? NaN);
  if (!Number.isInteger(n) || n < 0) throw new KeoError('CHAIN_UNAVAILABLE', 'pot state shape');
  return n;
}

/**
 * Everything that must hold right now: access, active collection, the account's own deployed
 * wallet, a freshly verified pot, a reconciled balance, and D04 on the live balance and payout
 * count. Throws RELEASE_NOT_ALLOWED or NOTHING_TO_RELEASE when D04 says no.
 */
async function guard(
  deps: ChainDeps,
  accountId: string,
  collectionId: string,
): Promise<ReleaseGuarded> {
  const c = await access(deps, accountId, collectionId);
  if (c.state !== 'active') throw new KeoError('INVALID_TRANSITION', c.state);
  const wallet = await getAccountWallet(deps.db, accountId);
  if (!wallet?.credential || wallet.status !== 'deployed' || !wallet.address)
    throw new KeoError('WALLET_REQUIRED');
  const verified = await verifyCollectionPot(deps, c.id);
  await ensurePotStream(deps, verified.pot, verified.createdLedger);
  const rec = await reconcilePot(deps, c.id, verified.pot);
  if (rec.outcome !== 'reconciled' || rec.onChainBalanceBase === null)
    throw new KeoError('NOT_RECONCILED', rec.outcome);
  const positivePayouts = await livePayouts(deps, verified.pot);
  const organizer = String(verified.proof.organizer);
  const role: ReleaseCaller =
    c.organizerId === accountId && wallet.address === organizer ? 'organizer' : 'other';
  const decision = releaseDecision(role, {
    now: deps.now(),
    deadline: c.deadlineUnix,
    positivePayouts,
    balanceBase: rec.onChainBalanceBase,
  });
  if (!decision.allowed)
    throw new KeoError(
      decision.reason === 'nothing-to-release' ? 'NOTHING_TO_RELEASE' : 'RELEASE_NOT_ALLOWED',
    );
  return {
    collection: c,
    pot: verified.pot,
    recipient: String(verified.proof.recipient),
    caller: wallet.address,
    role,
    balanceBase: rec.onChainBalanceBase,
    positivePayouts,
    decision,
  };
}

// ---------------------------------------------------------------- prepare

export interface PreparedRelease {
  requestId: string;
  challenge: string;
  credentialId: string;
  rpId: string;
  /** Everything the passkey approves, shown in full before approval. */
  review: {
    amountBase: string;
    pot: string;
    recipient: string;
    caller: string;
    reason: Extract<ReleaseDecision, { allowed: true }>['reason'];
    asset: string;
    network: 'testnet';
    signatureExpirationLedger: number;
  };
}

function parseKey(v: unknown): string {
  if (typeof v !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(v))
    throw new KeoError('REQUEST_REFUSED', 'idempotency key');
  return `release:${v}`;
}

interface ReleaseIntent {
  pot: string;
  caller: string;
  recipient: string;
  amount: string;
}

const intentOf = (r: ChainRequest): ReleaseIntent => JSON.parse(r.intent) as ReleaseIntent;

async function prepared(
  deps: ChainDeps,
  r: ChainRequest,
  accountId: string,
  rpId: string,
  reason: PreparedRelease['review']['reason'],
): Promise<PreparedRelease> {
  const wallet = await getAccountWallet(deps.db, accountId);
  if (!wallet?.credential) throw new KeoError('WALLET_REQUIRED');
  if (wallet.credential.rpId !== rpId)
    throw new KeoError('WALLET_REQUIRED', 'passkey belongs to another site');
  const entry = xdr.SorobanAuthorizationEntry.fromXDR(r.preparedEntry!, 'base64');
  const k = deps.config.constants;
  const i = intentOf(r);
  return {
    requestId: r.id,
    challenge: authDigest(entry, r.signatureExpirationLedger!, k.network).toString('base64url'),
    credentialId: wallet.credential.credentialId,
    rpId,
    review: {
      amountBase: i.amount,
      pot: i.pot,
      recipient: i.recipient,
      caller: i.caller,
      reason,
      asset: k.tokenAsset,
      network: 'testnet',
      signatureExpirationLedger: r.signatureExpirationLedger!,
    },
  };
}

/** This collection's release requests that are not finished, oldest first. */
async function openReleases(deps: Pick<ChainDeps, 'db'>, collectionId: string) {
  const rows = await deps.db.query<{ id: string }>(
    `select id from transaction_requests where collection_id = $1 and operation = $2
       and status not in ('confirmed','failed','expired','cancelled') order by created_at`,
    [collectionId, RELEASE_OPERATION],
  );
  return Promise.all(rows.map((r) => getChainRequest(deps.db, r.id)));
}

/**
 * Release decisions for one collection run one at a time in this process (prepare, and approve
 * from its guard to its send). Two approvals that both passed review can therefore never both
 * send: the second re-reads the pot after the first and is withdrawn when nothing is left or the
 * amount changed. A durable lease (D56), so this holds across processes and deploy overlap too.
 */
const oneAtATime = <T>(db: Db, collectionId: string, fn: () => Promise<T>) =>
  serialised(db, `release:${collectionId}`, fn);

/**
 * Prepares one release for the signed-in account: checks everything, records the exact
 * authorization entry the wallet must sign. Repeating the same idempotency key resumes the same
 * prepared release. A release that may still reach the network blocks a new one (for anyone).
 */
export async function prepareRelease(
  deps: ChainDeps,
  p: { accountId: string; collectionId: string; idempotencyKey: unknown; rpId: string },
): Promise<PreparedRelease> {
  const key = parseKey(p.idempotencyKey);
  return oneAtATime(deps.db, p.collectionId, () => prepareLocked(deps, p, key));
}

/** D53 and D61: the cap for this caller and this moment, the same at review and before signing. */
const releaseCap = (g: ReleaseGuarded, accountId: string): number =>
  g.decision.allowed &&
  g.decision.reason === 'after-deadline' &&
  g.positivePayouts === 0 &&
  g.collection.recipientId === accountId &&
  g.caller === g.recipient
    ? FIRST_RECIPIENT_MAX_FEE
    : RELEASE_MAX_FEE;

async function prepareLocked(
  deps: ChainDeps,
  p: { accountId: string; collectionId: string; rpId: string },
  key: string,
): Promise<PreparedRelease> {
  const g = await guard(deps, p.accountId, p.collectionId);
  if (!g.decision.allowed) throw new KeoError('RELEASE_NOT_ALLOWED'); // narrowed by guard
  await checkSponsorLimits(deps.db, p.accountId); // before a passkey is asked for in vain

  const used = (
    await deps.db.query<{ id: string }>(
      'select id from transaction_requests where actor_user_id = $1 and idempotency_key = $2',
      [p.accountId, key],
    )
  )[0];
  if (used) {
    const r = await getChainRequest(deps.db, used.id);
    const latest = (await deps.rpc.latestLedger()).sequence;
    if (
      r.operation === RELEASE_OPERATION &&
      r.collectionId === g.collection.id &&
      r.status === 'awaiting_authorization' &&
      intentOf(r).amount === g.balanceBase.toString() &&
      (r.signatureExpirationLedger ?? 0) > latest + 5
    )
      return prepared(deps, r, p.accountId, p.rpId, g.decision.reason);
    throw new KeoError('TRANSACTION_STATE', r.status);
  }

  for (const r of await openReleases(deps, g.collection.id)) {
    if (r.status === 'prepared' || r.status === 'awaiting_authorization') {
      // An unsigned approval of this account is replaced; another account's is left alone (the
      // guard runs again before anything is signed, so two approvals can never both pay).
      if (r.actor === p.accountId) await applyEvent(deps.db, r.id, { type: 'cancel' });
    } else throw new KeoError('TRANSACTION_UNCERTAIN', `release ${r.status}`);
  }

  const call = releaseCall(g.pot, g.caller);
  checkReleaseCall(call, g.pot, g.caller);
  const rec = await deps.rpc.simulate(
    buildTx(deps, await deps.rpc.sourceAccount(deps.config.sponsor.publicKey()), call, []),
    'record',
  );
  if (!rec.ok) throw new KeoError('POLICY_REJECTED', `simulation: ${rec.error}`);
  const { entry, expiration } = checkTransferAuth(call, g.caller, rec.auth, rec.latestLedger);
  await refuseCertainOverrun(deps, {
    call,
    wallet: g.caller,
    maxFee: releaseCap(g, p.accountId),
  });

  const { request, created } = await createRequest(deps.db, {
    actorUserId: p.accountId,
    idempotencyKey: key,
    operation: RELEASE_OPERATION,
    network: 'testnet',
    collectionId: g.collection.id,
    amountBase: g.balanceBase,
    intent: JSON.stringify({
      pot: g.pot,
      caller: g.caller,
      recipient: g.recipient,
      amount: g.balanceBase.toString(),
    } satisfies ReleaseIntent),
    expiresAtUnix: deps.now() + 15 * 60,
  });
  if (!created) throw new KeoError('TRANSACTION_STATE', request.status);
  await setPrepared(deps.db, request.id, {
    entry: entry.toXDR('base64'),
    expirationLedger: expiration,
    signer: g.caller,
  });
  return prepared(
    deps,
    await getChainRequest(deps.db, request.id),
    p.accountId,
    p.rpId,
    g.decision.reason,
  );
}

// ---------------------------------------------------------------- approve, submit, settle

/**
 * Verifies the passkey approval and submits the sponsored release. The guard runs again first; if
 * the pot, the caller, D04 or the balance shown in the review changed, the request is withdrawn
 * unsigned and nothing is sent.
 */
export async function approveRelease(
  deps: ChainDeps,
  p: { accountId: string; requestId: string; response: unknown; webauthn: WebAuthnConfig },
): Promise<ReleaseRequestView> {
  const r = await getChainRequest(deps.db, p.requestId).catch(() => null);
  if (!r || r.actor !== p.accountId || r.operation !== RELEASE_OPERATION || !r.collectionId)
    throw new KeoError('NOT_FOUND');
  return oneAtATime(deps.db, r.collectionId, () => approveLocked(deps, p));
}

async function approveLocked(
  deps: ChainDeps,
  p: { accountId: string; requestId: string; response: unknown; webauthn: WebAuthnConfig },
): Promise<ReleaseRequestView> {
  // Re-read inside the lock: a concurrent approval of the same request may have moved it on.
  const r = await getChainRequest(deps.db, p.requestId);
  if (!r.collectionId) throw new KeoError('NOT_FOUND');
  if (r.status !== 'awaiting_authorization' || !r.preparedEntry || !r.signatureExpirationLedger)
    throw new KeoError('TRANSACTION_STATE', r.status);
  const intent = intentOf(r);
  const withdraw = async (e: unknown): Promise<never> => {
    await applyEvent(deps.db, r.id, { type: 'cancel' }).catch(() => undefined);
    throw e;
  };
  let g: ReleaseGuarded;
  try {
    g = await guard(deps, p.accountId, r.collectionId);
    if (g.pot !== intent.pot || g.caller !== intent.caller || g.recipient !== intent.recipient)
      throw new KeoError('TERMS_MISMATCH', 'release details changed');
    if (g.balanceBase.toString() !== intent.amount)
      throw new KeoError('TERMS_MISMATCH', 'the balance changed since the review');
    for (const o of await openReleases(deps, g.collection.id))
      if (o.id !== r.id && !['prepared', 'awaiting_authorization'].includes(o.status))
        throw new KeoError('TRANSACTION_UNCERTAIN', `release ${o.status}`);
  } catch (e) {
    // Unavailable checks leave the approval open for a retry; changed facts withdraw it.
    if (
      e instanceof KeoError &&
      ['POT_UNVERIFIED', 'NOT_RECONCILED', 'CHAIN_UNAVAILABLE', 'TRANSACTION_UNCERTAIN'].includes(
        e.code,
      )
    )
      throw e;
    return withdraw(e);
  }
  const call = releaseCall(g.pot, g.caller);
  checkReleaseCall(call, g.pot, g.caller);
  const preparedEntry = xdr.SorobanAuthorizationEntry.fromXDR(r.preparedEntry, 'base64');
  const fn = preparedEntry.rootInvocation.function;
  if (
    fn.type !== 'sorobanAuthorizedFunctionTypeContractFn' ||
    fn.contractFn.toXDR('base64') !== call.toXDR('base64')
  )
    return withdraw(new KeoError('POLICY_REJECTED', 'prepared call differs'));

  const signed = await signWithPasskey(deps, {
    accountId: p.accountId,
    preparedEntry: r.preparedEntry,
    expirationLedger: r.signatureExpirationLedger,
    response: p.response,
    webauthn: p.webauthn,
  });
  const latest = (await deps.rpc.latestLedger()).sequence;
  try {
    checkSignedEntry(r.preparedEntry, signed, latest);
  } catch (e) {
    await applyEvent(deps.db, r.id, { type: 'expire' }).catch(() => undefined);
    throw e;
  }
  await checkSponsorLimits(deps.db, p.accountId);
  try {
    await submit(deps, {
      requestId: r.id,
      signer: deps.config.sponsor,
      maxFee: releaseCap(g, p.accountId),
      auth: [signed],
      build: (src) => buildTx(deps, src, call, [signed]),
    });
  } finally {
    await settleRelease(deps, r.id);
  }
  return releaseRequestView(await getChainRequest(deps.db, r.id));
}

/** Resolves a release by its hash (never by re-signing), then indexes and reconciles the pot. */
export async function settleRelease(deps: ChainDeps, requestId: string): Promise<void> {
  let r = await getChainRequest(deps.db, requestId);
  if (!final(r.status) && r.hash) {
    await recover(deps, r.id).catch(() => undefined);
    r = await getChainRequest(deps.db, r.id);
  }
  if (r.status !== 'confirmed' || !r.collectionId) return;
  const pot = intentOf(r).pot;
  await syncPot(deps, pot).catch(() => undefined);
  await reconcilePot(deps, r.collectionId, pot).catch(() => undefined);
}

/** Guarded POST: settles this collection's unfinished releases (any actor's) by their hashes. */
export async function refreshReleases(
  deps: ChainDeps,
  accountId: string,
  collectionId: string,
): Promise<void> {
  const c = await access(deps, accountId, collectionId);
  for (const r of await openReleases(deps, c.id)) if (r.hash) await settleRelease(deps, r.id);
}

export async function cancelRelease(deps: ChainDeps, accountId: string, requestId: string) {
  const r = await getChainRequest(deps.db, requestId).catch(() => null);
  if (!r || r.actor !== accountId || r.operation !== RELEASE_OPERATION)
    throw new KeoError('NOT_FOUND');
  if (r.status === 'prepared' || r.status === 'awaiting_authorization')
    await applyEvent(deps.db, r.id, { type: 'cancel' });
}

// ---------------------------------------------------------------- views (passive)

export type ReleaseRequestState =
  'awaiting_approval' | 'sent' | 'uncertain' | 'done' | 'failed' | 'not_sent';

export interface ReleaseRequestView {
  requestId: string;
  state: ReleaseRequestState;
  amountBase: string;
  txHash: string | null;
  createdAt: string;
}

function releaseRequestView(r: ChainRequest): ReleaseRequestView {
  const state: ReleaseRequestState =
    r.status === 'prepared' || r.status === 'awaiting_authorization'
      ? 'awaiting_approval'
      : r.status === 'submitting' || r.status === 'submitted'
        ? 'sent'
        : r.status === 'confirmed'
          ? 'done'
          : r.status === 'failed'
            ? 'failed'
            : r.status === 'uncertain'
              ? 'uncertain'
              : 'not_sent';
  return {
    requestId: r.id,
    state,
    amountBase: intentOf(r).amount,
    txHash: r.hash,
    createdAt: r.createdAt,
  };
}

export interface PayoutView {
  txHash: string;
  ledger: number;
  closedAt: string | null;
  amountBase: string;
}

export interface ReleaseView {
  role: ReleaseCaller;
  deadlineUnix: number;
  deadlinePassed: boolean;
  /** Indexed positive payouts (the pot only emits `released` for a positive amount). */
  payouts: PayoutView[];
  /** Balance at the last reconciliation, when it reconciled; null otherwise. */
  balanceBase: string | null;
  /** D04 on stored facts. The server re-checks everything live before preparing and signing. */
  decision: ReleaseDecision | null;
  /** This account's release requests, newest first, at most five. */
  requests: ReleaseRequestView[];
  /** Another person's release may still reach the network: nobody can start one until it settles. */
  othersInFlight: boolean;
}

/** Passive projection (GET): stored facts only, no network call. */
export async function releaseView(
  deps: Pick<ChainDeps, 'db' | 'now'>,
  accountId: string,
  collectionId: string,
): Promise<ReleaseView> {
  const c = await access(deps, accountId, collectionId);
  const reconciliation = await latestReconciliation(deps.db, c.id);
  const role: ReleaseCaller = c.organizerId === accountId ? 'organizer' : 'other';
  const payouts = c.potAddress
    ? (
        await deps.db.query<{
          tx_hash: string;
          ledger: string | number;
          closed_at: string | Date | null;
          amount: string | bigint;
        }>(
          `select tx_hash, ledger, closed_at, amount from chain_events
            where network = 'testnet' and pot_address = $1 and name = 'released' and not is_synthetic
            order by ledger desc`,
          [c.potAddress],
        )
      ).map((e) => ({
        txHash: e.tx_hash,
        ledger: Number(e.ledger),
        closedAt:
          e.closed_at === null
            ? null
            : e.closed_at instanceof Date
              ? e.closed_at.toISOString()
              : e.closed_at,
        amountBase: String(e.amount),
      }))
    : [];
  // Shown only while the last reconciled balance still equals what Keo has counted since: a
  // payment counted after that check makes the stored balance stale (seen live on 20 Dec).
  const held = (await loadAccounting(deps.db, c.id)).heldBase;
  const balance =
    reconciliation?.outcome === 'reconciled' && reconciliation.onChainBalanceBase === held
      ? held
      : null;
  const decision =
    c.state === 'active' && balance !== null
      ? releaseDecision(role, {
          now: deps.now(),
          deadline: c.deadlineUnix,
          positivePayouts: payouts.length,
          balanceBase: balance,
        })
      : null;
  const rows = await deps.db.query<{ id: string }>(
    `select id from transaction_requests where collection_id = $1 and operation = $2 and actor_user_id = $3
      order by created_at desc limit 5`,
    [c.id, RELEASE_OPERATION, accountId],
  );
  const requests = await Promise.all(
    rows.map(async (r) => releaseRequestView(await getChainRequest(deps.db, r.id))),
  );
  const others = await deps.db.query<{ n: string }>(
    `select count(*)::text n from transaction_requests where collection_id = $1 and operation = $2
        and actor_user_id <> $3 and status in ('submitting','submitted','uncertain')`,
    [c.id, RELEASE_OPERATION, accountId],
  );
  return {
    role,
    deadlineUnix: c.deadlineUnix,
    deadlinePassed: deps.now() >= c.deadlineUnix,
    payouts,
    balanceBase: balance?.toString() ?? null,
    decision,
    requests,
    othersInFlight: Number(others[0]?.n ?? 0) > 0,
  };
}
