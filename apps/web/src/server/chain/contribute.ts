// Guided contributions (Prompt 16, K08-K13, K15, K17, K18, D15, D16, D18, D35, D51). A member pays
// test USDC from their OWN verified passkey wallet to THEIR member address (the pot's W address
// for their member number), sponsored by Keo. The server builds the exact call; the client only
// approves it with a fresh passkey assertion. Before preparing and again before signing, the pot is
// re-verified on-chain, the balance is reconciled with the index, and the amount is re-checked
// against the collection's rules, the member's indexed total, the wallet balance and the deadline.
// Nothing here accepts a host function, XDR, destination, payer or member number from the client.
import {
  Address,
  BASE_FEE,
  Operation,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  scValToNative,
  xdr,
  type Account,
} from '@stellar/stellar-sdk';
import {
  CONTRIBUTION_OPERATION,
  applyEvent,
  contributionsPaused,
  createAttempt,
  createRequest,
  creditAttempts,
  deployedWalletOf,
  getAccountWallet,
  getAttemptByRequest,
  getChainCollection,
  getChainRequest,
  getStream,
  latestReconciliation,
  listAttempts,
  loadAccountingInput,
  memberOf,
  memberReceipts,
  missingHistory,
  resolveUnmatched,
  setPrepared,
  type ChainRequest,
  type ContributionAttempt,
  type PaymentReceipt,
  type ReconciliationRecord,
} from '@keo/db';
import {
  KeoError,
  TERMINAL,
  computeAccounting,
  guidedContributionBounds,
  outstandingBase,
  validateGuidedContribution,
  type Accounting,
  type AccountingTerms,
  type WebAuthnConfig,
} from '@keo/shared';
import { signWithPasskey } from './approvals';
import { tokenBalance } from './grants';
import { ensurePotStream, potStream, syncPot } from './indexer';
import {
  SIGNATURE_LEDGERS,
  TX_TIMEOUT_SECONDS,
  addressCreds,
  authDigest,
  checkSignedEntry,
  withCreds,
} from './policy';
import { reconcilePot } from './reconcile';
import { refuseCertainOverrun } from './fee-floor';
import { checkSponsorLimits, recover, submit, type ChainDeps } from './sponsor';
import { verificationView, verifyCollectionPot, type VerificationView } from './verify';

export { CONTRIBUTION_OPERATION };
/** Payment fee cap (stroops), D52. D18/E5 set 1,100,000; a second member's wallet simulated at about 1,640,000. */
export const CONTRIBUTION_MAX_FEE = 2_000_000;
/** Upper bound of one guided Testnet payment: 10,000 test USDC (D51). */
export const MAX_GUIDED_BASE = 10_000n * 10n ** 7n;

const final = (s: string) => (TERMINAL as readonly string[]).includes(s);
const no = (detail: string): never => {
  throw new KeoError('POLICY_REJECTED', detail);
};

// ---------------------------------------------------------------- addresses and the exact call

/** The member's personal destination: the pot's muxed contract address (W) for their number. */
export function memberAddress(pot: string, memberNumber: number | bigint): string {
  const n = BigInt(memberNumber);
  if (n < 1n || n >= 1n << 64n) no('member number out of range');
  const id = Buffer.alloc(8);
  id.writeBigUInt64BE(n);
  return StrKey.encodeMuxedContract(Buffer.concat([StrKey.decodeContract(pot), id]));
}

/** Pot and member number of a W address (the inverse of memberAddress). */
export function decodeMemberAddress(w: string): { pot: string; memberNumber: bigint } {
  if (!StrKey.isValidMuxedContract(w)) no('destination is not a member address');
  const raw = Buffer.from(StrKey.decodeMuxedContract(w));
  return {
    pot: StrKey.encodeContract(raw.subarray(0, 32)),
    memberNumber: raw.readBigUInt64BE(32),
  };
}

export interface TransferIntent {
  token: string;
  payer: string;
  pot: string;
  memberNumber: number;
  amount: bigint;
}

/** `token.transfer(payer, W(pot, member), amount)`: the only call this module ever sponsors. */
export function transferCall(i: TransferIntent): xdr.InvokeContractArgs {
  return new xdr.InvokeContractArgs({
    contractAddress: new Address(i.token).toScAddress(),
    functionName: 'transfer',
    args: [
      new Address(i.payer).toScVal(),
      new Address(memberAddress(i.pot, i.memberNumber)).toScVal(),
      nativeToScVal(i.amount, { type: 'i128' }),
    ],
  });
}

