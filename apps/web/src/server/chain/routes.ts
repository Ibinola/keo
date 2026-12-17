// Route-level wrappers for the chain services (Prompt 15): explicit actions only, each behind the
// session and the mutation guard. Responses carry no secrets, envelopes, tokens or check codes
// (except the recipient's own fresh code, shown once to that recipient).
import 'server-only';
import type { NextRequest } from 'next/server';
import {
  cancelRecipientInvitation,
  inviteRecipient,
  latestRecipientInvitation,
  respondToRecipientInvitation,
} from '@keo/db';
import { KeoError } from '@keo/shared';
import { getDb } from '../db';
import { clientKey, getAuthConfig } from '../auth/http';
import { getChainDeps } from './deps';
import { deployWallet, walletStatus, type WalletView } from './wallet';
import { grantStatus, requestGrant, type GrantView } from './grants';
import {
  approve,
  cancelApproval,
  chainProgress,
  confirmCheckCode,
  newCheckCode,
  prepareApproval,
} from './activation';
import type { FactoryOp } from './policy';

export const INVITE_TTL_SECONDS = 7 * 86_400;

export interface WalletPayload {
  configured: boolean;
  wallet: WalletView | null;
  grant: GrantView | null;
}

export async function walletPayload(accountId: string): Promise<WalletPayload> {
  let deps;
  try {
    deps = await getChainDeps();
  } catch (e) {
    if (e instanceof KeoError && e.code === 'CHAIN_NOT_CONFIGURED')
      return { configured: false, wallet: null, grant: null };
    throw e;
  }
  const wallet = await walletStatus(deps, accountId);
  const grant = deps.config.treasury ? await grantStatus(deps, accountId) : null;
  return { configured: true, wallet, grant };
}

export async function walletAction(req: NextRequest, accountId: string, action: unknown) {
  const deps = await getChainDeps();
  if (action === 'deploy') await deployWallet(deps, accountId);
  else if (action === 'grant') await requestGrant(deps, { accountId, clientKey: clientKey(req) });
  else throw new KeoError('REQUEST_REFUSED', 'action');
  return walletPayload(accountId);
}

const OPS: Record<string, FactoryOp> = {
  accept: 'factory.accept',
  revoke: 'factory.revoke',
  create: 'factory.create',
};

export async function collectionAction(
  accountId: string,
  collectionId: string,
  body: Record<string, unknown>,
) {
  const db = await getDb();
  switch (body.action) {
    case 'invite': {
      const r = await inviteRecipient(db, {
        collectionId,
        organizerId: accountId,
        ttlSeconds: INVITE_TTL_SECONDS,
      });
      // The token is returned once, to the organizer, to share privately. Never logged.
      return { token: r.token, expiresAt: r.expiresAt.toISOString() };
    }
    case 'cancel-invite':
      await cancelRecipientInvitation(db, { collectionId, organizerId: accountId });
      return { ok: true };
    case 'prepare': {
      const op = OPS[String(body.operation)];
      if (!op) throw new KeoError('REQUEST_REFUSED', 'operation');
      return prepareApproval(await getChainDeps(), {
        accountId,
        collectionId,
        operation: op,
        rpId: getAuthConfig().rpId,
      });
    }
    case 'issue-code':
      return { code: await newCheckCode(await getChainDeps(), accountId, collectionId) };
    case 'confirm-code':
      await confirmCheckCode(await getChainDeps(), accountId, collectionId, body.code);
      return { ok: true };
    default:
      throw new KeoError('REQUEST_REFUSED', 'action');
  }
}

export async function collectionProgress(accountId: string, collectionId: string) {
  let deps;
  try {
    deps = await getChainDeps();
  } catch (e) {
    if (e instanceof KeoError && e.code === 'CHAIN_NOT_CONFIGURED') return { configured: false };
    throw e;
  }
  const p = await chainProgress(deps, accountId, collectionId); // access checked here
  const invitation = await latestRecipientInvitation(deps.db, collectionId);
  return { configured: true, ...p, invitation };
}

export async function approvalAction(
  accountId: string,
  requestId: string,
  body: Record<string, unknown>,
) {
  const deps = await getChainDeps();
  if (body.action === 'cancel') {
    await cancelApproval(deps, accountId, requestId);
    return { status: 'cancelled' };
  }
  if (body.action !== 'approve') throw new KeoError('REQUEST_REFUSED', 'action');
  const r = await approve(deps, {
    accountId,
    requestId,
    response: body.response,
    webauthn: getAuthConfig(),
  });
  return { status: r.status, hash: r.hash };
}

export async function respondToInvitation(accountId: string, body: Record<string, unknown>) {
  const decision = body.decision;
  if (decision !== 'bind' && decision !== 'decline')
    throw new KeoError('REQUEST_REFUSED', 'decision');
  if (typeof body.token !== 'string') throw new KeoError('INVITATION_INVALID');
  return respondToRecipientInvitation(await getDb(), { token: body.token, accountId, decision });
}
