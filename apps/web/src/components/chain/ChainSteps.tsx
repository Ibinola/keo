'use client';

// Signed-in Stellar test-network steps (Prompt 15): the account's wallet and test-USDC grant, the
// recipient invitation, acceptance, check code and activation. Every network step is an explicit
// button followed by a fresh passkey approval of the exact terms shown; nothing here is simulated.
// A step that is pending or uncertain is shown as such, never as done.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { startAuthentication } from '@simplewebauthn/browser';
import type { CollectionType } from '@keo/shared';
import { createActionLock, type ActionLock } from '../../lib/action-lock';
import { api, ApiError } from '../../lib/api';
import { formatDay, formatDeadline, settle } from '../../lib/draft';
import type { Estimate } from '../../lib/estimates';
import type { RecipientSetback } from '../../lib/collections';
import { approvalFailure, outcomeUnknown } from '../../lib/outcome';
import { TYPE_COPY } from '../../lib/present';
import { InvitationChoices } from '../organizer/ManageCollection';
import { useCollectionActions } from '../organizer/useCollectionActions';
import { Button, LinkButton } from '../ui/Button';
import { Card, Notice, StatusBadge, SummaryList } from '../ui/Display';
import { EstimateLine } from '../ui/Estimate';
import { TextField } from '../ui/Field';
import { FocusHeading } from '../ui/FocusHeading';
import { CopyField, ShareButton } from '../ui/Interactive';
import { Disclosure } from '../ui/Keo';
import { ContractLink, TxLink, ReviewWallet } from '../ui/Proof';
import { LoadingCard, StatePanel } from '../ui/States';
import { WalletNeeded, WalletSetup, WalletUses } from './WalletSetup';

const message = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);
const goalText = (base: string) => (BigInt(base) > 0n ? settle(BigInt(base)) : 'None');
/** The agreed amount in the words of the collection type. Flexible has no required amount. */
const amountRow = (type: string, base: string, estimate: Estimate | null) =>
  type === 'flexible'
    ? { term: 'Amount', detail: 'Each person chooses' }
    : {
        term: type === 'fixed' ? 'Amount per person' : 'Minimum per person',
        detail: (
          <>
            {settle(BigInt(base))}
            <span className="k-summary__sub">
              <EstimateLine e={estimate} />
            </span>
          </>
        ),
      };
const closesAt = (unix: number) => formatDeadline(unix * 1000, 'Africa/Lagos');
const codeOf = (e: unknown) => (e instanceof ApiError ? e.code : null);

// ---------------------------------------------------------------- wallet and grant

interface WalletView {
  status: 'pending' | 'deploying' | 'deployed' | 'uncertain' | 'failed' | 'no-passkey';
  address: string | null;
  plannedAddress: string | null;
  txHash: string | null;
  problem: string | null;
}
interface GrantView {
  status: 'none' | 'reserved' | 'submitted' | 'uncertain' | 'confirmed' | 'failed';
  amountBase: string;
  txHash: string | null;
}
interface WalletPayload {
  balanceBase: string | null;
  configured: boolean;
  paused: boolean;
  wallet: WalletView | null;
  grant: GrantView | null;
}

/** Said while a step runs. The fee check ('quote') has its own words in WalletSetup. */
const BUSY_TEXT: Record<string, string | undefined> = {
  deploy: 'Setting up your wallet on Stellar Testnet. You only need to tap once.',
  grant: 'Waiting for confirmation. Your grant is a one-time transfer.',
  refresh: 'Updating your balance…',
  reconcile: 'Checking the original transaction…',
};