/**
 * Policy check of a call against the intent (port of E4/E5 policy.mjs, narrowed to one member
 * address and one amount): settlement token, `transfer`, payer is a smart account, destination is
 * exactly this member's W address on this pot, amount positive and within the guided bound.
 */
export function checkTransferCall(call: xdr.InvokeContractArgs, i: TransferIntent): void {
  if (Address.fromScAddress(call.contractAddress).toString() !== i.token)
    no('only the settlement token can be called');
  if (call.functionName.toString() !== 'transfer') no('only transfer is sponsored');
  const args = call.args;
  if (args.length !== 3) no('transfer takes three arguments');
  const from = Address.fromScVal(args[0]!).toString();
  const to = Address.fromScVal(args[1]!).toString();
  const amount = scValToNative(args[2]!) as unknown;
  if (!StrKey.isValidContract(from) || from !== i.payer) no('payer must be the member wallet');
  const d = decodeMemberAddress(to);
  if (d.pot !== i.pot || d.memberNumber !== BigInt(i.memberNumber))
    no('destination must be this member address on this pot');
  if (typeof amount !== 'bigint' || amount !== i.amount || amount <= 0n || amount > MAX_GUIDED_BASE)
    no('amount outside the approved payment');
}

/**
 * The recording simulation must ask for exactly one address-credential entry, from the payer,
 * whose root invocation is exactly the call, with no sub-invocations (no source credentials).
 */
export function checkTransferAuth(
  call: xdr.InvokeContractArgs,
  payer: string,
  auth: xdr.SorobanAuthorizationEntry[],
  latestLedger: number,
): { entry: xdr.SorobanAuthorizationEntry; expiration: number } {
  if (auth.length !== 1) no(`expected exactly one authorization entry, got ${auth.length}`);
  const recorded = auth[0]!;
  const creds = addressCreds(recorded); // refuses source-account credentials
  if (Address.fromScAddress(creds.address).toString() !== payer)
    no('authorization must come from the payer');
  const root = recorded.rootInvocation;
  if (root.subInvocations.length) no('sub-invocations are refused');
  const fn = root.function;
  if (
    fn.type !== 'sorobanAuthorizedFunctionTypeContractFn' ||
    fn.contractFn.toXDR('base64') !== call.toXDR('base64')
  )
    no('authorization does not match the call');
  const expiration = latestLedger + SIGNATURE_LEDGERS;
  return {
    entry: withCreds(recorded, {
      signatureExpirationLedger: expiration,
      signature: xdr.ScVal.scvVoid(),
    }),
    expiration,
  };
}

export function buildTx(
  deps: ChainDeps,
  src: Account,
  call: xdr.InvokeContractArgs,
  auth: xdr.SorobanAuthorizationEntry[],
) {
  return new TransactionBuilder(src, {
    fee: BASE_FEE,
    networkPassphrase: deps.config.constants.network,
  })
    .addOperation(
      Operation.invokeHostFunction({
        func: xdr.HostFunction.hostFunctionTypeInvokeContract(call),
        auth,
      }),
    )
    .setTimebounds(0, deps.now() + TX_TIMEOUT_SECONDS)
    .build();
}

// ---------------------------------------------------------------- guard (re-run before signing)

interface Guarded {
  collectionId: string;
  title: string;
  pot: string;
  recipient: string;
  payer: string;
  memberId: string;
  memberNumber: number;
  terms: AccountingTerms;
  paidBase: bigint;
}

/**
 * Everything that must hold right now for a guided payment: role, active collection, deadline, no
 * pause by the organizer (both checked again when the signed payment is stored, D72, D76), the
 * account's own deployed wallet, a freshly verified pot (D22) and a reconciled balance.
 */
