'use client';
// Sending the collected money to the recipient (release, D04). The pot pays its whole balance to
// the recipient fixed at activation; nobody chooses a destination. The server re-reads the pot,
// the balance, the payout count and the deadline before preparing and again before signing.
import { useRef, useState } from 'react';
import { startAuthentication } from '@simplewebauthn/browser';
import { api, ApiError } from '../../lib/api';
import { busyText, type ActionLock } from '../../lib/action-lock';
import { settle } from '../../lib/draft';
import { approvalFailure } from '../../lib/outcome';
import type { Tone } from '../../lib/present';
import { Button } from '../ui/Button';
import { Card, Notice, StatusBadge, SummaryList } from '../ui/Display';
import { ReviewSheet } from './ReviewSheet';
import { Disclosure } from '../ui/Keo';
import { ReviewWallet, TxLink } from '../ui/Proof';
import { WalletNeeded } from '../chain/WalletSetup';

const usdc = (base: string) => settle(BigInt(base));
const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '';

type Reason =
  | 'organizer-before-deadline'
  | 'after-deadline'
  | 'late-funds'
  | 'organizer-only-before-deadline'
  | 'nothing-to-release';

export interface ReleaseViewData {
  role: 'organizer' | 'other';
  deadlineUnix: number;
  deadlinePassed: boolean;
  payouts: { txHash: string; ledger: number; closedAt: string | null; amountBase: string }[];
  balanceBase: string | null;
  decision: { allowed: boolean; reason: Reason } | null;
  requests: {
    requestId: string;
    state: 'awaiting_approval' | 'sent' | 'uncertain' | 'done' | 'failed' | 'not_sent';
    amountBase: string;
    txHash: string | null;
    createdAt: string;
  }[];
  /** Another person's release may still reach the network. */
  othersInFlight?: boolean;
}

interface Prepared {
  requestId: string;
  challenge: string;
  credentialId: string;
  rpId: string;
  review: {
    amountBase: string;
    pot: string;
    recipient: string;
    caller: string;
    reason: 'organizer-before-deadline' | 'after-deadline' | 'late-funds';
    asset: string;
  };
}

const WHY: Record<Reason, string> = {
  'organizer-before-deadline': 'As the organizer, you can send the money before the closing date.',
  'after-deadline':
    'The closing date has passed. Anyone can now send the balance to the original recipient.',
  'late-funds':
    'After the first payout, anyone can send later contributions so the group does not have to wait for the organizer. Only the original recipient can receive them.',
  'organizer-only-before-deadline':
    'Before the closing date, only the organizer can send the money. After it, anyone in the collection can.',
  'nothing-to-release': 'There is nothing in the collection to send right now.',
};

/** The same reasons, said to the recipient (F12). */
const WHY_YOU: Partial<Record<Reason, string>> = {
  'after-deadline':
    'The closing date has passed. Anyone can now send the balance, and only you can receive it.',
  'late-funds':
    'After the first payout, anyone can send later contributions. Only you can receive them.',
};
const whyText = (reason: Reason, youReceive: boolean) =>
  (youReceive ? WHY_YOU[reason] : undefined) ?? WHY[reason];

const REQUEST: Record<ReleaseViewData['requests'][number]['state'], { tone: Tone; label: string }> =
  {
    awaiting_approval: { tone: 'info', label: 'Waiting for your approval' },
    sent: { tone: 'info', label: 'Sent, waiting for the network' },
    uncertain: { tone: 'warning', label: 'Checking whether it went through' },
    done: { tone: 'success', label: 'Went through' },
    failed: { tone: 'danger', label: 'Did not go through' },
    not_sent: { tone: 'neutral', label: 'Not sent' },
  };

const newKey = () => {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
};

/**
 * This person's sending requests that still say something. One that became a confirmed payout is
 * already listed below with its time and receipt; showing it twice read as two payouts (F02).
 */
