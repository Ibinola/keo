// Pot verification before live payments (Prompt 16, D22, D51). Every guided payment, and every
// sponsored signature for one, is preceded by a fresh check that the collection's pot is a genuine
// Keo pot on Stellar Testnet, created by the approved factory from the exact accepted offer, with
// the pinned code and the approved settlement asset. Anything missing, different or unreadable
// fails closed. Read-only: nothing here signs or sends.
import { Address, scValToNative, xdr } from '@stellar/stellar-sdk';
import {
  consumedOffer,
  getChainCollection,
  getVerifiedTerms,
  latestPotVerification,
  recordPotVerification,
  type PotVerification,
} from '@keo/db';
import { KeoError } from '@keo/shared';
import { verifyPot } from './activation';
import type { Offer } from './policy';
import type { ChainDeps } from './sponsor';

/** A verification older than this is shown as stale; payments always re-verify anyway. */
export const VERIFICATION_FRESH_SECONDS = 10 * 60;

export interface VerifiedPot {
  pot: string;
  createdLedger: number;
  ledger: number;
  proof: Record<string, unknown>;
}

const hex = (b: unknown) => Buffer.from(b as Uint8Array).toString('hex');
const mismatch = (why: string): never => {
  throw new KeoError('POLICY_REJECTED', why);
};

async function viewNative(deps: ChainDeps, id: string, fn: string, args: xdr.ScVal[] = []) {
  const v = await deps.rpc.view(id, fn, args);
  if (!v.ok) throw new KeoError('CHAIN_UNAVAILABLE', `${fn}: ${v.error}`.slice(0, 120));
  return scValToNative(v.value) as unknown;
}

/** The full check (D22 plus Prompt 16). Throws POLICY_REJECTED/TERMS_MISMATCH or CHAIN_UNAVAILABLE. */
async function check(deps: ChainDeps, collectionId: string): Promise<VerifiedPot> {
  const k = deps.config.constants;
  const c = await getChainCollection(deps.db, collectionId);
  if (c.state !== 'active' || !c.potAddress || !c.createdTxHash)
    throw new KeoError('INVALID_TRANSITION', 'collection is not active');
  // Off-chain facts first: stored terms re-verified against their commitment, and the collection's
  // factory, code and token must be the approved ones.
  const terms = (await getVerifiedTerms(deps.db, c.id)) as unknown as Record<string, string>;
  if (c.factory !== k.factory || c.potWasmHash !== k.potWasmHash || c.token !== k.token)
    mismatch('collection is not bound to the approved factory, code and token');
  if (terms.factory !== k.factory || terms.token !== k.token)
    mismatch('terms name another factory or token');
  if (Number(terms.settlement_decimals) !== k.tokenDecimals) mismatch('terms precision');
  const o = await consumedOffer(deps.db, c.id);
  if (!o) mismatch('no accepted offer created this pot');
  const offer = o!;
  if (offer.termsHash !== c.termsHash || offer.salt !== c.salt || offer.token !== k.token)
    mismatch('offer does not match the verified terms');
  if (offer.deadline !== BigInt(c.deadlineUnix)) mismatch('offer deadline');

  // The network itself.
  const net = await deps.rpc.network();
  if (net.passphrase !== k.network) mismatch('not Stellar Testnet');
  if ((await deps.rpc.wasmHashOf(k.factory)) !== k.factoryWasmHash) mismatch('factory code');
  if (hex(await viewNative(deps, k.factory, 'pot_wasm_hash')) !== k.potWasmHash)
    mismatch('factory pins another pot code');

  // Registry: the pot the factory registered for this organizer and salt, code and record (D22).
  const toOffer: Offer = {
    organizer: offer.organizer,
    recipient: offer.recipient,
    token: offer.token,
    deadline: offer.deadline,
    termsHash: offer.termsHash,
    salt: offer.salt,
    expiresAt: offer.expiresAt,
  };
  const pot = await verifyPot(deps, c, toOffer);
  if (pot !== c.potAddress) mismatch('registered pot differs from the stored pot');
  const rec = (await viewNative(deps, k.factory, 'pot', [new Address(pot).toScVal()])) as Record<
    string,
    unknown
  > | null;
  const createdLedger = Number(rec?.created_ledger ?? 0);
  if (!(createdLedger > 0)) mismatch('registry record without a creation ledger');

  // The pot's own configuration.
  const cfg = (await viewNative(deps, pot, 'config')) as Record<string, unknown> | null;
  if (
    !cfg ||
    cfg.factory !== k.factory ||
    cfg.organizer !== offer.organizer ||
    cfg.recipient !== offer.recipient ||
    cfg.token !== k.token ||
    Number(cfg.decimals) !== k.tokenDecimals ||
    BigInt(cfg.deadline as bigint) !== offer.deadline ||
    hex(cfg.terms_hash) !== offer.termsHash
  )
    mismatch('pot configuration does not match the accepted offer');

  // The settlement asset: Circle test USDC, 7 decimals, confirmed on-chain.
  if (Number(await viewNative(deps, k.token, 'decimals')) !== k.tokenDecimals)
    mismatch('token precision');
  if ((await viewNative(deps, k.token, 'name')) !== k.tokenAsset) mismatch('token asset');

  return {
    pot,
    createdLedger,
    ledger: net.latestLedger,
    proof: {
      network: 'testnet',
      factory: k.factory,
      factoryWasmHash: k.factoryWasmHash,
      potWasmHash: k.potWasmHash,
      pot,
      organizer: offer.organizer,
      recipient: offer.recipient,
      token: k.token,
      asset: k.tokenAsset,
      decimals: k.tokenDecimals,
      deadline: String(offer.deadline),
      termsHash: offer.termsHash,
      createdLedger,
      createdTxHash: c.createdTxHash,
      ledger: net.latestLedger,
    },
  };
}

