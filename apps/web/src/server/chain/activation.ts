// Recipient acceptance, revocation and collection activation on the Keo factory (Prompt 15, D23,
// D31-D35). Each step is one factory call, prepared by the server from stored, re-verified terms,
// approved by a fresh passkey assertion over that exact authorization entry, sponsored, and only
// reflected in the collection after the chain result is read back.
import { randomInt } from 'node:crypto';
import type { TermsDoc } from '@keo/shared/server';
import {
  Address,
  Operation,
  TransactionBuilder,
  BASE_FEE,
  scValToNative,
  xdr,
  type Account,
} from '@stellar/stellar-sdk';
import {
  verifyAuthenticationResponse,
  type AuthenticationResponseJSON,
} from '@simplewebauthn/server';
import {
  acceptanceForOffer,
  applyEvent,
  createOffer,
  createRequest,
  deployedWalletOf,
  findCredential,
  findRequests,
  getAccountWallet,
  getChainCollection,
  getChainRequest,
  getOffer,
  getVerifiedTerms,
  issueCheckCode,
  linkRevokeRequest,
  liveOffer,
  recordAcceptanceAttempt,
  recordCredentialUse,
  setAcceptanceStatus,
  setOfferStatus,
  setPrepared,
  transitionCollection,
  verifyCheckCode,
  type ChainCollection,
  type ChainRequest,
  type OfferRow,
} from '@keo/db';
import {
  KeoError,
  TERMINAL,
  decideReceiving,
  type CollectionEvent,
  type WebAuthnConfig,
} from '@keo/shared';
import {
  FACTORY_OPS,
  TX_TIMEOUT_SECONDS,
  authDigest,
  checkOffer,
  checkRecordedAuth,
  checkSignedEntry,
  coseToUncompressed,
  externalSigner,
  factoryCall,
  keyData,
  offerDigest,
  offerScVal,
  signedEntry,
  type FactoryOp,
  type Offer,
} from './policy';
import { checkSponsorLimits, recover, submit, type ChainDeps } from './sponsor';

/** Offers stay acceptable for at most 7 days (and never past the collection deadline). */
export const OFFER_SECONDS = 7 * 86_400;

const final = (s: string) => (TERMINAL as readonly string[]).includes(s);
const toOffer = (o: OfferRow): Offer => ({
  organizer: o.organizer,
  recipient: o.recipient,
  token: o.token,
  deadline: o.deadline,
  termsHash: o.termsHash,
  salt: o.salt,
  expiresAt: o.expiresAt,
});

// ---------------------------------------------------------------- receiving capability (D33)

/** D33 for smart accounts: the wallet runs the approved account code on the network right now. */
export async function receivingCheck(deps: ChainDeps, address: string | null, amountBase: bigint) {
  if (!address)
    return decideReceiving(
      { kind: 'smart-account', deployed: false },
      amountBase,
      'before-acceptance',
    );
  try {
    const wasm = await deps.rpc.wasmHashOf(address);
    return decideReceiving(
      { kind: 'smart-account', deployed: wasm === deps.config.constants.accountWasmHash },
      amountBase,
      'before-acceptance',
    );
  } catch (e) {
    return decideReceiving(
      { kind: 'unavailable', reason: String((e as Error).message).slice(0, 80) },
      amountBase,
      'before-acceptance',
    );
  }
}

async function requireReceiving(deps: ChainDeps, c: ChainCollection, address: string) {
  const d = await receivingCheck(deps, address, c.amountBase ?? 0n);
  if (d.status === 'unknown') throw new KeoError('CHAIN_UNAVAILABLE', 'receiving check');
  if (d.status !== 'eligible') throw new KeoError('RECEIVING_UNAVAILABLE');
}

// ---------------------------------------------------------------- offers