export function openRequests(
  r: Pick<ReleaseViewData, 'payouts' | 'requests'>,
  reviewId?: string,
): ReleaseViewData['requests'] {
  const paidOut = new Set(r.payouts.map((p) => p.txHash));
  return r.requests
    .filter((q, i) => q.state !== 'not_sent' || i === 0)
    .filter((q) => q.state !== 'awaiting_approval' || q.requestId === reviewId)
    .filter((q) => !(q.state === 'done' && q.txHash !== null && paidOut.has(q.txHash)))
    .slice(0, 3);
}

export function ReleasePanel({
  path,
  release,
  onView,
  busy,
  run,
  recipient,
  recipientName,
  youReceive = false,
  unsure,
  onSent,
  onReviewed,
  onReviewChange,
  walletReady = true,
}: {
  path: string;
  /** This account has a wallet: the network needs one to call the collection. */
  walletReady?: boolean;
  /** The recipient account from the latest pot check, when known. */
  recipient?: string | null;
  recipientName?: string | null;
  /** The signed-in person is the recipient, so the words speak to them (F12). */
  youReceive?: boolean;
  release: ReleaseViewData;
  /** An approval of this panel whose answer never came back (held by the payments panel). */
  unsure: { checked: boolean } | null;
  /** An approval left the browser. The request id is given only when its result is unknown. */
  onSent: (unknownRequestId: string | null) => void;
  /** A fresh review replaced the unanswered one. */
  onReviewed: () => void;
  onReviewChange?: (open: boolean) => void;
  /** The payments panel's shared lock: one request at a time across both panels. */
  busy: string | null;
  run: ActionLock['run'];
  /** Called with the server's fresh view after an action (or null to reload). */
  onView: (v: unknown | null) => void | Promise<void>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [prep, setPrep] = useState<Prepared | null>(null);
  const key = useRef<string | null>(null);
  const r = release;
  const pending = r.requests.some((q) => q.state === 'sent' || q.state === 'uncertain');

  const blocked = (label: string) => busy !== null && busy !== label;
  const post = async (label: string, body: Record<string, unknown>) => {
    const r = await run(label, async () => {
      setError(null);
      try {
        return await api<unknown>(path, { method: 'POST', body });
      } catch (e) {
        setError(e instanceof ApiError ? e.message : 'That did not work. Try again.');
        return null;
      }
    });
    return r.ran ? r.value : null;
  };

  const review = async () => {
    key.current ??= newKey();
    const p = (await post('release-review', {
      action: 'release-prepare',
      idempotencyKey: key.current,
    })) as Prepared | null;
    if (p) {
      setPrep(p);
      onReviewChange?.(true);
      onReviewed();
    } else key.current = null;
  };

  const approve = () =>
    run('release-approve', async () => {
      if (!prep) return;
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
        const v = await api<unknown>(path, {
          method: 'POST',
          body: { action: 'release-approve', requestId: prep.requestId, response },
        });
        setPrep(null);
        onReviewChange?.(false);
        key.current = null;
        onSent(null);
        await onView(v);
      } catch (e) {
        const f = approvalFailure(e, { refused: 'The money was not sent.', unknown: '' });
        if (f.kind === 'unknown') {
          // No answer after the approval left: keep the key so a new review resumes this request.
          onSent(prep.requestId);
          setPrep(null);
          onReviewChange?.(false);
          return;
        }
        setError(f.text);
        if (f.kind === 'refused') {
          setPrep(null);
          onReviewChange?.(false);
          key.current = null;
        }
        await onView(null);
      }
    });

  const cancel = async () => {
    if (!prep) return;
    const v = await post('release-cancel', { action: 'release-cancel', requestId: prep.requestId });
    setPrep(null);
    onReviewChange?.(false);
    key.current = null;
    await onView(v);
  };

  const refresh = async () => onView(await post('release-refresh', { action: 'release-refresh' }));

  const sent = r.payouts.reduce((a, p) => a + BigInt(p.amountBase), 0n);
  const canTry = r.decision?.allowed === true && !pending && !r.othersInFlight && !unsure;
  const history = openRequests(r, prep?.requestId);
  const who = youReceive ? 'you' : (recipientName ?? 'the recipient who accepted this collection');
  const walletName = youReceive ? 'You' : recipientName;
  const sentTitle = youReceive ? 'Sent to you' : 'Sent to the recipient';
  return (
    <Card className="k-stack">
      <h2>{youReceive ? 'Send to your wallet' : 'Send to the recipient'}</h2>
      <p>
        Only {who} can receive this money.{' '}
        {youReceive ? 'That cannot change.' : 'The recipient is fixed.'}
      </p>
      <SummaryList
        items={[
          {
            term: 'Recipient',
            detail: recipient ? (
              <ReviewWallet name={walletName} address={recipient} />
            ) : youReceive ? (
              'You'
            ) : (
              who
            ),
          },
          ...(r.balanceBase !== null
            ? [
                {
                  term: 'Received in total',
                  detail: usdc((BigInt(r.balanceBase) + sent).toString()),
                },
                {
                  term: youReceive ? 'Already sent to you' : 'Already sent to the recipient',
                  detail: usdc(sent.toString()),
                },
                { term: 'In the collection now', detail: usdc(r.balanceBase), emphasis: true },
              ]
            : sent > 0n
              ? [
                  {
                    term: youReceive ? 'Already sent to you' : 'Already sent to the recipient',
                    detail: usdc(sent.toString()),
                  },
                ]
              : []),
        ]}
      />
      {canTry && !walletReady && (
        <WalletNeeded title="Sending needs your test wallet">
          The network accepts this only from a wallet that already exists. The money stays safely in
          the collection until someone sends it.
        </WalletNeeded>
      )}
      {canTry && walletReady && !prep && (
        <Button
          block
          className="k-quick-send"
          onClick={review}
          loading={busy === 'release-review'}
          loadingLabel="Preparing"
          disabled={blocked('release-review')}
        >
          Review sending
          {r.balanceBase !== null && (
            <span className="k-quick-amount"> · {usdc(r.balanceBase)}</span>
          )}
        </Button>
      )}

      {r.decision ? (
        <p className="k-small">{whyText(r.decision.reason, youReceive)}</p>
      ) : (
        <p className="k-small k-muted">The available balance will appear after verification.</p>
      )}

      <p className="k-small k-muted">
        Money that arrives later stays in the collection until someone sends it to{' '}
        {youReceive ? 'you' : 'the same recipient'}.
      </p>
      {r.othersInFlight && (
        <Notice tone="info">
          Someone in this collection is sending the money right now. Refresh the collection in a
          moment to see the result.
        </Notice>
      )}

      {unsure && (
        <Notice
          tone="warning"
          live
          title={unsure.checked ? 'Your approval did not arrive' : 'Checking payout status'}
          action={
            <div className="k-row">
              {unsure.checked && (
                <Button
                  variant="secondary"
                  onClick={review}
                  loading={busy === 'release-review'}
                  disabled={blocked('release-review')}
                >
                  Review sending again
                </Button>
              )}
              <Button
                variant={unsure.checked ? 'ghost' : 'secondary'}
                onClick={refresh}
                loading={busy === 'release-refresh'}
                loadingLabel="Checking"
                disabled={blocked('release-refresh')}
              >
                Check sending status
              </Button>
            </div>
          }
        >
          {unsure.checked
            ? 'Keo has no record of approval yet. Review the same payout to try again. If the original approval arrives late, Keo sends the payout only once.'
            : 'The money may already be on its way to the recipient. Do not start again. Keo checks what happened as soon as you are back online.'}
        </Notice>
      )}

      {prep && (
        <ReviewSheet cancel={cancel} busy={busy !== null}>
          {busy && <p role="status">{busyText(busy)}</p>}
          {error && (
            <Notice tone="danger" live>
              {error}
            </Notice>
          )}
          <SummaryList
            items={[
              {
                term: 'Sends now',
                detail: (
                  <>
                    {usdc(prep.review.amountBase)}
                    <span className="k-summary__sub">the whole balance</span>
                  </>
                ),
                emphasis: true,
              },
              {
                term: 'To',
                detail: <ReviewWallet name={walletName} address={prep.review.recipient} />,
              },
              {
                term: 'Why you can',
                detail: whyText(prep.review.reason, youReceive),
                stacked: true,
              },
              { term: 'Fees', detail: 'Paid by Keo on the test network' },
            ]}
          />
          <Notice tone="warning" title="This cannot be undone">
            If someone pays in while the network is processing this, that payment is sent too, so
            the final amount can be higher. Your receipt shows the exact amount.
          </Notice>
          <Disclosure summary="Technical details">
            <SummaryList
              items={[
                { term: 'Call', detail: 'release(caller) on the collection account' },
                { term: 'Collection account', detail: prep.review.pot },
                { term: 'Recipient', detail: prep.review.recipient },
                { term: 'Caller (your wallet)', detail: prep.review.caller },
                { term: 'Asset', detail: prep.review.asset },
                { term: 'Exact amount (base units)', detail: prep.review.amountBase },
              ]}
            />
          </Disclosure>
          <div className="k-row">
            <Button
              onClick={approve}
              loading={busy === 'release-approve'}
              loadingLabel="Approving"
              disabled={blocked('release-approve')}
            >
              Approve with passkey
            </Button>
            <Button
              variant="ghost"
              onClick={cancel}
              loading={busy === 'release-cancel'}
              disabled={blocked('release-cancel')}
            >
              Cancel
            </Button>
          </div>
        </ReviewSheet>
      )}

      {!prep && error && (
        <Notice tone="danger" live>
          {error}
        </Notice>
      )}

      {history.length > 0 && (
        <ul className="k-stack k-plain-list" aria-label="Your sending requests">
          {history.map((q) => (
            <li key={q.requestId} className="k-row k-between">
              <span>
                {usdc(q.amountBase)}{' '}
                <span className="k-small k-muted">reviewed {when(q.createdAt)}</span>
              </span>
              <StatusBadge tone={REQUEST[q.state].tone}>{REQUEST[q.state].label}</StatusBadge>
            </li>
          ))}
        </ul>
      )}
      {pending && (
        <Button
          variant="secondary"
          onClick={refresh}
          loading={busy === 'release-refresh'}
          loadingLabel="Checking"
          disabled={blocked('release-refresh')}
        >
          Check sending status
        </Button>
      )}

      {r.payouts.length > 0 && (
        <div className="k-stack">
          <h3>{sentTitle}</h3>
          <ul className="k-plain-list k-divided">
            {r.payouts.map((p, i) => {
              // The receipt is the confirmed on-chain amount; a request of yours with the same
              // hash keeps the amount you reviewed, shown only when the two differ.
              const reviewed = r.requests.find((q) => q.txHash === p.txHash)?.amountBase;
              return (
                <li key={p.txHash} className="k-stack k-tight">
                  <div className="k-row k-between">
                    <span>
                      <strong>{usdc(p.amountBase)}</strong>{' '}
                      <span className="k-small k-muted">payout {r.payouts.length - i}</span>
                    </span>
                    <span className="k-small k-muted">{when(p.closedAt)}</span>
                  </div>
                  {reviewed !== undefined && reviewed !== p.amountBase && (
                    <p className="k-small k-muted">
                      You reviewed {usdc(reviewed)}; more arrived before the network processed it,
                      and the whole balance was sent.
                    </p>
                  )}
                  <TxLink hash={p.txHash} />
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Card>
  );
}