/**
 * Verifies now and records the outcome (verified, mismatch or unavailable). Returns the verified
 * pot or throws POT_UNVERIFIED; a mismatch is never retried into a pass by this function.
 */
export async function verifyCollectionPot(
  deps: ChainDeps,
  collectionId: string,
): Promise<VerifiedPot> {
  try {
    const v = await check(deps, collectionId);
    await recordPotVerification(deps.db, {
      collectionId,
      status: 'verified',
      ledger: v.ledger,
      reason: null,
      proof: v.proof,
    });
    return v;
  } catch (e) {
    if (e instanceof KeoError && e.code === 'INVALID_TRANSITION') throw e;
    if (e instanceof KeoError && e.code === 'NOT_FOUND') throw e;
    const kind =
      e instanceof KeoError && (e.code === 'POLICY_REJECTED' || e.code === 'TERMS_MISMATCH')
        ? 'mismatch'
        : 'unavailable';
    await recordPotVerification(deps.db, {
      collectionId,
      status: kind,
      ledger: null,
      reason: e instanceof KeoError ? (e.detail ?? e.code) : 'network error',
      proof: {},
    });
    throw new KeoError('POT_UNVERIFIED', `${kind}: ${(e as Error).message}`.slice(0, 160));
  }
}

export interface VerificationView {
  /** verified (and fresh), stale, mismatch, unavailable or never checked. */
  status: 'verified' | 'stale' | 'mismatch' | 'unavailable' | 'unchecked';
  checkedAt: string | null;
  reason: string | null;
  proof: Record<string, unknown> | null;
}

/** Passive read for the status panel (GET): the last recorded check, never a new network call. */
export async function verificationView(
  deps: Pick<ChainDeps, 'db' | 'now'>,
  collectionId: string,
): Promise<VerificationView> {
  const v: PotVerification | null = await latestPotVerification(deps.db, collectionId);
  if (!v) return { status: 'unchecked', checkedAt: null, reason: null, proof: null };
  const age = deps.now() - Math.floor(new Date(v.checkedAt).getTime() / 1000);
  return {
    status: v.status === 'verified' && age > VERIFICATION_FRESH_SECONDS ? 'stale' : v.status,
    checkedAt: v.checkedAt,
    reason: v.status === 'verified' ? null : v.reason,
    proof: v.status === 'verified' ? v.proof : null,
  };
}
