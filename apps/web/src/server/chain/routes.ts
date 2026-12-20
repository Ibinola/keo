// Route-level wrappers for the chain services (Prompt 15): explicit actions only, each behind the
// session and the mutation guard. Responses carry no secrets, envelopes, tokens or check codes
// (except the recipient's own fresh code, shown once to that recipient).
import 'server-only';
import type { NextRequest } from 'next/server';
import {
  cancelRecipientInvitation,
  getAttemptByRequest,
  getChainRequest,
  getVerifiedTerms,
  getChainCollection,
  inviteRecipient,
  readRecipientInvitation,
  latestRecipientInvitation,
  respondToRecipientInvitation,
} from '@keo/db';
import { KeoError } from '@keo/shared';
import { getDb } from '../db';
import { clientKey, getAuthConfig } from '../auth/http';
import { getChainDeps } from './deps';
import { deployWallet, walletStatus, type WalletView } from './wallet';
import { grantStatus, requestGrant, reconcileGrant, type GrantView } from './grants';
import {
  approve,
  cancelApproval,
  chainProgress,
  reconcileCollection,
  expireIfDue,
  confirmCheckCode,
  newCheckCode,
  prepareApproval,
} from './activation';
import type { FactoryOp } from './policy';
import {
  approveContribution,
  checkCollection,
  contributionsView,
  prepareContribution,
  refreshContributions,
} from './contribute';
import {
  RELEASE_OPERATION,
  approveRelease,
  cancelRelease,
  prepareRelease,
  refreshReleases,
  releaseView,
} from './release';
import type { ChainDeps } from './sponsor';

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
  if (action === 'reconcile') {
    await walletStatus(deps, accountId, true);
    if (deps.config.treasury) await reconcileGrant(deps, accountId);
  } else if (action === 'deploy') await deployWallet(deps, accountId);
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
    case 'reconcile':
      await reconcileCollection(await getChainDeps(), accountId, collectionId);
      return { ok: true };
    case 'invite': {
      const collection = await getChainCollection(db, collectionId);
      if (collection.organizerId !== accountId) throw new KeoError('NOT_FOUND');
      if (collection.state === 'accepted') await expireIfDue(await getChainDeps(), collectionId);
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
  if (typeof body.token !== 'string') throw new KeoError('INVITATION_INVALID');
  const db = await getDb();
  if (decision === 'view') return invitationView(accountId, body.token);
  if (decision !== 'bind' && decision !== 'decline')
    throw new KeoError('REQUEST_REFUSED', 'decision');
  return respondToRecipientInvitation(db, { token: body.token, accountId, decision });
}

/**
 * What the invitation holder sees before answering: the collection's name, organizer and the
 * locked terms in plain figures. The token travels in the request body (never a URL).
 */
async function invitationView(accountId: string, token: string) {
  const db = await getDb();
  const v = await readRecipientInvitation(db, token, accountId);
  const c = (
    await db.query<{ title: string; organizer: string; organizer_id: string; state: string }>(
      `select c.title, u.display_name as organizer, c.organizer_id, c.state
         from collections c join users u on u.id = c.organizer_id where c.id = $1`,
      [v.collectionId],
    )
  )[0];
  if (!c) throw new KeoError('NOT_FOUND');
  const show = v.status === 'open' || v.boundToYou;
  const t = show
    ? ((await getVerifiedTerms(db, v.collectionId)) as unknown as Record<string, string>)
    : null;
  return {
    status: v.status,
    expiresAt: v.expiresAt,
    boundToYou: v.boundToYou,
    youAreOrganizer: c.organizer_id === accountId,
    collectionId: show ? v.collectionId : null,
    title: show ? c.title : null,
    organizer: show ? c.organizer : null,
    terms: t
      ? {
          type: t.type ?? '',
          amountBase: t.amount_base ?? '0',
          goalBase: t.goal_base ?? '0',
          deadlineUnix: Number(t.deadline ?? 0),
          expectedMembers: t.expected_members ?? '',
        }
      : null,
  };
}

// ---------------------------------------------------------------- contributions (Prompt 16)

/** Passive view (GET): stored facts only. Chain not configured → read-only flag, no error. */
export async function contributionsPayload(accountId: string, collectionId: string) {
  let deps;
  try {
    deps = await getChainDeps();
  } catch (e) {
    if (e instanceof KeoError && e.code === 'CHAIN_NOT_CONFIGURED') return { configured: false };
    throw e;
  }
  return fullView(deps, accountId, collectionId);
}