async function guard(deps: ChainDeps, accountId: string, collectionId: string): Promise<Guarded> {
  const c = await getChainCollection(deps.db, collectionId).catch(() => {
    throw new KeoError('NOT_FOUND');
  });
  const member = await memberOf(deps.db, c.id, accountId);
  if (!member) {
    if (c.organizerId === accountId || c.recipientId === accountId)
      throw new KeoError('FORBIDDEN', 'join the collection first');
    throw new KeoError('NOT_FOUND');
  }
  if (c.state !== 'active') throw new KeoError('INVALID_TRANSITION', c.state);
  if (deps.now() >= c.deadlineUnix) throw new KeoError('COLLECTION_CLOSED');
  if (await contributionsPaused(deps.db, c.id)) throw new KeoError('CONTRIBUTIONS_PAUSED');
  const wallet = await getAccountWallet(deps.db, accountId);
  if (!wallet?.credential || wallet.status !== 'deployed' || !wallet.address)
    throw new KeoError('WALLET_REQUIRED');
  const verified = await verifyCollectionPot(deps, c.id);
  await ensurePotStream(deps, verified.pot, verified.createdLedger);
  const rec = await reconcilePot(deps, c.id, verified.pot);
  if (rec.outcome !== 'reconciled') throw new KeoError('NOT_RECONCILED', rec.outcome);
  const input = await loadAccountingInput(deps.db, c.id);
  const acc = computeAccounting(input);
  const mine = acc.members.find((m) => m.memberNumber === String(member.memberNumber));
  return {
    collectionId: c.id,
    title: '',
    pot: verified.pot,
    recipient: String(verified.proof.recipient),
    payer: wallet.address,
    memberId: member.memberId,
    memberNumber: member.memberNumber,
    terms: input.terms,
    paidBase: mine?.paidBase ?? 0n,
  };
}

function parseAmount(v: unknown): bigint {
  if (typeof v !== 'string' || !/^[1-9][0-9]{0,38}$/.test(v)) throw new KeoError('INVALID_AMOUNT');
  return BigInt(v);
}

function parseKey(v: unknown): string {
  if (typeof v !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(v))
    throw new KeoError('REQUEST_REFUSED', 'idempotency key');
  return `contribute:${v}`;
}

// ---------------------------------------------------------------- prepare

export interface PreparedContribution {
  requestId: string;
  challenge: string;
  credentialId: string;
  rpId: string;
  /** Everything the passkey approves, shown in full before approval. */
  review: {
    amountBase: string;
    token: string;
    asset: string;
    decimals: number;
    pot: string;
    recipient: string;
    destination: string;
    memberNumber: string;
    payer: string;
    network: 'testnet';
    signatureExpirationLedger: number;
  };
}

async function prepared(
  deps: ChainDeps,
  r: ChainRequest,
  a: ContributionAttempt,
  rpId: string,
  recipient: string,
): Promise<PreparedContribution> {
  const wallet = await getAccountWallet(deps.db, a.userId);
  if (!wallet?.credential) throw new KeoError('WALLET_REQUIRED');
  if (wallet.credential.rpId !== rpId)
    throw new KeoError('WALLET_REQUIRED', 'passkey belongs to another site');
  const entry = xdr.SorobanAuthorizationEntry.fromXDR(r.preparedEntry!, 'base64');
  const k = deps.config.constants;
  return {
    requestId: r.id,
    challenge: authDigest(entry, r.signatureExpirationLedger!, k.network).toString('base64url'),
    credentialId: wallet.credential.credentialId,
    rpId,
    review: {
      amountBase: a.amountBase.toString(),
      token: k.token,
      asset: k.tokenAsset,
      decimals: k.tokenDecimals,
      pot: a.potAddress,
      recipient,
      destination: a.destination,
      memberNumber: a.memberNumber,
      payer: a.payer,
      network: 'testnet',
      signatureExpirationLedger: r.signatureExpirationLedger!,
    },
  };
}

/**
 * Prepares one guided payment for the signed-in member: checks everything, records the exact
 * authorization entry the wallet must sign and opens the member's single unresolved attempt.
 * Repeating the same idempotency key returns the same prepared payment (never a second one).
 */