async function currentOffer(deps: ChainDeps, c: ChainCollection): Promise<OfferRow> {
  if (!c.recipientId || !c.termsHash || !c.salt)
    throw new KeoError('INVALID_TRANSITION', 'no recipient');
  // Terms are re-verified against their commitment and the stored collection before any offer.
  await getVerifiedTerms(deps.db, c.id);
  const now = deps.now();
  const existing = await liveOffer(deps.db, c.id);
  if (existing) {
    if (existing.recipientId === c.recipientId && existing.expiresAt > BigInt(now)) return existing;
    if (existing.status === 'open') await setOfferStatus(deps.db, existing.id, 'expired');
    if (existing.status === 'accepted' && existing.expiresAt <= BigInt(now)) {
      await setOfferStatus(deps.db, existing.id, 'expired');
      throw new KeoError('APPROVAL_EXPIRED');
    }
  }
  const organizer = await deployedWalletOf(deps.db, c.organizerId);
  const recipient = await deployedWalletOf(deps.db, c.recipientId);
  if (!organizer || !recipient) throw new KeoError('WALLET_REQUIRED');
  const o: Offer = {
    organizer,
    recipient,
    token: c.token,
    deadline: BigInt(c.deadlineUnix),
    termsHash: c.termsHash,
    salt: c.salt,
    expiresAt: BigInt(Math.min(now + OFFER_SECONDS, c.deadlineUnix)),
  };
  checkOffer(o, now, deps.config.constants);
  return createOffer(deps.db, {
    ...o,
    collectionId: c.id,
    recipientId: c.recipientId,
    digest: offerDigest(o, deps.config.constants),
  });
}

// ---------------------------------------------------------------- prepare

export interface PreparedApproval {
  requestId: string;
  operation: FactoryOp;
  /** WebAuthn challenge (base64url): the smart-account auth digest of the exact entry. */
  challenge: string;
  credentialId: string;
  rpId: string;
  offerDigest: string;
  expiresAtUnix: number;
  /** What the passkey approves, in full. Private terms fields (the blinding value) never leave. */
  terms: ApprovalTerms;
}

export interface ApprovalTerms {
  title: string;
  type: string;
  amountBase: string;
  goalBase: string;
  expectedMembers: string;
  deadlineUnix: number;
  settlementDecimals: number;
  token: string;
  factory: string;
  network: string;
  termsHash: string;
  organizer: string;
  recipient: string;
}

function approvalTerms(doc: TermsDoc, offer: OfferRow): ApprovalTerms {
  const d = doc as unknown as Record<string, string | undefined>;
  return {
    title: d.title ?? '',
    type: d.type ?? '',
    amountBase: d.amount_base ?? '0',
    goalBase: d.goal_base ?? '0',
    expectedMembers: d.expected_members ?? '',
    deadlineUnix: Number(offer.deadline),
    settlementDecimals: Number(d.settlement_decimals ?? 7),
    token: offer.token,
    factory: d.factory ?? '',
    network: d.network ?? 'testnet',
    termsHash: offer.termsHash,
    organizer: offer.organizer,
    recipient: offer.recipient,
  };
}

function roleFor(op: FactoryOp, c: ChainCollection, accountId: string) {
  const ok =
    FACTORY_OPS[op].signer === 'organizer'
      ? c.organizerId === accountId
      : c.recipientId === accountId;
  if (!ok) throw new KeoError('FORBIDDEN', 'wrong role for this approval');
}

function allowedState(op: FactoryOp, c: ChainCollection, codeVerified: boolean) {
  const s = c.state;
  if (op === 'factory.accept') {
    if (!(c.isSelf ? s === 'draft' || s === 'approval_expired' : s === 'invitation_pending'))
      throw new KeoError('INVALID_TRANSITION', `accept from ${s}`);
  } else if (op === 'factory.revoke') {
    if (s !== 'accepted') throw new KeoError('INVALID_TRANSITION', `revoke from ${s}`);
  } else {
    if (s !== 'accepted') throw new KeoError('INVALID_TRANSITION', `create from ${s}`);
    // D31: an independent recipient's account is confirmed out of band before creation.
    if (!c.isSelf && !codeVerified)
      throw new KeoError('CHECK_CODE_INVALID', 'check code not confirmed');
  }
}

/**
 * Prepares one factory approval for the signed-in account. Returns the challenge the passkey must
 * sign. A request still awaiting approval for the same offer is reused (same entry, same digest).
 */