export function WalletPanel() {
  const [data, setData] = useState<WalletPayload | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Taken synchronously, so a second tap before the first re-render never starts a second request.
  const lockRef = useRef<ActionLock | null>(null);
  lockRef.current ??= createActionLock(setBusy);
  const lock = lockRef.current;
  const load = useCallback(async () => {
    try {
      const snapshot = await api<WalletPayload>('/api/wallet');
      setData(snapshot);
      return snapshot;
    } catch (e) {
      setError(message(e, 'Your wallet could not be loaded.'));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  /** One wallet action. Runs inside the lock. True when Keo answered with the new state. */
  const post = async (action: 'deploy' | 'grant' | 'reconcile') => {
    setError(null);
    try {
      setData(await api<WalletPayload>('/api/wallet', { method: 'POST', body: { action } }));
      return true;
    } catch (e) {
      setError(
        outcomeUnknown(e)
          ? 'The connection dropped before Keo could confirm the result. Check again in a moment. Keo never sets up a second wallet or sends test USDC twice.'
          : message(e, 'That did not work. Nothing was charged to you.'),
      );
      // The answer was lost but the step itself went through: show the result, not the error.
      const latest = await load();
      const done =
        (action === 'deploy' && latest?.wallet?.status === 'deployed') ||
        (action === 'grant' && latest?.grant?.status === 'confirmed');
      if (done) setError(null);
      return done;
    }
  };
  const act = (action: 'grant' | 'reconcile') => lock.run(action, () => post(action));
  if (!data)
    return error ? (
      <Notice
        tone="danger"
        action={
          <Button
            variant="secondary"
            onClick={() => {
              setError(null);
              void load();
            }}
          >
            Try again
          </Button>
        }
      >
        {error}
      </Notice>
    ) : (
      <p className="k-muted">Loading your wallet…</p>
    );
  if (!data.configured)
    return data.paused ? (
      <WalletSetup
        paused
        busy={busy}
        run={lock.run}
        onDeploy={() => post('deploy')}
        onNotNeeded={load}
      />
    ) : (
      <div className="k-stack">
        <Notice tone="neutral" title="Not available on this server">
          This Keo server is not connected to the Stellar test network (its sponsor is not set up),
          so wallets cannot be created here. Nothing has been sent or signed.
        </Notice>
        <WalletUses />
      </div>
    );
  const w = data.wallet!;
  const deployed = w.status === 'deployed' && w.address;
  return (
    <div className="k-stack">
      {deployed ? (
        <SummaryList
          items={[
            { term: 'Status', detail: <StatusBadge tone="success">Ready</StatusBadge> },
            {
              term: 'Available balance',
              detail:
                data.balanceBase == null ? 'Balance unavailable' : settle(BigInt(data.balanceBase)),
            },
            { term: 'Address', detail: <ContractLink id={w.address!} /> },
            ...(w.txHash ? [{ term: 'Created in', detail: <TxLink hash={w.txHash} /> }] : []),
          ]}
        />
      ) : w.status === 'no-passkey' ? (
        <Notice tone="warning">This account has no passkey that can control a wallet.</Notice>
      ) : (
        <>
          <p className="k-muted">
            Your wallet is where your test USDC is kept. Only your passkey can use it, and Keo pays
            the network fees. You need one to pay into, receive or open a collection. It holds test
            money only.
          </p>
          {(w.status === 'deploying' || w.status === 'uncertain') && (
            <Notice tone="warning" title="Waiting for the test network">
              Your wallet was sent to the network and is not confirmed yet. Keo will not create a
              second one. Check again in a minute.
            </Notice>
          )}
          {w.problem && (
            <Notice tone="warning" live>
              {w.problem}
            </Notice>
          )}
          {w.status === 'pending' ? (
            <WalletSetup
              paused={data.paused}
              busy={busy}
              run={lock.run}
              onDeploy={() => post('deploy')}
              onNotNeeded={load}
            />
          ) : (
            <div className="k-row">
              <Button
                variant="secondary"
                loading={busy === 'reconcile'}
                onClick={() => void act('reconcile')}
              >
                Check again
              </Button>
            </div>
          )}
        </>
      )}
      {busy && BUSY_TEXT[busy] && (
        <p role="status" className="k-small k-muted">
          {BUSY_TEXT[busy]}
        </p>
      )}
      {deployed && (
        <div className="k-row">
          <Button
            size="sm"
            variant="ghost"
            loading={busy === 'refresh'}
            disabled={!!busy}
            onClick={() =>
              void lock.run('refresh', async () => {
                setError(null);
                await load();
              })
            }
          >
            Refresh balance
          </Button>
          <LinkButton href="/activity" size="sm" variant="ghost">
            Money received and paid
          </LinkButton>
        </div>
      )}
      {deployed && data.grant && (
        <div className="k-stack">
          <h3 className="k-card-title">Test USDC</h3>
          {data.grant.status === 'confirmed' ? (
            <p>
              Starter funds: {settle(BigInt(data.grant.amountBase))}, a one-time gift from Keo. It
              is test money and did not come from a collection.{' '}
              {data.grant.txHash && <TxLink hash={data.grant.txHash} />}
            </p>
          ) : data.grant.status === 'none' || data.grant.status === 'failed' ? (
            <>
              <p className="k-muted">
                Get {settle(BigInt(data.grant.amountBase))} once, free, to try paying into a
                collection. Test USDC has no real value and cannot be cashed out. You do not need it
                to receive or open a collection.
              </p>
              <div className="k-row">
                <Button
                  variant="secondary"
                  disabled={!!busy}
                  loadingLabel="Sending test USDC…"
                  loading={busy === 'grant'}
                  onClick={() => void act('grant')}
                >
                  Get test USDC
                </Button>
              </div>
            </>
          ) : (
            <Notice tone="warning">
              Your test USDC is on its way and not confirmed yet.
              <Button
                size="sm"
                variant="ghost"
                loading={busy === 'reconcile'}
                onClick={() => void act('reconcile')}
              >
                Check again
              </Button>
            </Notice>
          )}
        </div>
      )}
      {error && (
        <Notice tone="danger" live>
          {error}
        </Notice>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- approvals

export interface ApprovalTerms {
  title: string;
  type: string;
  amountBase: string;
  goalBase: string;
  expectedMembers: string;
  deadlineUnix: number;
  token: string;
  factory: string;
  termsHash: string;
  organizer: string;
  recipient: string;
}
interface Prepared {
  requestId: string;
  operation: 'factory.accept' | 'factory.revoke' | 'factory.create';
  challenge: string;
  credentialId: string;
  rpId: string;
  expiresAtUnix: number;
  terms: ApprovalTerms;
  /** Today's naira estimate of the agreed amount. Not part of what is approved. */
  estimate: Estimate | null;
}

const OP_COPY = {
  'factory.accept': {
    title: 'Accept as recipient',
    lead: 'You agree to be the only account this collection can pay out to, on these terms.',
    button: 'Approve with passkey',
  },
  'factory.revoke': {
    title: 'Withdraw your acceptance',
    lead: 'The collection cannot be opened with this acceptance once the network confirms it.',
    button: 'Withdraw with passkey',
  },
  'factory.create': {
    title: 'Open the collection',
    lead: 'This creates the collection on the test network. Its terms and recipient can never change afterwards.',
    button: 'Open with passkey',
  },
} as const;

type ReviewNames = { organizer: string; recipient: string | null };

function TermsReview({ p, names }: { p: Prepared; names: ReviewNames }) {
  const t = p.terms;
  const type = TYPE_COPY[t.type as CollectionType]?.name ?? t.type;
  return (
    <div className="k-stack">
      <SummaryList
        items={[
          { term: 'Collection', detail: t.title },
          { term: 'Type', detail: type },
          amountRow(t.type, t.amountBase, p.estimate),
          { term: 'Goal (information only)', detail: goalText(t.goalBase) },
          { term: 'Closes', detail: closesAt(t.deadlineUnix) },
          {
            term: 'Recipient',
            detail: <ReviewWallet name={names.recipient} address={t.recipient} />,
          },
          {
            term: 'Organizer',
            detail: <ReviewWallet name={names.organizer} address={t.organizer} />,
          },
          {
            term: 'This approval can be used until',
            detail: formatDay(p.expiresAtUnix * 1000),
          },
        ]}
      />
      <Disclosure summary="Technical proof">
        <SummaryList
          items={[
            { term: 'Terms fingerprint', detail: <span className="k-num">{t.termsHash}</span> },
            { term: 'Keo factory', detail: <ContractLink id={t.factory} /> },
            { term: 'Asset', detail: <ContractLink id={t.token} /> },
            { term: 'Network', detail: 'Stellar test network' },
          ]}
        />
      </Disclosure>
    </div>
  );
}

/** Prepare → review → fresh passkey approval → submit. Cancel abandons the unsigned request. */
function ApprovalButton({
  names,
  collectionId,
  operation,
  label,
  variant = 'primary',
  onDone,
  onRefresh,
}: {
  names: ReviewNames;
  collectionId: string;
  operation: 'accept' | 'revoke' | 'create';
  label: string;
  variant?: 'primary' | 'secondary' | 'outline' | 'destructive';
  onDone: () => void;
  /** After refusal or a lost response, refresh the steps but keep the explanation on screen. */
  onRefresh: () => void;
}) {
  const [prep, setPrep] = useState<Prepared | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{
    text: string;
    code: string | null;
    unknown?: boolean;
  } | null>(null);
  const prepare = async () => {
    setBusy(true);
    setError(null);
    try {
      setPrep(
        await api<Prepared>(`/api/collections/${collectionId}/chain`, {
          method: 'POST',
          body: { action: 'prepare', operation },
        }),
      );
    } catch (e) {
      setError({ text: message(e, 'This step could not be prepared.'), code: codeOf(e) });
    } finally {
      setBusy(false);
    }
  };
  const approve = async () => {
    if (!prep) return;
    setBusy(true);
    setError(null);
    try {
      const response = await startAuthentication({
        optionsJSON: {
          challenge: prep.challenge,
          rpId: prep.rpId,
          allowCredentials: [{ id: prep.credentialId, type: 'public-key' }],
          userVerification: 'required',
          timeout: 120_000,
        },
      });
      await api(`/api/approvals/${prep.requestId}`, {
        method: 'POST',
        body: { action: 'approve', response },
      });
      setPrep(null);
      onDone();
    } catch (e) {
      const f = approvalFailure(e, {
        refused: 'The approval did not go through.',
        unknown:
          'The connection dropped before confirmation. Your approval may have succeeded. Check the original transaction before trying again.',
      });
      setError({ text: f.text, code: codeOf(e), unknown: f.kind === 'unknown' });
      // Cancelled or throttled requests never reached the approval: keep the review open to retry.
      if (f.kind === 'refused' || f.kind === 'unknown') setPrep(null);
      if (f.kind === 'refused' || f.kind === 'unknown') onRefresh();
    } finally {
      setBusy(false);
    }
  };
  const cancel = async () => {
    if (!prep) return;
    await api(`/api/approvals/${prep.requestId}`, {
      method: 'POST',
      body: { action: 'cancel' },
    }).catch(() => undefined);
    setPrep(null);
  };
  const copy = prep ? OP_COPY[prep.operation] : null;
  return (
    <div className="k-stack">
      {prep && copy ? (
        <div className="k-approve k-stack">
          <FocusHeading>{copy.title}</FocusHeading>
          <p>{copy.lead}</p>
          <TermsReview p={prep} names={names} />
          <p className="k-muted">
            Your passkey approves exactly this. Keo pays the network fee. Signing in alone never
            approves anything.
          </p>
          <div className="k-row">
            <Button loading={busy} onClick={() => void approve()}>
              {copy.button}
            </Button>
            <Button variant="ghost" onClick={() => void cancel()} disabled={busy}>
              Not now
            </Button>
          </div>
        </div>
      ) : (
        <div className="k-row">
          <Button
            variant={variant}
            loading={busy}
            disabled={error?.unknown}
            onClick={() => void prepare()}
          >
            {label}
          </Button>
        </div>
      )}
      {error && (
        <Notice
          tone={error.unknown ? 'warning' : 'danger'}
          live
          title={error.unknown ? 'Checking approval status' : undefined}
          action={
            error.unknown ? (
              <Button variant="secondary" onClick={onDone}>
                Check approval status
              </Button>
            ) : undefined
          }
        >
          {error.text}{' '}
          {error.code === 'WALLET_REQUIRED' && <Link href="/profile">Set up your test wallet</Link>}
        </Notice>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- collection steps

interface Progress {
  deadlinePassed?: boolean;
  configured: boolean;
  state?: string;
  isSelf?: boolean;
  wallets?: { organizer: boolean; recipient: boolean };
  offer?: { digest: string; expiresAtUnix: number; status: string } | null;
  acceptance?: {
    status: string;
    codeIssued: boolean;
    codeVerified: boolean;
    codeLocked: boolean;
    attemptsLeft: number;
  } | null;
  requests?: { id: string; operation: string; status: string; hash: string | null }[];
  potAddress?: string | null;
  createdTxHash?: string | null;
  invitation?: { status: string; expiresAt: string } | null;
}

const OP_NAME: Record<string, string> = {
  'factory.accept': 'Acceptance',
  'factory.revoke': 'Withdrawal',
  'factory.create': 'Opening',
};
const REQ_STATUS: Record<
  string,
  { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' | 'info' }
> = {
  confirmed: { label: 'Confirmed', tone: 'success' },
  submitting: { label: 'Sending', tone: 'info' },
  submitted: { label: 'Waiting for the network', tone: 'info' },
  uncertain: { label: 'Not confirmed yet', tone: 'warning' },
  failed: { label: 'Failed', tone: 'danger' },
  expired: { label: 'Expired', tone: 'neutral' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
  awaiting_authorization: { label: 'Waiting for approval', tone: 'neutral' },
  prepared: { label: 'Prepared', tone: 'neutral' },
};

export function CollectionSteps({
  names,
  collectionId,
  state,
  origin,
  roles,
}: {
  names: ReviewNames;
  collectionId: string;
  /** The state the page was rendered with: when it changes, the steps are loaded again. */
  state: string;
  origin: string | null;
  roles: { organizer: boolean; recipient: boolean };
}) {
  const router = useRouter();
  const actions = useCollectionActions(collectionId);
  const [cancelledNow, setCancelledNow] = useState(false);
  const [p, setP] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setP(await api<Progress>(`/api/collections/${collectionId}/chain`));
    } catch (e) {
      setError(message(e, 'Progress could not be loaded.'));
    }
  }, [collectionId]);
  useEffect(() => {
    void load();
  }, [load, state]);
  const refreshAll = () => {
    // The server renders state and totals; a full reload keeps every view consistent.
    window.location.reload();
  };
  const post = async (name: string, body: Record<string, unknown>) => {
    if (busy) return null;
    setBusy(name);
    setError(null);
    try {
      return await api<Record<string, unknown>>(`/api/collections/${collectionId}/chain`, {
        method: 'POST',
        body,
      });
    } catch (e) {
      setError(message(e, 'That did not work.'));
      router.refresh(); // this tab may be old: show where the collection stands now
      return null;
    } finally {
      setBusy(null);
      void load();
    }
  };
  if (!p)
    return error ? (
      <Notice
        tone="danger"
        action={
          <Button
            variant="secondary"
            onClick={() => {
              setError(null);
              void load();
            }}
          >
            Try again
          </Button>
        }
      >
        {error}
      </Notice>
    ) : (
      <LoadingCard label="Loading the next steps" />
    );
  if (!p.configured)
    return (
      <Notice tone="neutral" title="What happens next">
        This Keo server is not connected to the Stellar test network, so the recipient cannot be
        invited and the collection cannot be opened here. Nothing has been sent or signed.
      </Notice>
    );
  const s = p.state!;
  const self = Boolean(p.isSelf);
  const acc = p.acceptance;
  const inv = p.invitation;
  // An acceptance names both wallets, so both must exist before it can be approved.
  const mine = roles.organizer ? 'organizer' : 'recipient';
  const myWallet = p.wallets?.[mine] ?? true;
  const organizerWallet = p.wallets?.organizer ?? true;
  const pending = ['acceptance_pending', 'revocation_pending', 'activation_pending'].includes(s);
  const shareUrl = link ? `${origin ?? window.location.origin}/invite#${link}` : null;

  const organizerInvite =
    roles.organizer && !self && ['invitation_pending', 'revoked', 'approval_expired'].includes(s);
  const waitingForRecipient = inv?.status === 'used' && s === 'invitation_pending';
  // The last invitation ended without a recipient: explain it and offer every way on. A new link
  // made in this tab takes its place.
  const setback: RecipientSetback | null =
    !organizerInvite || shareUrl
      ? null
      : s === 'revoked'
        ? 'withdrawn'
        : s === 'approval_expired' || inv?.status === 'expired'
          ? 'expired'
          : inv?.status === 'declined'
            ? 'declined'
            : inv?.status === 'revoked'
              ? 'cancelled'
              : null;
  const invite = async () => {
    const r = await post('invite', { action: 'invite' });
    if (r && typeof r.token === 'string') {
      setLink(r.token);
      setCancelledNow(false);
      router.refresh();
    }
  };
  if (s === 'abandoned' && !p.requests?.length) return null;

  return (
    <Card className="k-stack">
      {!setback && (
        <h2>
          {s === 'active'
            ? 'On the test network'
            : s === 'abandoned'
              ? 'Steps already recorded'
              : 'What happens next'}
        </h2>
      )}

      {pending && (
        <Notice tone="warning" title="Waiting for the test network">
          Confirmation is pending. Keo will check the original transaction.{' '}
          <Button
            size="sm"
            variant="ghost"
            loading={busy === 'reconcile'}
            onClick={async () => {
              if (await post('reconcile', { action: 'reconcile' })) refreshAll();
            }}
          >
            Check again
          </Button>
        </Notice>
      )}

      {s === 'active' && (
        <div className="k-stack">
          {/* What the network holds, in every later state. Whether payments are taken right now (paused,
              closed) is said beside the payment itself. */}
          <Notice tone="success" title="Opened on the test network">
            The collection exists on the network with these locked terms and this recipient.
          </Notice>
          <SummaryList
            items={[
              ...(p.potAddress
                ? [{ term: 'Collection account', detail: <ContractLink id={p.potAddress} /> }]
                : []),
              ...(p.createdTxHash
                ? [{ term: 'Opened in', detail: <TxLink hash={p.createdTxHash} /> }]
                : []),
            ]}
          />
        </div>
      )}

      {organizerInvite && setback && (
        <InvitationChoices
          reason={setback}
          who={names.recipient ?? 'The person you invited'}
          justNow={cancelledNow}
          canInvite={!p.deadlinePassed}
          inviting={busy === 'invite'}
          onInvite={() => void invite()}
          actions={actions}
        />
      )}
      {organizerInvite && !setback && (
        <div className="k-stack">
          {!organizerWallet && (
            <WalletNeeded title="You can invite the recipient now">
              Set up your own test wallet before they accept. Their acceptance names your wallet, so
              it has to exist first.
            </WalletNeeded>
          )}
          {waitingForRecipient ? (
            <p>The recipient has joined and now needs to accept with their passkey.</p>
          ) : inv?.status === 'open' && !shareUrl ? (
            <p>
              Invitation created. It works once and ends{' '}
              {closesAt(Date.parse(inv.expiresAt) / 1000)}
              {', '}
              which is never later than the closing date. If you lost the link, create a new one;
              the old one stops working.
            </p>
          ) : null}
          {shareUrl && (
            <div className="k-stack">
              <CopyField label="Private invitation link" value={shareUrl} />
              <Notice tone="warning" title="Send it only to the person who will receive the money">
                This link is shown once and works for one person. Whoever opens it first can join as
                the recipient.
              </Notice>
              <div className="k-row">
                <ShareButton
                  title="Keo invitation"
                  text="Please join as the recipient of our collection on Keo. This link is only for you."
                  url={shareUrl}
                  label="Share the invitation"
                />
              </div>
            </div>
          )}
          {!p.deadlinePassed && (
            <div className="k-row">
              <Button
                variant={inv?.status === 'open' || waitingForRecipient ? 'secondary' : 'primary'}
                loading={busy === 'invite'}
                onClick={() => void invite()}
              >
                {inv && inv.status !== 'revoked'
                  ? 'Create a new invitation link'
                  : 'Invite the recipient'}
              </Button>
              {s === 'invitation_pending' && (inv?.status === 'open' || waitingForRecipient) && (
                <Button
                  variant="ghost"
                  loading={busy === 'cancel'}
                  onClick={async () => {
                    if (await post('cancel', { action: 'cancel-invite' })) {
                      setLink(null);
                      setCancelledNow(true);
                      router.refresh();
                    }
                  }}
                >
                  Cancel invitation
                </Button>
              )}
            </div>
          )}
          {(inv?.status === 'open' || waitingForRecipient) && (
            <p className="k-small k-muted">
              Cancelling the invitation only stops this link. The collection stays, and you can then
              invite someone again, copy it or cancel it.
            </p>
          )}
        </div>
      )}

      {self && s === 'approval_expired' && (
        <Notice tone="warning">
          {p.deadlinePassed
            ? 'The deadline has passed. This collection cannot be opened.'
            : 'Your approval expired. Accept the same terms again, then open the collection with a second approval.'}
        </Notice>
      )}
      {roles.recipient && !self && s === 'invitation_pending' && p.deadlinePassed && (
        <Notice tone="warning" title="It is too late to accept">
          The closing date has passed, so this collection can no longer open. You accepted nothing
          and nothing was collected.
        </Notice>
      )}
      {roles.recipient &&
        ((self && (s === 'draft' || (s === 'approval_expired' && !p.deadlinePassed))) ||
          (!self && s === 'invitation_pending' && !p.deadlinePassed)) && (
          <div className="k-stack">
            <p>
              {self
                ? 'Step 1 of 2: accept this collection as its recipient with your passkey.'
                : 'Review the locked terms and accept with your passkey to become the recipient.'}
            </p>
            {!myWallet && (
              <WalletNeeded title="Accepting needs your test wallet">
                The money can only go to a wallet that already exists. Your place as the recipient
                is kept, so you can come back and accept later.
              </WalletNeeded>
            )}
            {!self && !organizerWallet && (
              <Notice tone="info" title="The organizer’s wallet is not ready">
                Your acceptance names the organizer&rsquo;s wallet, so they need to set it up first.
                Your place as the recipient is kept.
              </Notice>
            )}
            {myWallet && organizerWallet && (
              <ApprovalButton
                names={names}
                collectionId={collectionId}
                operation="accept"
                label="Review and accept"
                onDone={refreshAll}
                onRefresh={() => void load()}
              />
            )}
          </div>
        )}

      {self && s === 'revoked' && (
        <p>
          You took back your approval, so this collection cannot open. Duplicate it to change the
          details or the recipient, or cancel it.
        </p>
      )}

      {roles.recipient && !self && s === 'accepted' && (
        <div className="k-stack">
          <p>
            You accepted. Read your check code to the organizer by phone or in person so they know
            the account is yours. Never send it to anyone else.
          </p>
          {code ? (
            <Notice tone="info" title="Your check code">
              <span className="k-num" style={{ fontSize: '1.5rem', letterSpacing: '0.2em' }}>
                {code}
              </span>
              <br />
              Shown once. Asking for a new one replaces it.
            </Notice>
          ) : null}
          <div className="k-row">
            {!acc?.codeVerified && !acc?.codeLocked && (
              <Button
                variant="secondary"
                loading={busy === 'code'}
                onClick={async () => {
                  const r = await post('code', { action: 'issue-code' });
                  if (r && typeof r.code === 'string') setCode(r.code);
                }}
              >
                {acc?.codeIssued ? 'Show a new check code' : 'Show my check code'}
              </Button>
            )}
          </div>
          {acc?.codeVerified && (
            <Notice tone="success">The organizer confirmed your check code.</Notice>
          )}
          <ApprovalButton
            names={names}
            collectionId={collectionId}
            operation="revoke"
            label="Withdraw my acceptance"
            variant="outline"
            onDone={refreshAll}
            onRefresh={() => void load()}
          />
        </div>
      )}

      {roles.organizer && s === 'accepted' && (
        <div className="k-stack">
          {!self &&
            !acc?.codeVerified &&
            (acc?.codeLocked ? (
              <Notice tone="danger" title="Check code locked">
                Too many wrong codes. Ask the recipient to take back their acceptance, or wait until
                it runs out. Then you can invite them again, copy the collection or cancel it.
              </Notice>
            ) : (
              <form
                className="k-stack"
                noValidate
                onSubmit={async (e: FormEvent) => {
                  e.preventDefault();
                  const r = await post('confirm', { action: 'confirm-code', code: typed.trim() });
                  if (r) setTyped('');
                }}
              >
                <p>
                  The recipient accepted. Ask them for their six-digit check code by phone or in
                  person and type it here. It confirms the account is theirs, not who they are.
                </p>
                <TextField
                  label="Check code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={typed}
                  onChange={(e) => setTyped(e.target.value.replace(/\D/g, ''))}
                  hint={`${acc?.attemptsLeft ?? 5} attempts left.`}
                />
                <div className="k-row">
                  <Button
                    type="submit"
                    variant="secondary"
                    loading={busy === 'confirm'}
                    disabled={typed.length !== 6}
                  >
                    Confirm code
                  </Button>
                </div>
              </form>
            ))}
          {(self || acc?.codeVerified) && (
            <>
              <p>
                {self
                  ? 'Step 2 of 2: open the collection with your passkey.'
                  : 'Everything is confirmed. Open the collection with your passkey.'}
              </p>
              <ApprovalButton
                names={names}
                collectionId={collectionId}
                operation="create"
                label="Review and open"
                onDone={refreshAll}
                onRefresh={() => void load()}
              />
              {self && (
                <>
                  <p className="k-small k-muted">
                    Changed your mind? Take back your approval first. Then you can cancel this
                    collection or copy it into a new draft.
                  </p>
                  <ApprovalButton
                    names={names}
                    collectionId={collectionId}
                    operation="revoke"
                    label="Take back my approval"
                    variant="outline"
                    onDone={refreshAll}
                    onRefresh={() => void load()}
                  />
                </>
              )}
            </>
          )}
        </div>
      )}

      {p.requests && p.requests.length > 0 && (
        <Disclosure summary="Approvals on the network">
          <SummaryList
            items={p.requests.map((r, i) => ({
              term: `${OP_NAME[r.operation] ?? r.operation} ${i + 1}`,
              detail: (
                <span className="k-row">
                  <StatusBadge tone={REQ_STATUS[r.status]?.tone ?? 'neutral'}>
                    {REQ_STATUS[r.status]?.label ?? r.status}
                  </StatusBadge>
                  {r.hash && r.status === 'confirmed' && (
                    <TxLink hash={r.hash} label="Transaction" />
                  )}
                </span>
              ),
            }))}
          />
        </Disclosure>
      )}

      {error && (
        <Notice tone="danger" live>
          {error}
        </Notice>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- invitation (recipient)

interface InvitationView {
  status: 'open' | 'used' | 'declined' | 'revoked' | 'expired';
  expiresAt: string;
  boundToYou: boolean;
  youAreOrganizer: boolean;
  collectionId: string | null;
  title: string | null;
  organizer: string | null;
  terms: {
    type: string;
    amountBase: string;
    estimate: Estimate | null;
    goalBase: string;
    deadlineUnix: number;
  } | null;
}

function InvitationState({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <Card>
      <StatePanel kind="empty" title={title} headingLevel="h1" action={action}>
        {children}
      </StatePanel>
    </Card>
  );
}

/** The answer to "Decline" stays on screen, and is read out, until the person moves on (F17). */
export function DeclinedInvitation({
  title,
  organizer,
}: {
  title: string | null;
  organizer: string | null;
}) {
  return (
    <Card className="k-stack">
      <FocusHeading as="h1">You declined this invitation</FocusHeading>
      <p>
        You will not receive the money for {title ? <strong>{title}</strong> : 'this collection'}.
        Nothing was signed, and the link no longer works.
      </p>
      <p className="k-muted">
        {organizer ?? 'The organizer'} can see that it was declined and can invite someone else. If
        you change your mind, ask for a new invitation.
      </p>
      <div className="k-row">
        <LinkButton href="/collections" variant="secondary">
          Go to your collections
        </LinkButton>
      </div>
    </Card>
  );
}

const PENDING_KEY = 'keo.pendingInvite';

/**
 * The recipient's invitation. The token lives in the URL fragment, so it never reaches a server
 * log or another site; it is sent only in a POST body, and the explicit buttons decide.
 */
export function RecipientInvitation({ signedIn }: { signedIn: boolean }) {
  const [token, setToken] = useState<string | null>(null);
  const [v, setV] = useState<InvitationView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState<'bind' | 'decline' | null>(null);
  const [declined, setDeclined] = useState(false);
  useEffect(() => {
    const fromHash = window.location.hash.slice(1);
    const t = /^[A-Za-z0-9_-]{43}$/.test(fromHash)
      ? fromHash
      : window.sessionStorage.getItem(PENDING_KEY);
    if (fromHash) history.replaceState(null, '', '/invite'); // keep the secret out of history
    if (!t || !/^[A-Za-z0-9_-]{43}$/.test(t)) {
      setError('This invitation link is not complete. Ask the organizer to send it again.');
      return;
    }
    setToken(t);
    if (!signedIn) {
      window.sessionStorage.setItem(PENDING_KEY, t);
      return;
    }
    // Kept in this tab until the person decides, so a reload or a detour does not lose it.
    window.sessionStorage.setItem(PENDING_KEY, t);
    api<InvitationView>('/api/recipient-invitations', {
      method: 'POST',
      body: { token: t, decision: 'view' },
    })
      .then((view) => {
        if (view.status !== 'open') window.sessionStorage.removeItem(PENDING_KEY);
        setV(view);
      })
      .catch((e) => setError(message(e, 'This invitation could not be opened.')));
  }, [signedIn]);

  if (error)
    return (
      <Card>
        <StatePanel kind="error" title="This invitation could not be opened" headingLevel="h1">
          {error}
        </StatePanel>
      </Card>
    );
  if (!token) return <LoadingCard label="Opening your invitation" />;
  if (!signedIn)
    return (
      <Card className="k-stack">
        <h1>You have been invited to receive a collection</h1>
        <p>
          Sign in or create a Keo account with a passkey to see the details. You will come back
          here.
        </p>
        <div className="k-row">
          <LinkButton href="/sign-in?next=/invite">Continue</LinkButton>
        </div>
      </Card>
    );
  if (!v) return <LoadingCard label="Opening your invitation" />;
  if (declined) return <DeclinedInvitation title={v.title} organizer={v.organizer} />;
  if (v.youAreOrganizer)
    return (
      <InvitationState title="This is your own invitation">
        Send the link to the person who will receive the money instead.
      </InvitationState>
    );
  if (v.boundToYou && v.collectionId)
    return (
      <InvitationState
        title="You are the invited recipient"
        action={
          <LinkButton href={`/collections/${v.collectionId}`}>Open the collection</LinkButton>
        }
      >
        Next, review the terms and accept with your passkey.
      </InvitationState>
    );
  if (v.status !== 'open')
    return (
      <InvitationState title="This invitation cannot be used">
        {v.status === 'expired'
          ? 'It has expired. Ask the organizer for a new one.'
          : v.status === 'declined'
            ? 'It was declined.'
            : 'It was already used or withdrawn. Ask the organizer if you expected it.'}
      </InvitationState>
    );
  const t = v.terms!;
  const respond = async (decision: 'bind' | 'decline') => {
    setBusy(decision);
    setFailed(null);
    try {
      const r = await api<{ collectionId: string }>('/api/recipient-invitations', {
        method: 'POST',
        body: { token, decision },
      });
      window.sessionStorage.removeItem(PENDING_KEY);
      if (decision === 'bind') window.location.assign(`/collections/${r.collectionId}`);
      else setDeclined(true); // say so here: a silent move to the list looked like nothing happened
    } catch (e) {
      setFailed(message(e, 'That did not work. Try again.'));
      setBusy(null);
    }
  };
  return (
    <Card className="k-stack">
      <h1>{v.title}</h1>
      <p>
        {v.organizer} is asking people to contribute, and wants the money to go to you. If you
        accept, everything collected can only ever be sent to your Keo test wallet.
      </p>
      <SummaryList
        items={[
          { term: 'Type', detail: TYPE_COPY[t.type as CollectionType]?.name ?? t.type },
          amountRow(t.type, t.amountBase, t.estimate),
          { term: 'Goal (information only)', detail: goalText(t.goalBase) },
          { term: 'Closes', detail: closesAt(t.deadlineUnix) },
          {
            term: 'Accept before',
            detail: (
              <>
                {closesAt(Date.parse(v.expiresAt) / 1000)}
                {Date.parse(v.expiresAt) === t.deadlineUnix * 1000 && (
                  <span className="k-summary__sub">when the collection closes</span>
                )}
              </>
            ),
          },
        ]}
      />
      <p className="k-muted">
        Joining does not accept anything yet. You will review the exact terms and approve with your
        passkey as a separate step. The name shown is what the organizer chose; Keo does not verify
        real-world identity.
      </p>
      <div className="k-row">
        <Button loading={busy === 'bind'} onClick={() => void respond('bind')}>
          Join as recipient
        </Button>
        <Button
          variant="ghost"
          loading={busy === 'decline'}
          onClick={() => void respond('decline')}
        >
          Decline
        </Button>
      </div>
      {failed && (
        <Notice tone="danger" live>
          {failed}
        </Notice>
      )}
    </Card>
  );
}
