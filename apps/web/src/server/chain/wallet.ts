// Smart-wallet deployment (Prompt 15, D18, E5). One OpenZeppelin smart account per Keo account,
// controlled by the account's stored ES256 passkey, deployed through smart-account-kit's shared
// deployer and paid by the sponsor. The wallet is marked deployed only after the network shows the
// approved wasm at the derived address with exactly the expected passkey signer.
import {
  Account,
  Operation,
  TransactionBuilder,
  BASE_FEE,
  authorizeEntry,
  xdr,
} from '@stellar/stellar-sdk';
import {
  createRequest,
  getAccountWallet,
  getChainRequest,
  markWalletDeployed,
  noteWalletProblem,
  setPrepared,
  setWalletDeployRequest,
  type AccountWallet,
} from '@keo/db';
import { KeoError, TERMINAL } from '@keo/shared';
import {
  DEPLOY_MAX_FEE,
  DEPLOYER,
  SIGNATURE_LEDGERS,
  TX_TIMEOUT_SECONDS,
  checkDeployAuth,
  coseToUncompressed,
  deployFunction,
  externalSigner,
  keyData,
  signersOfRule,
  walletAddress,
} from './policy';
import { cancelUnsigned, checkSponsorLimits, recover, submit, type ChainDeps } from './sponsor';

export interface WalletView {
  status: 'pending' | 'deploying' | 'deployed' | 'uncertain' | 'failed' | 'no-passkey';
  address: string | null;
  /** The derived address the deployment will create (not yet a wallet until deployed). */
  plannedAddress: string | null;
  txHash: string | null;
  problem: string | null;
}

export interface Material {
  wallet: AccountWallet;
  credentialId: Buffer;
  publicKey65: Buffer;
  address: string;
}

/** What planning a deployment needs: no sponsor, no treasury and no envelope key. */
export type DeployReader = Pick<ChainDeps, 'rpc' | 'now'> & {
  config: Pick<ChainDeps['config'], 'constants'>;
};

export function material(
  w: AccountWallet | null,
  deps: { config: Pick<ChainDeps['config'], 'constants'> },
): Material {
  if (!w || !w.credential) throw new KeoError('WALLET_REQUIRED', 'no passkey wallet');
  const credentialId = Buffer.from(w.credential.credentialId, 'base64url');
  const publicKey65 = coseToUncompressed(Buffer.from(w.credential.publicKeyHex, 'hex'));
  return {
    wallet: w,
    credentialId,
    publicKey65,
    address: walletAddress(credentialId, deps.config.constants),
  };
}

/**
 * Verifies on-chain that `address` runs the approved account wasm and that its default context
 * rule holds exactly the passkey signer. Returns the wasm hash when it does, null when there is
 * no contract there yet, and throws POLICY_REJECTED when something else is there.
 */
export async function verifyWallet(deps: ChainDeps, m: Material): Promise<string | null> {
  const c = deps.config.constants;
  const wasm = await deps.rpc.wasmHashOf(m.address);
  if (wasm === null) return null;
  if (wasm !== c.accountWasmHash) throw new KeoError('POLICY_REJECTED', 'unexpected wallet code');
  const rule = await deps.rpc.view(m.address, 'get_context_rule', [xdr.ScVal.scvU32(0)]);
  if (!rule.ok) throw new KeoError('CHAIN_UNAVAILABLE', 'wallet rule unreadable');
  const want = externalSigner(c.webauthnVerifier, keyData(m.publicKey65, m.credentialId)).toXDR(
    'hex',
  );
  const got = signersOfRule(rule.value);
  if (got.length !== 1 || got[0] !== want)
    throw new KeoError('POLICY_REJECTED', 'wallet signer does not match the passkey');
  return wasm;
}

async function finishIfLive(deps: ChainDeps, m: Material, requestId: string): Promise<boolean> {
  const wasm = await verifyWallet(deps, m);
  if (!wasm) return false;
  await markWalletDeployed(deps.db, m.wallet.id, { address: m.address, requestId, wasmHash: wasm });
  return true;
}

/** Only the guarded deployment/recovery action may reconcile an unfinished deployment. */
export async function walletStatus(
  deps: ChainDeps,
  accountId: string,
  reconcile = false,
): Promise<WalletView> {
  const w = await getAccountWallet(deps.db, accountId);
  if (!w || !w.credential)
    return {
      status: 'no-passkey',
      address: null,
      plannedAddress: null,
      txHash: null,
      problem: null,
    };
  const m = material(w, deps);
  if (w.status === 'deployed')
    return {
      status: 'deployed',
      address: w.address,
      plannedAddress: m.address,
      txHash: await hashOf(deps, w.deployRequestId),
      problem: null,
    };
  if (!w.deployRequestId)
    return {
      status: 'pending',
      address: null,
      plannedAddress: m.address,
      txHash: null,
      problem: w.failureReason,
    };
  let r = await getChainRequest(deps.db, w.deployRequestId);
  if (reconcile && !(TERMINAL as readonly string[]).includes(r.status) && r.hash) {
    await recover(deps, r.id);
    r = await getChainRequest(deps.db, r.id);
  }
  if (reconcile && r.status === 'confirmed') {
    try {
      if (await finishIfLive(deps, m, r.id))
        return {
          status: 'deployed',
          address: m.address,
          plannedAddress: m.address,
          txHash: r.hash,
          problem: null,
        };
    } catch (e) {
      const problem =
        e instanceof KeoError && e.code === 'POLICY_REJECTED'
          ? 'The wallet on the network does not match this passkey.'
          : 'Keo could not verify this wallet. Check again in a minute.';
      await noteWalletProblem(deps.db, w.id, problem);
      return {
        status: 'failed',
        address: null,
        plannedAddress: m.address,
        txHash: r.hash,
        problem,
      };
    }
  }
  if (r.status === 'confirmed' && w.failureReason)
    return {
      status: 'failed',
      address: null,
      plannedAddress: m.address,
      txHash: r.hash,
      problem: w.failureReason.startsWith('The wallet on the network')
        ? 'The wallet on the network does not match this passkey.'
        : 'Keo could not verify this wallet. Check again in a minute.',
    };
  const status =
    r.status === 'uncertain' || r.status === 'submitted' || r.status === 'submitting'
      ? r.status === 'uncertain'
        ? 'uncertain'
        : 'deploying'
      : r.status === 'confirmed'
        ? 'deploying'
        : 'pending';
  return {
    status,
    address: null,
    plannedAddress: m.address,
    txHash: r.hash,
    problem: r.error ? 'The last attempt did not finish.' : null,
  };
}