export async function prepareApproval(
  deps: ChainDeps,
  p: { accountId: string; collectionId: string; operation: FactoryOp; rpId: string },
): Promise<PreparedApproval> {
  const op = p.operation;
  if (!(op in FACTORY_OPS)) throw new KeoError('POLICY_REJECTED', 'operation');
  roleFor(op, await getChainCollection(deps.db, p.collectionId), p.accountId);
  await expireIfDue(deps, p.collectionId);
  const c = await getChainCollection(deps.db, p.collectionId);
  roleFor(op, c, p.accountId);
  const offer =
    op === 'factory.accept' ? await currentOffer(deps, c) : await liveOffer(deps.db, c.id);
  if (!offer) throw new KeoError('INVALID_TRANSITION', 'no live offer');
  if (offer.expiresAt <= BigInt(deps.now())) throw new KeoError('APPROVAL_EXPIRED');
  const acc = await acceptanceForOffer(deps.db, offer.digest);
  allowedState(op, c, Boolean(acc?.codeVerified));
  if (op !== 'factory.accept' && acc?.status !== 'confirmed')
    throw new KeoError('INVALID_TRANSITION', 'not accepted on-chain');
  // D33: the recipient must be able to receive, checked live before acceptance and creation.
  if (op !== 'factory.revoke') await requireReceiving(deps, c, offer.recipient);
  const wallet = await getAccountWallet(deps.db, p.accountId);
  if (!wallet?.credential || wallet.status !== 'deployed') throw new KeoError('WALLET_REQUIRED');
  const signerAddress = op === 'factory.create' ? offer.organizer : offer.recipient;
  if (wallet.address !== signerAddress) throw new KeoError('FORBIDDEN', 'wrong wallet');
  const terms = await getVerifiedTerms(deps.db, c.id);

  // Reuse an unexpired request that is still waiting for this approval.
  const open = (
    await findRequests(deps.db, { actorId: p.accountId, operation: op, offerDigest: offer.digest })
  ).filter((r) => !final(r.status));
  for (const r of open) {
    if (r.status !== 'awaiting_authorization') throw new KeoError('TRANSACTION_UNCERTAIN');
    const latest = (await deps.rpc.latestLedger()).sequence;
    if (r.preparedEntry && r.signatureExpirationLedger && r.signatureExpirationLedger > latest + 5)
      return view(deps, r, op, wallet.credential, p.rpId, offer, terms);
    await applyEvent(deps.db, r.id, { type: 'expire' });
  }
  const attempt =
    (
      await findRequests(deps.db, {
        actorId: p.accountId,
        operation: op,
        offerDigest: offer.digest,
      })
    ).length + 1;

  const o = toOffer(offer);
  const call = factoryCall(op, o, deps.config.constants);
  const sponsor = deps.config.sponsor;
  const rec = await deps.rpc.simulate(
    build(deps, await deps.rpc.sourceAccount(sponsor.publicKey()), call, []),
    'record',
  );
  if (!rec.ok) throw new KeoError('POLICY_REJECTED', `simulation: ${rec.error}`);
  const { entry, signer, expiration } = checkRecordedAuth(op, o, call, rec.auth, rec.latestLedger);
  if (signer !== signerAddress) throw new KeoError('POLICY_REJECTED', 'signer');
  const { request } = await createRequest(deps.db, {
    actorUserId: p.accountId,
    idempotencyKey: `${op}:${offer.digest}:${attempt}`,
    operation: op,
    network: 'testnet',
    collectionId: c.id,
    offerDigest: offer.digest,
    intent: JSON.stringify({ offer: offer.digest, signer }),
    expiresAtUnix: Number(offer.expiresAt),
  });
  await setPrepared(deps.db, request.id, {
    entry: entry.toXDR('base64'),
    expirationLedger: expiration,
    signer,
  });
  return view(
    deps,
    await getChainRequest(deps.db, request.id),
    op,
    wallet.credential,
    p.rpId,
    offer,
    terms,
  );
}

