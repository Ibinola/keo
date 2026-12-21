// Test-USDC grants (Prompt 15, D19, D25). A grant goes only to the caller's own verified wallet,
// once per account and wallet for life, within the daily limits, and never below the treasury
// floor counted with pending reservations against a fresh chain balance. The treasury signs and
// pays its own fee; the sponsor never moves funds. No faucet, no substitute asset. A grant is
// never required for acceptance or activation.
import {
  Address,
  Operation,
  TransactionBuilder,
  BASE_FEE,
  nativeToScVal,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk';
import {
  applyEvent,
  attachRequest,
  createRequest,
  createTreasury,
  deployedWalletOf,
  ensureAsset,
  findTreasury,
  getChainRequest,
  latestGrantOf,
  recordObservation,
  reserveGrant,
  settleGrant,
  type GrantSummary,
} from '@keo/db';
import {
  CIRCLE_TESTNET_USDC,
  KeoError,
  TERMINAL,
  releasesReservation,
  type TxStatus,
} from '@keo/shared';
import { clientKeyHash } from './config';
import { GRANT_MAX_FEE, TX_TIMEOUT_SECONDS, addressCreds } from './policy';
import { assertActive, recover, serialised, submit, type ChainDeps } from './sponsor';

/** D19, unchanged: 5 USDC each, 20 USDC floor, 3 per connection and 40 overall per day. */
export const GRANT_RULES = {
  amountBase: 50_000_000n,
  floorBase: 200_000_000n,
  perClientPerDay: 3,
  perDay: 40,
} as const;

export interface GrantView {
  status: 'none' | GrantSummary['status'];
  amountBase: string;
  txHash: string | null;
  /** Why a new grant cannot be made right now (shown as-is). */
  unavailable: string | null;
}

function treasuryOf(deps: ChainDeps) {
  const t = deps.config.treasury;
  if (!t) throw new KeoError('CHAIN_NOT_CONFIGURED', 'TEST_FUNDS_TREASURY_SECRET missing');
  return t;
}

async function assetId(deps: ChainDeps): Promise<string> {
  // Only the approved settlement asset (Circle Testnet USDC); never a substitute.
  if (CIRCLE_TESTNET_USDC.contractId !== deps.config.constants.token)
    throw new KeoError('CHAIN_NOT_CONFIGURED', 'settlement asset');
  return ensureAsset(deps.db, CIRCLE_TESTNET_USDC, 'circle-usdc');
}

/** Fresh USDC balance of an address, in base units (7 decimals on Testnet USDC). */
export async function tokenBalance(deps: ChainDeps, address: string): Promise<bigint> {
  const v = await deps.rpc.view(deps.config.constants.token, 'balance', [
    new Address(address).toScVal(),
  ]);
  if (!v.ok) throw new KeoError('CHAIN_UNAVAILABLE', 'balance');
  const n = scValToNative(v.value) as unknown;
  if (typeof n !== 'bigint') throw new KeoError('CHAIN_UNAVAILABLE', 'balance type');
  return n;
}

async function treasuryRow(deps: ChainDeps, balance: bigint): Promise<string> {
  const address = treasuryOf(deps).publicKey();
  const asset = await assetId(deps);
  const id =
    (await findTreasury(deps.db, { assetId: asset, address })) ??
    (await createTreasury(deps.db, {
      assetId: asset,
      address,
      observedBase: balance,
      floorBase: GRANT_RULES.floorBase,
      perWalletBase: GRANT_RULES.amountBase,
    }));
  await recordObservation(deps.db, id, balance, new Date(deps.now() * 1000));
  return id;
}

/** Brings an unfinished grant forward and settles it exactly once. */
async function settleLatest(deps: ChainDeps, g: GrantSummary): Promise<GrantSummary['status']> {
  if (g.status === 'confirmed' || g.status === 'failed') return g.status;
  if (!g.requestId) {
    await settleGrant(deps.db, g.id, 'failed'); // reserved, nothing signed: release
    return 'failed';
  }
  let r = await getChainRequest(deps.db, g.requestId);
  if (!(TERMINAL as readonly string[]).includes(r.status) && r.hash) {
    await recover(deps, r.id);
    r = await getChainRequest(deps.db, r.id);
  }
  if (r.status === 'prepared' || r.status === 'awaiting_authorization') {
    await applyEvent(deps.db, r.id, { type: 'cancel' });
    r = await getChainRequest(deps.db, r.id);
  }
  if (r.status === 'confirmed') {
    await settleGrant(deps.db, g.id, 'confirmed');
    return 'confirmed';
  }
  if (releasesReservation(r.status as TxStatus)) {
    await settleGrant(deps.db, g.id, 'failed');
    return 'failed';
  }
  if (g.status !== 'uncertain') await settleGrant(deps.db, g.id, 'uncertain');
  return 'uncertain';
}

export async function grantStatus(deps: ChainDeps, accountId: string): Promise<GrantView> {
  const g = await latestGrantOf(deps.db, accountId);
  if (!g)
    return {
      status: 'none',
      amountBase: GRANT_RULES.amountBase.toString(),
      txHash: null,
      unavailable: null,
    };
  const status = g.status;
  const hash = g.requestId ? (await getChainRequest(deps.db, g.requestId)).hash : null;
  return {
    status,
    amountBase: g.amountBase.toString(),
    txHash: status === 'confirmed' ? hash : null,
    unavailable: null,
  };
}

/** Explicit recovery for this account only. Never starts a new grant. */
export function reconcileGrant(deps: ChainDeps, accountId: string) {
  return serialised(deps.db, 'grant:' + accountId, async () => {
    const g = await latestGrantOf(deps.db, accountId);
    if (g) await settleLatest(deps, g);
  });
}

// An unfinished unsigned reservation can only be recovered after its writer exits.
// All grant actions for this account share one durable lease across processes (D56).
export function requestGrant(deps: ChainDeps, p: { accountId: string; clientKey: string }) {
  assertActive(deps, 'grants');
  return serialised(deps.db, 'grant:' + p.accountId, () => sendGrant(deps, p));
}

async function sendGrant(
  deps: ChainDeps,
  p: { accountId: string; clientKey: string },
): Promise<GrantView> {
  const treasury = treasuryOf(deps);
  const wallet = await deployedWalletOf(deps.db, p.accountId);
  if (!wallet) throw new KeoError('WALLET_REQUIRED');
  const prev = await latestGrantOf(deps.db, p.accountId);
  if (prev && prev.status !== 'failed') {
    const s = await settleLatest(deps, prev);
    if (s !== 'failed') return grantStatus(deps, p.accountId);
  }
  const balance = await tokenBalance(deps, treasury.publicKey());
  const treasuryId = await treasuryRow(deps, balance);
  const amount = GRANT_RULES.amountBase;
  const grantId = await reserveGrant(deps.db, treasuryId, wallet, amount, {
    userId: p.accountId,
    clientKeyHash: clientKeyHash(p.clientKey),
    perClientPerDay: GRANT_RULES.perClientPerDay,
    perDay: GRANT_RULES.perDay,
  });
  try {
    const { request } = await createRequest(deps.db, {
      actorUserId: p.accountId,
      idempotencyKey: `grant.send:${grantId}`,
      operation: 'grant.send',
      network: 'testnet',
      intent: JSON.stringify({ amount: amount.toString(), wallet }),
      assetId: await assetId(deps),
      amountBase: amount,
    });
    await attachRequest(deps.db, grantId, request.id);
    const call = new xdr.InvokeContractArgs({
      contractAddress: new Address(deps.config.constants.token).toScAddress(),
      functionName: 'transfer',
      args: [
        new Address(treasury.publicKey()).toScVal(),
        new Address(wallet).toScVal(),
        nativeToScVal(amount, { type: 'i128' }),
      ],
    });
    const build = (
      src: import('@stellar/stellar-sdk').Account,
      auth: xdr.SorobanAuthorizationEntry[],
    ) =>
      new TransactionBuilder(src, {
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
    const rec = await deps.rpc.simulate(
      build(await deps.rpc.sourceAccount(treasury.publicKey()), []),
      'record',
    );
    if (!rec.ok) throw new KeoError('CHAIN_UNAVAILABLE', 'grant simulation');
    // Exactly the treasury's own transfer, authorized as the transaction source, nothing nested.
    if (rec.auth.length !== 1) throw new KeoError('POLICY_REJECTED', 'grant authorization');
    const a = rec.auth[0]!;
    if (a.credentials.type !== 'sorobanCredentialsSourceAccount') {
      addressCreds(a); // throws for anything but the source account
      throw new KeoError('POLICY_REJECTED', 'grant authorization');
    }
    const fn = a.rootInvocation.function;
    if (
      a.rootInvocation.subInvocations.length ||
      fn.type !== 'sorobanAuthorizedFunctionTypeContractFn' ||
      fn.contractFn.toXDR('base64') !== call.toXDR('base64')
    )
      throw new KeoError('POLICY_REJECTED', 'grant call');
    await applyEvent(deps.db, request.id, { type: 'request_authorization' });
    await submit(deps, {
      requestId: request.id,
      signer: treasury,
      maxFee: GRANT_MAX_FEE,
      auth: rec.auth,
      build: (src) => build(src, rec.auth),
    });
  } finally {
    const g = await latestGrantOf(deps.db, p.accountId);
    if (g) await settleLatest(deps, g).catch(() => undefined);
  }
  return grantStatus(deps, p.accountId);
}
