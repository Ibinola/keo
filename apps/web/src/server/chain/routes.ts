// Route-level wrappers for the chain services (Prompt 15): explicit actions only, each behind the
// session and the mutation guard. Responses carry no secrets, envelopes, tokens or check codes
// (except the recipient's own fresh code, shown once to that recipient).
import 'server-only';
import type { NextRequest } from 'next/server';
import {
  cancelCollection,
  cancelRecipientInvitation,
  getAttemptByRequest,
  getChainRequest,
  getVerifiedTerms,
  getChainCollection,
  inviteRecipient,
  readRecipientInvitation,
  latestRecipientInvitation,
  respondToRecipientInvitation,
  setContributionsPaused,
} from '@keo/db';
import { KeoError } from '@keo/shared';
import { getDb } from '../db';
import { clientKey, getAuthConfig } from '../auth/http';
import { getEnv } from '../env';
import { nairaEstimate } from '../estimates';
import { forgetAffordability, walletAffordability, withTimeout } from './affordability';
import { getAffordabilityDeps, getChainDeps } from './deps';
import { deployWallet, walletStatus, type WalletView } from './wallet';
import { tokenBalance, grantStatus, requestGrant, reconcileGrant, type GrantView } from './grants';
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
import { assertActive, serialised, type ChainDeps } from './sponsor';

/**
 * One durable lease per subject for every state-changing chain step (D56): a wallet, a
 * collection's activation, one approval, one member's payment. Concurrent requests, other
 * processes and an overlapping deploy wait their turn instead of racing; the signer lease inside
 * `submit` still serialises sequence numbers.
 */
const locked = <T>(deps: ChainDeps, name: string, fn: () => Promise<T>) =>
  serialised(deps.db, name, fn);

export const INVITE_TTL_SECONDS = 7 * 86_400;

export interface WalletPayload {
  balanceBase: string | null;
  configured: boolean;
  /** D57: new sponsored steps are switched off (said even where no sponsor is configured). */
  paused: boolean;
  wallet: WalletView | null;
  grant: GrantView | null;
}

/** The balance shown on the wallet card is a convenience: past this it is left out, not waited for. */
export const BALANCE_WAIT_MS = 5_000;

export async function walletPayload(accountId: string): Promise<WalletPayload> {
  const paused = getEnv().KEO_SPONSORSHIP === 'off';
  let deps;
  try {
    deps = await getChainDeps();
  } catch (e) {
    if (e instanceof KeoError && e.code === 'CHAIN_NOT_CONFIGURED')
      return { configured: false, paused, balanceBase: null, wallet: null, grant: null };
    throw e;
  }
  const wallet = await walletStatus(deps, accountId);
  const grant = deps.config.treasury ? await grantStatus(deps, accountId) : null;
  // A failed or slow balance read must not turn a successful setup or grant into a failed action.
  const balanceBase =
    wallet.status === 'deployed' && wallet.address
      ? await withTimeout(BALANCE_WAIT_MS, tokenBalance(deps, wallet.address))
          .then((n) => n.toString())
          .catch(() => null)
      : null;
  return { configured: true, paused, wallet, grant, balanceBase };
}

export const affordabilityPayload = async (accountId: string) =>
  walletAffordability(await getAffordabilityDeps(), accountId);