/** The payments view plus the release (payout) view, both passive. */
async function fullView(deps: ChainDeps, accountId: string, collectionId: string) {
  const view = await contributionsView(deps, accountId, collectionId);
  return { ...view, release: await releaseView(deps, accountId, collectionId) };
}

/**
 * Explicit contribution actions, each behind the session and the mutation guard:
 * check (verify + index + reconcile), refresh (index and settle own open payments),
 * prepare { amountBase, idempotencyKey }, approve { requestId, response }, cancel { requestId }.
 */
export async function contributionAction(
  accountId: string,
  collectionId: string,
  body: Record<string, unknown>,
) {
  const deps = await getChainDeps();
  switch (body.action) {
    case 'check':
      await checkCollection(deps, accountId, collectionId);
      // Also settles any participant's unfinished release by its hash (never re-signs), so a
      // release left open by a restart does not block everyone until its sender returns.
      await refreshReleases(deps, accountId, collectionId).catch(() => undefined);
      return fullView(deps, accountId, collectionId);
    case 'refresh':
      await refreshContributions(deps, accountId, collectionId);
      return fullView(deps, accountId, collectionId);
    case 'prepare':
      return prepareContribution(deps, {
        accountId,
        collectionId,
        amountBase: body.amountBase,
        idempotencyKey: body.idempotencyKey,
        rpId: getAuthConfig().rpId,
      });
    case 'approve': {
      if (typeof body.requestId !== 'string') throw new KeoError('REQUEST_REFUSED', 'requestId');
      await assertRequestInCollection(accountId, collectionId, body.requestId);
      return approveContribution(deps, {
        accountId,
        requestId: body.requestId,
        response: body.response,
        webauthn: getAuthConfig(),
      });
    }
    case 'cancel': {
      if (typeof body.requestId !== 'string') throw new KeoError('REQUEST_REFUSED', 'requestId');
      await assertRequestInCollection(accountId, collectionId, body.requestId);
      await cancelApproval(deps, accountId, body.requestId);
      await refreshContributions(deps, accountId, collectionId);
      return fullView(deps, accountId, collectionId);
    }
    case 'release-prepare':
      return prepareRelease(deps, {
        accountId,
        collectionId,
        idempotencyKey: body.idempotencyKey,
        rpId: getAuthConfig().rpId,
      });
    case 'release-approve': {
      if (typeof body.requestId !== 'string') throw new KeoError('REQUEST_REFUSED', 'requestId');
      await assertReleaseInCollection(accountId, collectionId, body.requestId);
      await approveRelease(deps, {
        accountId,
        requestId: body.requestId,
        response: body.response,
        webauthn: getAuthConfig(),
      });
      return fullView(deps, accountId, collectionId);
    }
    case 'release-cancel': {
      if (typeof body.requestId !== 'string') throw new KeoError('REQUEST_REFUSED', 'requestId');
      await assertReleaseInCollection(accountId, collectionId, body.requestId);
      await cancelRelease(deps, accountId, body.requestId);
      return fullView(deps, accountId, collectionId);
    }
    case 'release-refresh':
      await refreshReleases(deps, accountId, collectionId);
      return fullView(deps, accountId, collectionId);
    default:
      throw new KeoError('REQUEST_REFUSED', 'action');
  }
}

/** The request must be this account's payment in this collection (never another member's). */
async function assertRequestInCollection(
  accountId: string,
  collectionId: string,
  requestId: string,
) {
  const db = await getDb();
  const a = await getAttemptByRequest(db, requestId).catch(() => null);
  if (!a || a.userId !== accountId || a.collectionId !== collectionId)
    throw new KeoError('NOT_FOUND');
}

/** The request must be this account's release in this collection. */
async function assertReleaseInCollection(
  accountId: string,
  collectionId: string,
  requestId: string,
) {
  const db = await getDb();
  const r = await getChainRequest(db, requestId).catch(() => null);
  if (
    !r ||
    r.actor !== accountId ||
    r.collectionId !== collectionId ||
    r.operation !== RELEASE_OPERATION
  )
    throw new KeoError('NOT_FOUND');
}