export async function prepareContribution(
  deps: ChainDeps,
  p: {
    accountId: string;
    collectionId: string;
    amountBase: unknown;
    idempotencyKey: unknown;
    rpId: string;
  },
): Promise<PreparedContribution> {
  const key = parseKey(p.idempotencyKey);
  const amount = parseAmount(p.amountBase);
  const g = await guard(deps, p.accountId, p.collectionId);
  if (amount > MAX_GUIDED_BASE) throw new KeoError('AMOUNT_OUT_OF_RANGE');
  await checkSponsorLimits(deps.db, p.accountId); // before a passkey is asked for in vain

  // A key already used by this account resumes its own open payment or is refused; it never
  // touches any other attempt.
  const used = (
    await deps.db.query<{ id: string }>(
      'select id from transaction_requests where actor_user_id = $1 and idempotency_key = $2',
      [p.accountId, key],
    )
  )[0];
  if (used) {
    const r = await getChainRequest(deps.db, used.id);
    const a = await getAttemptByRequest(deps.db, used.id);
    const latest = (await deps.rpc.latestLedger()).sequence;
    if (
      a &&
      !a.resolvedAt &&
      a.amountBase === amount &&
      r.status === 'awaiting_authorization' &&
      (r.signatureExpirationLedger ?? 0) > latest + 5
    )
      return prepared(deps, r, a, p.rpId, g.recipient);
    if (a && a.amountBase !== amount) throw new KeoError('IDEMPOTENCY_CONFLICT');
    throw new KeoError('TRANSACTION_STATE', r.status);
  }

  // The member's single open attempt: an unsigned one is withdrawn (a new payment replaces it);
  // anything that may still reach the network blocks a new payment.
  for (const open of await listAttempts(deps.db, {
    collectionId: g.collectionId,
    userId: p.accountId,
    openOnly: true,
  })) {
    const r = await getChainRequest(deps.db, open.requestId);
    if (r.status === 'prepared' || r.status === 'awaiting_authorization') {
      await applyEvent(deps.db, r.id, { type: 'cancel' });
      await creditAttempts(deps.db); // resolves the withdrawn attempt
    } else throw new KeoError('TRANSACTION_UNCERTAIN', `open attempt ${r.status}`);
  }

  validateGuidedContribution(g.terms, g.paidBase, amount);
  if ((await tokenBalance(deps, g.payer)) < amount) throw new KeoError('INSUFFICIENT_FUNDS');
  const intent: TransferIntent = {
    token: deps.config.constants.token,
    payer: g.payer,
    pot: g.pot,
    memberNumber: g.memberNumber,
    amount,
  };
  const call = transferCall(intent);
  checkTransferCall(call, intent);
  const sponsor = deps.config.sponsor;
  const rec = await deps.rpc.simulate(
    buildTx(deps, await deps.rpc.sourceAccount(sponsor.publicKey()), call, []),
    'record',
  );
  if (!rec.ok) throw new KeoError('POLICY_REJECTED', `simulation: ${rec.error}`);
  const { entry, expiration } = checkTransferAuth(call, g.payer, rec.auth, rec.latestLedger);
  await refuseCertainOverrun(deps, { call, wallet: g.payer, maxFee: CONTRIBUTION_MAX_FEE });

  const destination = memberAddress(g.pot, g.memberNumber);
  const { request, created } = await createRequest(deps.db, {
    actorUserId: p.accountId,
    idempotencyKey: key,
    operation: CONTRIBUTION_OPERATION,
    network: 'testnet',
    collectionId: g.collectionId,
    amountBase: amount,
    intent: JSON.stringify({
      payer: g.payer,
      pot: g.pot,
      destination,
      member: String(g.memberNumber),
      amount: amount.toString(),
    }),
    expiresAtUnix: deps.now() + 15 * 60,
  });
  if (!created) {
    // The same key was used before and that attempt is no longer open: never reused for a new payment.
    throw new KeoError('TRANSACTION_STATE', request.status);
  }
  await setPrepared(deps.db, request.id, {
    entry: entry.toXDR('base64'),
    expirationLedger: expiration,
    signer: g.payer,
  });
  try {
    await createAttempt(deps.db, {
      collectionId: g.collectionId,
      memberId: g.memberId,
      userId: p.accountId,
      requestId: request.id,
      payer: g.payer,
      potAddress: g.pot,
      destination,
      memberNumber: g.memberNumber,
      amountBase: amount,
    });
  } catch (e) {
    await applyEvent(deps.db, request.id, { type: 'cancel' }).catch(() => undefined);
    throw e;
  }
  const a = (await getAttemptByRequest(deps.db, request.id))!;
  return prepared(deps, await getChainRequest(deps.db, request.id), a, p.rpId, g.recipient);
}

// ---------------------------------------------------------------- approve, submit, settle

/**
 * Verifies the passkey approval and submits the sponsored payment. Every guard runs again first
 * (fresh pot verification, reconciliation, deadline, membership, rules and balance); if anything
 * changed the request is withdrawn unsigned and nothing is sent.
 */