function build(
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

function view(
  deps: ChainDeps,
  r: ChainRequest,
  op: FactoryOp,
  cred: { credentialId: string; rpId: string },
  rpId: string,
  offer: OfferRow,
  terms: TermsDoc,
): PreparedApproval {
  if (cred.rpId !== rpId) throw new KeoError('WALLET_REQUIRED', 'passkey belongs to another site');
  const entry = xdr.SorobanAuthorizationEntry.fromXDR(r.preparedEntry!, 'base64');
  return {
    requestId: r.id,
    operation: op,
    challenge: authDigest(
      entry,
      r.signatureExpirationLedger!,
      deps.config.constants.network,
    ).toString('base64url'),
    credentialId: cred.credentialId,
    rpId,
    offerDigest: offer.digest,
    expiresAtUnix: Number(offer.expiresAt),
    terms: approvalTerms(terms, offer),
  };
}

// ---------------------------------------------------------------- approve and submit

const before: Record<FactoryOp, CollectionEvent['type']> = {
  'factory.accept': 'submit_acceptance',
  'factory.revoke': 'submit_revocation',
  'factory.create': 'submit_activation',
};
const undo: Record<FactoryOp, CollectionEvent['type']> = {
  'factory.accept': 'acceptance_failed',
  'factory.revoke': 'revocation_failed',
  'factory.create': 'activation_failed',
};

/**
 * Verifies the passkey assertion over the prepared entry (origin, RP ID, user verification,
 * counter, and the challenge = auth digest), builds the signed entry, and submits it sponsored.
 */
export async function approve(
  deps: ChainDeps,
  p: { accountId: string; requestId: string; response: unknown; webauthn: WebAuthnConfig },
): Promise<ChainRequest> {
  const r = await getChainRequest(deps.db, p.requestId).catch(() => null);
  if (!r || r.actor !== p.accountId || !(r.operation in FACTORY_OPS))
    throw new KeoError('NOT_FOUND');
  const op = r.operation as FactoryOp;
  if (r.status !== 'awaiting_authorization' || !r.preparedEntry || !r.signatureExpirationLedger)
    throw new KeoError('TRANSACTION_STATE', r.status);
  const c = await getChainCollection(deps.db, r.collectionId!);
  roleFor(op, c, p.accountId);
  const offer = await liveOffer(deps.db, c.id);
  if (!offer || offer.digest !== r.offerDigest) {
    await applyEvent(deps.db, r.id, { type: 'cancel' });
    throw new KeoError('TERMS_MISMATCH', 'the offer changed');
  }
  if (offer.expiresAt <= BigInt(deps.now())) throw new KeoError('APPROVAL_EXPIRED');
  const acc = await acceptanceForOffer(deps.db, offer.digest);
  allowedState(op, c, Boolean(acc?.codeVerified));

  // Passkey: the wallet's own credential, a fresh user-verified assertion over this entry.
  const wallet = await getAccountWallet(deps.db, p.accountId);
  if (!wallet?.credential || wallet.status !== 'deployed') throw new KeoError('WALLET_REQUIRED');
  const res = p.response as AuthenticationResponseJSON;
  if (!res || typeof res !== 'object' || res.id !== wallet.credential.credentialId)
    throw new KeoError('AUTH_FAILED', 'wrong passkey');
  const cred = await findCredential(deps.db, p.webauthn.rpId, res.id);
  if (!cred || cred.userId !== p.accountId || cred.rowId !== wallet.credential.rowId)
    throw new KeoError('AUTH_FAILED', 'wrong passkey');
  const entry = xdr.SorobanAuthorizationEntry.fromXDR(r.preparedEntry, 'base64');
  const challenge = authDigest(
    entry,
    r.signatureExpirationLedger,
    deps.config.constants.network,
  ).toString('base64url');
  let info;
  try {
    const v = await verifyAuthenticationResponse({
      response: res,
      expectedChallenge: challenge,
      expectedOrigin: [...p.webauthn.origins],
      expectedRPID: p.webauthn.rpId,
      expectedType: 'webauthn.get',
      requireUserVerification: true,
      credential: {
        id: cred.credentialId,
        publicKey: new Uint8Array(Buffer.from(cred.publicKeyHex, 'hex')),
        counter: cred.signCount,
        transports: cred.transports as never,
      },
    });
    if (!v.verified || !v.authenticationInfo.userVerified) throw new Error('not verified');
    info = v.authenticationInfo;
  } catch {
    throw new KeoError('AUTH_FAILED', 'approval not verified');
  }
  await recordCredentialUse(deps.db, cred.rowId, info.newCounter, info.credentialBackedUp);

  const signer = externalSigner(
    deps.config.constants.webauthnVerifier,
    keyData(
      coseToUncompressed(Buffer.from(cred.publicKeyHex, 'hex')),
      Buffer.from(cred.credentialId, 'base64url'),
    ),
  );
  const signed = signedEntry(r.preparedEntry, signer, {
    authenticatorData: Buffer.from(res.response.authenticatorData, 'base64url'),
    clientDataJSON: Buffer.from(res.response.clientDataJSON, 'base64url'),
    signatureDer: Buffer.from(res.response.signature, 'base64url'),
  });
  const latest = (await deps.rpc.latestLedger()).sequence;
  try {
    checkSignedEntry(r.preparedEntry, signed, latest);
  } catch (e) {
    await applyEvent(deps.db, r.id, { type: 'expire' }).catch(() => undefined);
    throw e;
  }
  await checkSponsorLimits(deps.db, p.accountId);
  if (op === 'factory.create') await requireReceiving(deps, c, offer.recipient);

  // The collection records the submission before anything is sent.
  if (op === 'factory.accept') await recordAcceptanceAttempt(deps.db, { offer, requestId: r.id });
  if (op === 'factory.revoke' && acc) await linkRevokeRequest(deps.db, acc.id, r.id);
  await transitionCollection(deps.db, c.id, { type: before[op] } as CollectionEvent, {
    actorUserId: p.accountId,
  });
  try {
    await submit(deps, {
      requestId: r.id,
      signer: deps.config.sponsor,
      maxFee: FACTORY_OPS[op].maxFee,
      auth: [signed],
      build: (src) =>
        build(deps, src, factoryCall(op, toOffer(offer), deps.config.constants), [signed]),
    });
  } finally {
    await settle(deps, r.id);
  }
  return getChainRequest(deps.db, r.id);
}

// ---------------------------------------------------------------- results

/**
 * Applies a request's outcome to the collection, once. Confirmed results are checked against the
 * factory's own state first: nothing is shown as accepted, revoked or active on a hash alone.
 */
export async function settle(deps: ChainDeps, requestId: string): Promise<void> {
  let r = await getChainRequest(deps.db, requestId);
  if (!(r.operation in FACTORY_OPS) || !r.collectionId || !r.offerDigest) return;
  if (!final(r.status) && r.hash) {
    await recover(deps, r.id);
    r = await getChainRequest(deps.db, r.id);
  }
  if (!final(r.status)) return; // pending or uncertain: the collection stays pending
  const op = r.operation as FactoryOp;
  const c = await getChainCollection(deps.db, r.collectionId!);
  const offer = (
    await deps.db.query<{ id: string }>('select id from collection_offers where digest = $1', [
      r.offerDigest,
    ])
  )[0];
  if (!offer) return;
  const o = await getOffer(deps.db, offer.id);
  const acc = await acceptanceForOffer(deps.db, o.digest);
  const pendingState = {
    'factory.accept': 'acceptance_pending',
    'factory.revoke': 'revocation_pending',
    'factory.create': 'activation_pending',
  }[op];

  if (r.status !== 'confirmed') {
    if (op === 'factory.accept' && acc && acc.acceptRequestId === r.id && acc.status === 'pending')
      await setAcceptanceStatus(deps.db, acc.id, 'failed');
    if (c.state === pendingState)
      await transitionCollection(deps.db, c.id, { type: undo[op] } as CollectionEvent, {
        actorUserId: r.actor,
      });
    return;
  }
  const accepted = await isAccepted(deps, toOffer(o));
  if (op === 'factory.accept') {
    if (accepted !== true) return; // wait for the factory to show it
    if (acc && acc.status === 'pending') await setAcceptanceStatus(deps.db, acc.id, 'confirmed');
    await setOfferStatus(deps.db, o.id, 'accepted');
    if (c.state === 'acceptance_pending')
      await transitionCollection(
        deps.db,
        c.id,
        { type: 'acceptance_confirmed' },
        { actorUserId: r.actor },
      );
  } else if (op === 'factory.revoke') {
    if (accepted !== false) return; // D34: live until the factory says otherwise
    if (acc && acc.status === 'confirmed')
      await setAcceptanceStatus(deps.db, acc.id, 'revoked', { revokeRequestId: r.id });
    await setOfferStatus(deps.db, o.id, 'revoked');
    if (c.state === 'revocation_pending')
      await transitionCollection(
        deps.db,
        c.id,
        { type: 'revocation_confirmed' },
        { actorUserId: r.actor },
      );
  } else {
    if (c.state !== 'activation_pending') return;
    const pot = await verifyPot(deps, c, toOffer(o));
    await setOfferStatus(deps.db, o.id, 'consumed');
    await transitionCollection(
      deps.db,
      c.id,
      { type: 'activation_confirmed' },
      {
        actorUserId: r.actor,
        potAddress: pot,
        createdTxHash: r.hash!,
      },
    );
  }
}

async function isAccepted(deps: ChainDeps, o: Offer): Promise<boolean | null> {
  const v = await deps.rpc.view(deps.config.constants.factory, 'is_accepted', [offerScVal(o)]);
  return v.ok && v.value.type === 'scvBool' ? v.value.b : null;
}

/** The pot the factory registered: address, executable, and every stored term must match. */
export async function verifyPot(deps: ChainDeps, c: ChainCollection, o: Offer): Promise<string> {
  const k = deps.config.constants;
  const addr = await deps.rpc.view(k.factory, 'pot_address', [
    new Address(o.organizer).toScVal(),
    xdr.ScVal.scvBytes(Buffer.from(o.salt, 'hex')),
  ]);
  if (!addr.ok) throw new KeoError('CHAIN_UNAVAILABLE', 'pot address');
  const pot = Address.fromScVal(addr.value).toString();
  const is = await deps.rpc.view(k.factory, 'is_pot', [new Address(pot).toScVal()]);
  if (!is.ok || is.value.type !== 'scvBool' || !is.value.b)
    throw new KeoError('POLICY_REJECTED', 'pot not registered');
  if ((await deps.rpc.wasmHashOf(pot)) !== c.potWasmHash)
    throw new KeoError('POLICY_REJECTED', 'pot code');
  const rec = await deps.rpc.view(k.factory, 'pot', [new Address(pot).toScVal()]);
  if (!rec.ok) throw new KeoError('CHAIN_UNAVAILABLE', 'pot record');
  const n = scValToNative(rec.value) as Record<string, unknown> | null;
  const hex = (b: unknown) => Buffer.from(b as Uint8Array).toString('hex');
  if (
    !n ||
    n.organizer !== o.organizer ||
    n.recipient !== o.recipient ||
    n.token !== o.token ||
    BigInt(n.deadline as bigint) !== o.deadline ||
    hex(n.terms_hash) !== o.termsHash ||
    hex(n.salt) !== o.salt
  )
    throw new KeoError('POLICY_REJECTED', 'pot record does not match the terms');
  return pot;
}

/** Cancels an approval nobody signed yet; the collection does not move. */
export async function cancelApproval(deps: ChainDeps, accountId: string, requestId: string) {
  const r = await getChainRequest(deps.db, requestId).catch(() => null);
  if (!r || r.actor !== accountId) throw new KeoError('NOT_FOUND');
  if (r.status === 'prepared' || r.status === 'awaiting_authorization')
    await applyEvent(deps.db, r.id, { type: 'cancel' });
}

/** An offer whose acceptance window passed unused moves the collection to approval_expired. */
export async function expireIfDue(deps: ChainDeps, collectionId: string): Promise<void> {
  const o = await liveOffer(deps.db, collectionId);
  if (!o || o.expiresAt > BigInt(deps.now())) return;
  const c = await getChainCollection(deps.db, collectionId);
  if (['acceptance_pending', 'activation_pending', 'revocation_pending'].includes(c.state)) return; // settle first
  await setOfferStatus(deps.db, o.id, 'expired');
  const acc = await acceptanceForOffer(deps.db, o.digest);
  if (acc?.status === 'confirmed') await setAcceptanceStatus(deps.db, acc.id, 'expired');
  if (c.state === 'accepted' || (c.state === 'invitation_pending' && acc))
    await transitionCollection(deps.db, collectionId, { type: 'approval_expired' });
}

// ---------------------------------------------------------------- check code (D31)

/** The recipient's six-digit code, shown once to read out to the organizer. */
export async function newCheckCode(deps: ChainDeps, accountId: string, collectionId: string) {
  const c = await getChainCollection(deps.db, collectionId);
  if (c.recipientId !== accountId || c.isSelf) throw new KeoError('NOT_FOUND');
  // Only while the acceptance is settled and creation has not started (not while revoking).
  if (c.state !== 'accepted') throw new KeoError('INVALID_TRANSITION', c.state);
  const o = await liveOffer(deps.db, collectionId);
  if (o && o.expiresAt <= BigInt(deps.now())) throw new KeoError('APPROVAL_EXPIRED');
  const acc = o ? await acceptanceForOffer(deps.db, o.digest) : null;
  if (!acc || acc.recipientId !== accountId) throw new KeoError('NOT_FOUND');
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  await issueCheckCode(deps.db, { acceptanceId: acc.id, recipientId: accountId, code });
  return code;
}

export async function confirmCheckCode(
  deps: ChainDeps,
  accountId: string,
  collectionId: string,
  code: unknown,
) {
  const c = await getChainCollection(deps.db, collectionId);
  if (c.organizerId !== accountId || c.isSelf) throw new KeoError('NOT_FOUND');
  if (c.state !== 'accepted') throw new KeoError('INVALID_TRANSITION', c.state);
  const o = await liveOffer(deps.db, collectionId);
  if (o && o.expiresAt <= BigInt(deps.now())) throw new KeoError('APPROVAL_EXPIRED');
  const acc = o ? await acceptanceForOffer(deps.db, o.digest) : null;
  if (!acc) throw new KeoError('INVALID_TRANSITION', 'not accepted');
  await verifyCheckCode(deps.db, {
    acceptanceId: acc.id,
    code: typeof code === 'string' ? code : '',
  });
}

// ---------------------------------------------------------------- status

export interface ChainProgress {
  deadlinePassed: boolean;
  state: string;
  isSelf: boolean;
  offer: { digest: string; expiresAtUnix: number; status: string } | null;
  acceptance: {
    status: string;
    codeIssued: boolean;
    codeVerified: boolean;
    codeLocked: boolean;
    attemptsLeft: number;
  } | null;
  requests: { id: string; operation: string; status: string; hash: string | null }[];
  potAddress: string | null;
  createdTxHash: string | null;
}

/** Guarded POST only. A historical failure must never roll back a newer attempt. */
export async function reconcileCollection(
  deps: ChainDeps,
  accountId: string,
  collectionId: string,
) {
  const c = await getChainCollection(deps.db, collectionId);
  if (c.organizerId !== accountId && c.recipientId !== accountId) throw new KeoError('NOT_FOUND');
  const op =
    c.state === 'acceptance_pending'
      ? 'factory.accept'
      : c.state === 'revocation_pending'
        ? 'factory.revoke'
        : c.state === 'activation_pending'
          ? 'factory.create'
          : null;
  if (op) {
    const last = (
      await deps.db.query<{ id: string; tx_hash: string | null }>(
        `select id, tx_hash from transaction_requests
          where collection_id=$1 and operation=$2 order by created_at desc limit 1`,
        [collectionId, op],
      )
    )[0];
    if (last?.tx_hash) await settle(deps, last.id);
  }
  await expireIfDue(deps, collectionId);
}

/** Read-only projection for either participant. */
export async function chainProgress(
  deps: ChainDeps,
  accountId: string,
  collectionId: string,
): Promise<ChainProgress> {
  const c = await getChainCollection(deps.db, collectionId);
  if (c.organizerId !== accountId && c.recipientId !== accountId) throw new KeoError('NOT_FOUND');
  const reqs = (
    await deps.db.query<{ id: string }>(
      `select id from transaction_requests where collection_id = $1 and operation like 'factory.%' order by created_at`,
      [collectionId],
    )
  ).map((x) => x.id);
  const o = await liveOffer(deps.db, collectionId);
  const acc = o ? await acceptanceForOffer(deps.db, o.digest) : null;
  const all = await Promise.all(reqs.map((id) => getChainRequest(deps.db, id)));
  return {
    state:
      c.state === 'accepted' && o && o.expiresAt <= BigInt(deps.now())
        ? 'approval_expired'
        : c.state,
    deadlinePassed: c.deadlineUnix <= deps.now(),
    isSelf: c.isSelf,
    offer: o ? { digest: o.digest, expiresAtUnix: Number(o.expiresAt), status: o.status } : null,
    acceptance: acc
      ? {
          status: acc.status,
          codeIssued: acc.hasCode,
          codeVerified: acc.codeVerified,
          codeLocked: acc.codeLocked,
          attemptsLeft: Math.max(0, 5 - acc.codeAttempts),
        }
      : null,
    requests: all
      .filter((r) => r.actor === accountId || r.status === 'confirmed')
      .map((r) => ({ id: r.id, operation: r.operation, status: r.status, hash: r.hash })),
    potAddress: c.potAddress,
    createdTxHash: c.createdTxHash,
  };
}