export async function walletAction(req: NextRequest, accountId: string, action: unknown) {
  const deps = await getChainDeps();
  if (action === 'reconcile') {
    await walletStatus(deps, accountId, true);
    if (deps.config.treasury) await reconcileGrant(deps, accountId);
  } else if (action === 'deploy') {
    assertActive(deps, 'sponsorship');
    try {
      await locked(deps, `wallet:${accountId}`, () => deployWallet(deps, accountId));
    } finally {
      forgetAffordability(accountId);
    }
  } else if (action === 'grant') await requestGrant(deps, { accountId, clientKey: clientKey(req) });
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
      const r = await serialised(db, `collection:${collectionId}`, () =>
        inviteRecipient(db, {
          collectionId,
          organizerId: accountId,
          ttlSeconds: INVITE_TTL_SECONDS,
        }),
      );
      // The token is returned once, to the organizer, to share privately. Never logged.
      return { token: r.token, expiresAt: r.expiresAt.toISOString() };
    }
    case 'cancel-invite':
      await serialised(db, `collection:${collectionId}`, () =>
        cancelRecipientInvitation(db, { collectionId, organizerId: accountId }),
      );
      return { ok: true };
    case 'cancel-collection': {
      // Works without a network connection: nothing is sent. An acceptance that ran out is first
      // recorded as such, so it does not hold the collection open.
      const collection = await getChainCollection(db, collectionId);
      if (collection.organizerId !== accountId) throw new KeoError('NOT_FOUND');
      return serialised(db, `collection:${collectionId}`, async () => {
        if (collection.state === 'accepted') await expireIfDue(await getChainDeps(), collectionId);
        return cancelCollection(db, { collectionId, organizerId: accountId });
      });
    }
    // Nothing is sent and no network is needed. The row lock inside puts it in order with payments.
    case 'pause-contributions':
    case 'resume-contributions':
      return setContributionsPaused(db, {
        collectionId,
        organizerId: accountId,
        paused: body.action === 'pause-contributions',
      });
    case 'prepare': {
      const op = OPS[String(body.operation)];
      if (!op) throw new KeoError('REQUEST_REFUSED', 'operation');
      const deps = await getChainDeps();
      assertActive(deps, 'sponsorship');
      const prepared = await locked(deps, `collection:${collectionId}`, () =>
        prepareApproval(deps, {
          accountId,
          collectionId,
          operation: op,
          rpId: getAuthConfig().rpId,
        }),
      );
      // Shown beside the exact amount; never part of what is signed.
      return { ...prepared, estimate: await nairaEstimate(prepared.terms.amountBase) };
    }
    case 'issue-code': {
      const deps = await getChainDeps();
      return locked(deps, `collection:${collectionId}`, async () => ({
        code: await newCheckCode(deps, accountId, collectionId),
      }));
    }
    case 'confirm-code': {
      const deps = await getChainDeps();
      await locked(deps, `collection:${collectionId}`, () =>
        confirmCheckCode(deps, accountId, collectionId, body.code),
      );
      return { ok: true };
    }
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
    await locked(deps, `request:${requestId}`, () => cancelApproval(deps, accountId, requestId));
    return { status: 'cancelled' };
  }
  if (body.action !== 'approve') throw new KeoError('REQUEST_REFUSED', 'action');
  const r = await locked(deps, `request:${requestId}`, () =>
    approve(deps, {
      accountId,
      requestId,
      response: body.response,
      webauthn: getAuthConfig(),
    }),
  );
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
          estimate: await nairaEstimate(t.amount_base ?? '0'),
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
  const mine = <T>(fn: () => Promise<T>) =>
    locked(deps, `contribution:${collectionId}:${accountId}`, fn);
  switch (body.action) {
    // Automatic reads may update verification and accounting, never recover or submit a transaction.
    case 'verify':
      await checkCollection(deps, accountId, collectionId);
      return fullView(deps, accountId, collectionId);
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
      assertActive(deps, 'sponsorship');
      return mine(() =>
        prepareContribution(deps, {
          accountId,
          collectionId,
          amountBase: body.amountBase,
          idempotencyKey: body.idempotencyKey,
          rpId: getAuthConfig().rpId,
        }),
      );
    case 'approve': {
      const requestId = body.requestId;
      if (typeof requestId !== 'string') throw new KeoError('REQUEST_REFUSED', 'requestId');
      await assertRequestInCollection(accountId, collectionId, requestId);
      return mine(() =>
        approveContribution(deps, {
          accountId,
          requestId,
          response: body.response,
          webauthn: getAuthConfig(),
        }),
      );
    }
    case 'cancel': {
      const requestId = body.requestId;
      if (typeof requestId !== 'string') throw new KeoError('REQUEST_REFUSED', 'requestId');
      await assertRequestInCollection(accountId, collectionId, requestId);
      await mine(() => cancelApproval(deps, accountId, requestId));
      await refreshContributions(deps, accountId, collectionId);
      return fullView(deps, accountId, collectionId);
    }
    case 'release-prepare':
      assertActive(deps, 'sponsorship');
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