export async function approveContribution(
  deps: ChainDeps,
  p: { accountId: string; requestId: string; response: unknown; webauthn: WebAuthnConfig },
): Promise<ContributionState> {
  const r = await getChainRequest(deps.db, p.requestId).catch(() => null);
  const a = r ? await getAttemptByRequest(deps.db, r.id) : null;
  if (!r || !a || r.actor !== p.accountId || a.userId !== p.accountId)
    throw new KeoError('NOT_FOUND');
  if (r.operation !== CONTRIBUTION_OPERATION) throw new KeoError('NOT_FOUND');
  if (r.status !== 'awaiting_authorization' || !r.preparedEntry || !r.signatureExpirationLedger)
    throw new KeoError('TRANSACTION_STATE', r.status);

  const withdraw = async (e: unknown): Promise<never> => {
    await applyEvent(deps.db, r.id, { type: 'cancel' }).catch(() => undefined);
    await creditAttempts(deps.db);
    throw e;
  };
  let g: Guarded;
  try {
    g = await guard(deps, p.accountId, a.collectionId);
    if (g.pot !== a.potAddress || g.payer !== a.payer || String(g.memberNumber) !== a.memberNumber)
      throw new KeoError('TERMS_MISMATCH', 'payment details changed');
    validateGuidedContribution(g.terms, g.paidBase, a.amountBase);
    if ((await tokenBalance(deps, g.payer)) < a.amountBase)
      throw new KeoError('INSUFFICIENT_FUNDS');
  } catch (e) {
    // Unavailable checks leave the approval open for a retry; changed facts withdraw it.
    if (
      e instanceof KeoError &&
      ['POT_UNVERIFIED', 'NOT_RECONCILED', 'CHAIN_UNAVAILABLE'].includes(e.code)
    )
      throw e;
    return withdraw(e);
  }
  const intent: TransferIntent = {
    token: deps.config.constants.token,
    payer: g.payer,
    pot: g.pot,
    memberNumber: g.memberNumber,
    amount: a.amountBase,
  };
  const call = transferCall(intent);
  checkTransferCall(call, intent);
  const prepared = xdr.SorobanAuthorizationEntry.fromXDR(r.preparedEntry, 'base64');
  const preparedFn = prepared.rootInvocation.function;
  if (
    preparedFn.type !== 'sorobanAuthorizedFunctionTypeContractFn' ||
    preparedFn.contractFn.toXDR('base64') !== call.toXDR('base64')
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
    await creditAttempts(deps.db);
    throw e;
  }
  await checkSponsorLimits(deps.db, p.accountId);
  try {
    await submit(deps, {
      requestId: r.id,
      signer: deps.config.sponsor,
      maxFee: CONTRIBUTION_MAX_FEE,
      auth: [signed],
      build: (src) => buildTx(deps, src, call, [signed]),
    });
  } finally {
    await settleContribution(deps, r.id);
  }
  return contributionState(deps, a.id);
}

/**
 * Resolves a payment's outcome by its hash (never by re-signing), indexes the pot, credits the
 * attempt from its own event, and marks a confirmed payment unmatched only once the index has
 * covered its ledger without the exact event.
 */
export async function settleContribution(deps: ChainDeps, requestId: string): Promise<void> {
  let r = await getChainRequest(deps.db, requestId);
  if (!final(r.status) && r.hash) {
    await recover(deps, r.id).catch(() => undefined);
    r = await getChainRequest(deps.db, r.id);
  }
  const a = await getAttemptByRequest(deps.db, r.id);
  if (!a) return;
  if (r.status === 'confirmed') await syncPot(deps, a.potAddress).catch(() => undefined);
  await creditAttempts(deps.db);
  const after = (await getAttemptByRequest(deps.db, r.id))!;
  if (r.status === 'confirmed' && !after.creditedEventId && !after.resolvedAt && r.ledger) {
    const s = await getStream(deps.db, 'testnet', potStream(a.potAddress));
    if (s && s.coveredLedger !== null && s.coveredLedger >= r.ledger && !missingHistory(s))
      await resolveUnmatched(deps.db, a.id);
  }
}

/** Guarded POST: re-reads this account's open payments and the pot index. GET never calls this. */
export async function refreshContributions(
  deps: ChainDeps,
  accountId: string,
  collectionId: string,
): Promise<void> {
  const c = await getChainCollection(deps.db, collectionId).catch(() => {
    throw new KeoError('NOT_FOUND');
  });
  const member = await memberOf(deps.db, c.id, accountId);
  if (!member && c.organizerId !== accountId && c.recipientId !== accountId)
    throw new KeoError('NOT_FOUND');
  if (c.potAddress) {
    const s = await getStream(deps.db, 'testnet', potStream(c.potAddress));
    if (s) await syncPot(deps, c.potAddress).catch(() => undefined);
  }
  for (const a of await listAttempts(deps.db, { collectionId, userId: accountId, openOnly: true }))
    await settleContribution(deps, a.requestId);
}