async function hashOf(deps: ChainDeps, id: string | null) {
  return id ? (await getChainRequest(deps.db, id)).hash : null;
}

/** The network already has a contract at the wallet's address (an earlier attempt landed). */
export class WalletExistsError extends KeoError {
  constructor() {
    super('CHAIN_UNAVAILABLE', 'wallet deployment simulation failed: already exists');
  }
}

/**
 * Builds and validates the one approved deployment for `source`: record-mode simulation, the E5
 * policy check, then the kit's public, shared deployer key authorizes that exact entry. It never
 * uses a Keo key, stores nothing and sends nothing.
 */
export async function planDeployment(
  deps: DeployReader,
  m: Pick<Material, 'publicKey65' | 'credentialId'>,
  source: Account,
) {
  const c = deps.config.constants;
  const fn = deployFunction(m.publicKey65, m.credentialId, c);
  const build = (src: Account, auth: xdr.SorobanAuthorizationEntry[]) =>
    new TransactionBuilder(src, { fee: BASE_FEE, networkPassphrase: c.network })
      .addOperation(Operation.invokeHostFunction({ func: fn, auth }))
      .setTimebounds(0, deps.now() + TX_TIMEOUT_SECONDS)
      .build();
  const rec = await deps.rpc.simulate(build(source, []), 'record');
  if (!rec.ok) {
    if (/exist/i.test(rec.error)) throw new WalletExistsError();
    throw new KeoError('CHAIN_UNAVAILABLE', 'wallet deployment simulation failed');
  }
  const recorded = checkDeployAuth(fn, rec.auth, c);
  const expiration = rec.latestLedger + SIGNATURE_LEDGERS;
  const signed = await authorizeEntry(recorded, DEPLOYER, expiration, c.network);
  return { build, signed, expiration };
}

/**
 * Deploys the account's wallet. Idempotent per attempt: an unfinished attempt is reconciled, never
 * duplicated; a provably failed or expired one allows the next attempt. If the contract already
 * exists (an earlier attempt landed), it is verified and recorded without a new transaction.
 */
export async function deployWallet(deps: ChainDeps, accountId: string): Promise<WalletView> {
  const w = await getAccountWallet(deps.db, accountId);
  const m = material(w, deps);
  if (m.wallet.status === 'deployed') return walletStatus(deps, accountId, true);
  let attempt = 1;
  if (m.wallet.deployRequestId) {
    // An attempt that stopped before it was signed sent nothing: end it and start the next one.
    await cancelUnsigned(deps.db, m.wallet.deployRequestId);
    const prev = await getChainRequest(deps.db, m.wallet.deployRequestId);
    if (!(TERMINAL as readonly string[]).includes(prev.status) || prev.status === 'confirmed')
      return walletStatus(deps, accountId, true);
    attempt = Number(/:(\d+)$/.exec(prev.idempotencyKey)?.[1] ?? 1) + 1;
  }
  await checkSponsorLimits(deps.db, accountId);
  const sponsor = deps.config.sponsor;
  const { build, signed, expiration } = await planDeployment(
    deps,
    m,
    await deps.rpc.sourceAccount(sponsor.publicKey()),
  ).catch(async (e: unknown) => {
    // A deployment that already happened simulates as "exists": verify it instead of failing.
    if (e instanceof WalletExistsError && m.wallet.deployRequestId)
      await finishIfLive(deps, m, m.wallet.deployRequestId).catch(() => false);
    throw e;
  });
  const { request } = await createRequest(deps.db, {
    actorUserId: accountId,
    idempotencyKey: `wallet.deploy:${m.wallet.id}:${attempt}`,
    operation: 'wallet.deploy',
    network: 'testnet',
    intent: JSON.stringify({ address: m.address, credential: m.wallet.credential!.rowId }),
  });
  // Linked before anything else, so an attempt that stops here is found (and ended) next time.
  await setWalletDeployRequest(deps.db, m.wallet.id, request.id);
  if (request.status === 'prepared') {
    await setPrepared(deps.db, request.id, {
      entry: signed.toXDR('base64'),
      expirationLedger: expiration,
      signer: sponsor.publicKey(),
    });
    await submit(deps, {
      requestId: request.id,
      signer: sponsor,
      maxFee: DEPLOY_MAX_FEE,
      auth: [signed],
      build: (src) => build(src, [signed]),
    });
  }
  return walletStatus(deps, accountId, true);
}