// ---------------------------------------------------------------- views (passive)

export type PaymentState =
  | 'awaiting_approval'
  | 'submitted'
  | 'uncertain'
  | 'failed'
  | 'not_sent'
  | 'confirmed_awaiting_indexing'
  | 'credited'
  | 'unmatched';

export interface ContributionState {
  id: string;
  requestId: string;
  state: PaymentState;
  amountBase: string;
  memberNumber: string;
  destination: string;
  txHash: string | null;
  ledger: number | null;
  createdAt: string;
  signedAt: number | null;
  creditedAt: string | null;
  /** Seconds from signing to credit (the ≤30 s target), when both are known. */
  secondsToCredit: number | null;
}

export function paymentState(r: ChainRequest, a: ContributionAttempt): PaymentState {
  if (a.creditedEventId) return 'credited';
  switch (r.status) {
    case 'prepared':
    case 'awaiting_authorization':
      return 'awaiting_approval';
    case 'submitting':
    case 'submitted':
      return 'submitted';
    case 'uncertain':
      return 'uncertain';
    case 'failed':
      return 'failed';
    case 'expired':
    case 'cancelled':
      return 'not_sent';
    case 'confirmed':
      return a.resolvedAt ? 'unmatched' : 'confirmed_awaiting_indexing';
  }
  return 'uncertain';
}

export async function contributionState(
  deps: Pick<ChainDeps, 'db'>,
  attemptId: string,
): Promise<ContributionState> {
  const rows = await deps.db.query<{ request_id: string }>(
    'select request_id from contribution_attempts where id = $1',
    [attemptId],
  );
  const a = (await getAttemptByRequest(deps.db, rows[0]!.request_id))!;
  const r = await getChainRequest(deps.db, a.requestId);
  const credited = a.creditedAt ? Math.floor(new Date(a.creditedAt).getTime() / 1000) : null;
  return {
    id: a.id,
    requestId: a.requestId,
    state: paymentState(r, a),
    amountBase: a.amountBase.toString(),
    memberNumber: a.memberNumber,
    destination: a.destination,
    txHash: r.hash,
    ledger: r.ledger,
    createdAt: a.createdAt,
    signedAt: r.signedAt,
    creditedAt: a.creditedAt,
    secondsToCredit: credited !== null && r.signedAt !== null ? credited - r.signedAt : null,
  };
}

export interface ContributionsView {
  configured: true;
  /** This account has a verified wallet, which paying and sending the payout both need. */
  walletReady: boolean;
  verification: VerificationView;
  reconciliation:
    | (Omit<ReconciliationRecord, 'onChainBalanceBase' | 'projectedBase'> & {
        onChainBalanceBase: string | null;
        projectedBase: string | null;
      })
    | null;
  index: { coveredLedger: number | null; historyGap: boolean; startLedger: number | null } | null;
  /** Payments can be prepared right now, as far as stored facts show (the server re-checks). */
  open: boolean;
  /** The organizer paused new payments (D72). False once the closing date passed: closed wins. */
  paused: boolean;
  member: { memberNumber: string; destination: string | null; paidBase: string } | null;
  bounds: {
    minBase: string;
    maxBase: string | null;
    allowed: boolean;
    /** Still missing from the agreed amount or the minimum; 0 once it is met, null for Flexible. */
    outstandingBase: string | null;
  } | null;
  attempts: ContributionState[];
  receipts: (Omit<PaymentReceipt, 'amountBase'> & { amountBase: string })[];
  /** Organizer only: payments that credit nobody, and other assets (D16), never shown to others. */
  exceptions: {
    unknownMembers: { memberNumber: string; payments: number; totalBase: string }[];
    unassigned: { payments: number; totalBase: string };
    foreignAssets: { contractId: string; asset: string; payments: number; rawAmount: string }[];
  } | null;
}

/** Passive projection for one account (GET): stored facts only, no network call. */
export async function contributionsView(
  deps: Pick<ChainDeps, 'db' | 'now'>,
  accountId: string,
  collectionId: string,
): Promise<ContributionsView> {
  const c = await getChainCollection(deps.db, collectionId).catch(() => {
    throw new KeoError('NOT_FOUND');
  });
  const member = await memberOf(deps.db, c.id, accountId);
  const organizer = c.organizerId === accountId;
  if (!member && !organizer && c.recipientId !== accountId) throw new KeoError('NOT_FOUND');
  const verification = await verificationView(deps, c.id);
  const reconciliation = await latestReconciliation(deps.db, c.id);
  const stream = c.potAddress ? await getStream(deps.db, 'testnet', potStream(c.potAddress)) : null;
  const input = await loadAccountingInput(deps.db, c.id);
  const acc: Accounting = computeAccounting(input);
  const mine = member
    ? acc.members.find((m) => m.memberNumber === String(member.memberNumber))
    : undefined;
  const attempts = member
    ? await Promise.all(
        (await listAttempts(deps.db, { collectionId: c.id, userId: accountId })).map((a) =>
          contributionState(deps, a.id),
        ),
      )
    : [];
  const receipts = member ? await memberReceipts(deps.db, c.id, member.memberNumber) : [];
  const b = member ? guidedContributionBounds(input.terms, mine?.paidBase ?? 0n) : null;
  const running = c.state === 'active' && deps.now() < c.deadlineUnix;
  const paused = running && (await contributionsPaused(deps.db, c.id));
  const open =
    running &&
    !paused &&
    verification.status === 'verified' &&
    reconciliation?.outcome === 'reconciled';
  return {
    configured: true,
    walletReady: (await deployedWalletOf(deps.db, accountId)) !== null,
    verification,
    reconciliation: reconciliation && {
      ...reconciliation,
      onChainBalanceBase: reconciliation.onChainBalanceBase?.toString() ?? null,
      projectedBase: reconciliation.projectedBase?.toString() ?? null,
    },
    index: stream
      ? {
          coveredLedger: stream.coveredLedger,
          historyGap: missingHistory(stream),
          startLedger: stream.startLedger,
        }
      : null,
    open,
    paused,
    member: member
      ? {
          memberNumber: String(member.memberNumber),
          destination: c.potAddress ? memberAddress(c.potAddress, member.memberNumber) : null,
          paidBase: (mine?.paidBase ?? 0n).toString(),
        }
      : null,
    bounds: b
      ? {
          minBase: b.minBase.toString(),
          maxBase: b.maxBase?.toString() ?? null,
          allowed: b.allowed,
          outstandingBase: outstandingBase(input.terms, mine?.paidBase ?? 0n)?.toString() ?? null,
        }
      : null,
    attempts,
    receipts: receipts.map((r) => ({ ...r, amountBase: r.amountBase.toString() })),
    exceptions: organizer
      ? {
          unknownMembers: acc.unknownMembers.map((u) => ({
            memberNumber: u.memberNumber,
            payments: u.payments,
            totalBase: u.totalBase.toString(),
          })),
          unassigned: {
            payments: acc.unassigned.payments,
            totalBase: acc.unassigned.totalBase.toString(),
          },
          foreignAssets: acc.foreignAssets.map((f) => ({
            contractId: f.contractId,
            asset: f.asset,
            payments: f.payments,
            rawAmount: f.rawAmount.toString(),
          })),
        }
      : null,
  };
}

/** Explicit check (guarded POST): verify the pot, open its index and reconcile, for any role. */
export async function checkCollection(
  deps: ChainDeps,
  accountId: string,
  collectionId: string,
): Promise<boolean> {
  const c = await getChainCollection(deps.db, collectionId).catch(() => {
    throw new KeoError('NOT_FOUND');
  });
  const member = await memberOf(deps.db, c.id, accountId);
  if (!member && c.organizerId !== accountId && c.recipientId !== accountId)
    throw new KeoError('NOT_FOUND');
  if (c.state !== 'active') throw new KeoError('INVALID_TRANSITION', c.state);
  const v = await verifyCollectionPot(deps, c.id).catch((e) => {
    if (e instanceof KeoError && e.code === 'POT_UNVERIFIED') return null;
    throw e;
  });
  if (!v) return false; // recorded as mismatch or unavailable; views show it
  await ensurePotStream(deps, v.pot, v.createdLedger);
  const result = await reconcilePot(deps, c.id, v.pot);
  return result.outcome === 'reconciled';
}
