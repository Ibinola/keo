'use client';
// Sending the collected money to the recipient (release, D04). The pot pays its whole balance to
// the recipient fixed at activation; nobody chooses a destination. The server re-reads the pot,
// the balance, the payout count and the deadline before preparing and again before signing.
import { useRef, useState } from 'react';
import { startAuthentication } from '@simplewebauthn/browser';
import { formatDecimal } from '@keo/shared';
import { api, ApiError } from '../../lib/api';
import type { ActionLock } from '../../lib/action-lock';
import type { Tone } from '../../lib/present';
import { Button } from '../ui/Button';
import { Card, Notice, StatusBadge, SummaryList } from '../ui/Display';
import { Disclosure } from '../ui/Keo';

const EXPLORER = 'https://stellar.expert/explorer/testnet';
const usdc = (base: string) => `${formatDecimal(BigInt(base), 7, 2)} test USDC`;
const short = (s: string) => (s.length > 16 ? `${s.slice(0, 6)}…${s.slice(-6)}` : s);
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
  'after-deadline': 'The closing date has passed, so anyone in the collection can send the money.',
  'late-funds':
    'The money was sent once already. Anyone in the collection can send what arrived since.',
  'organizer-only-before-deadline':
    'Before the closing date, only the organizer can send the money. After it, anyone in the collection can.',
  'nothing-to-release': 'There is nothing in the collection to send right now.',
};

const REQUEST: Record<ReleaseViewData['requests'][number]['state'], { tone: Tone; label: string }> =
  {
    awaiting_approval: { tone: 'info', label: 'Waiting for your approval' },
    sent: { tone: 'info', label: 'Sent, waiting for the network' },
    uncertain: { tone: 'warning', label: 'Checking whether it went through' },
    done: { tone: 'success', label: 'Sent to the recipient' },
    failed: { tone: 'danger', label: 'Did not go through' },
    not_sent: { tone: 'neutral', label: 'Not sent' },
  };

const newKey = () => {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
};

export function ReleasePanel({
  path,
  release,
  onView,
  busy,
  run,
  recipient,
}: {
  path: string;
  /** The recipient account from the latest pot check, when known. */
  recipient?: string | null;
  release: ReleaseViewData;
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
    if (p) setPrep(p);
    else key.current = null;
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
        key.current = null;
        await onView(v);
      } catch (e) {
        const cancelled = e instanceof Error && e.name === 'NotAllowedError';
        setError(
          cancelled
            ? 'The passkey approval was cancelled. Nothing was signed or sent.'
            : e instanceof ApiError
              ? e.message
              : 'The money was not sent.',
        );
        if (!cancelled) {
          setPrep(null);
          key.current = null;
        }
        await onView(null);
      }
    });

  const cancel = async () => {
    if (!prep) return;
    const v = await post('release-cancel', { action: 'release-cancel', requestId: prep.requestId });
    setPrep(null);
    key.current = null;
    await onView(v);
  };

  const refresh = async () => onView(await post('release-refresh', { action: 'release-refresh' }));

  const sent = r.payouts.reduce((a, p) => a + BigInt(p.amountBase), 0n);
  const canTry = r.decision?.allowed === true && !pending && !r.othersInFlight;
  return (
    <Card className="k-stack">
      <h2>Send to the recipient</h2>
      <p>
        Keo sends everything in the collection to the recipient agreed when it opened. Nobody can
        choose another account.
      </p>
      <SummaryList
        items={[
          {
            term: 'Who receives it',
            detail: recipient
              ? `The recipient who accepted this collection (account ${short(recipient)})`
              : 'The recipient who accepted this collection',
          },
          ...(r.balanceBase !== null
            ? [
                {
                  term: 'Received in total',
                  detail: usdc((BigInt(r.balanceBase) + sent).toString()),
                },
                { term: 'Already sent to the recipient', detail: usdc(sent.toString()) },
                { term: 'In the collection now', detail: usdc(r.balanceBase) },
              ]
            : sent > 0n
              ? [{ term: 'Already sent to the recipient', detail: usdc(sent.toString()) }]
              : []),
        ]}
      />
      {r.decision ? (
        <p className="k-small">{WHY[r.decision.reason]}</p>
      ) : (
        <p className="k-small k-muted">
          Use &ldquo;Check now&rdquo; above to see what can be sent.
        </p>
      )}

      <p className="k-small k-muted">
        Money that arrives after a transfer stays in the collection until someone sends it. It can
        only ever go to the same recipient.
      </p>
      {r.othersInFlight && (
        <Notice tone="info">
          Someone in this collection is sending the money right now. Use &ldquo;Check now&rdquo;
          above in a moment to see the result.
        </Notice>
      )}

      {canTry && !prep && (
        <Button
          onClick={review}
          loading={busy === 'release-review'}
          loadingLabel="Preparing"
          disabled={blocked('release-review')}
        >
          Review sending
        </Button>
      )}

      {prep && (
        <Card className="k-stack">
          <h3>Check before you approve</h3>
          <SummaryList
            items={[
              { term: 'Sends now', detail: `${usdc(prep.review.amountBase)} (the whole balance)` },
              { term: 'To (recipient account)', detail: short(prep.review.recipient) },
              { term: 'Why you can', detail: WHY[prep.review.reason] },
              { term: 'Fees', detail: 'Paid by Keo on the test network' },
            ]}
          />
          <Notice tone="info">
            The collection always sends its whole balance at the moment the network processes this.
            If someone pays in while it is being processed, that payment is sent too, so the final
            amount can be higher than shown here. Your receipt shows the exact amount sent. If the
            balance changes before you approve, Keo asks you to review again.
          </Notice>
          <Notice tone="warning">
            This cannot be undone. If more money arrives later, it can be sent the same way.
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
        </Card>
      )}

      {error && (
        <p className="k-field__error" role="alert">
          {error}
        </p>
      )}

      {r.requests.length > 0 && (
        <ul className="k-stack k-plain-list" aria-label="Your sending requests">
          {r.requests
            .filter((q, i) => q.state !== 'not_sent' || i === 0)
            .slice(0, 3)
            .map((q) => (
              <li key={q.requestId} className="k-row k-between">
                <span>
                  {usdc(q.amountBase)} <span className="k-small k-muted">reviewed</span>
                </span>
                <StatusBadge tone={REQUEST[q.state].tone}>{REQUEST[q.state].label}</StatusBadge>
              </li>
            ))}
        </ul>
      )}
      {pending && (
        <Button
          variant="ghost"
          onClick={refresh}
          loading={busy === 'release-refresh'}
          disabled={blocked('release-refresh')}
        >
          Check sending status
        </Button>
      )}

      {r.payouts.length > 0 && (
        <div className="k-stack">
          <h3>Sent to the recipient</h3>
          <ul className="k-stack k-plain-list">
            {r.payouts.map((p) => {
              // The receipt is the confirmed on-chain amount; a request of yours with the same
              // hash keeps the amount you reviewed, shown only when the two differ.
              const reviewed = r.requests.find((q) => q.txHash === p.txHash)?.amountBase;
              return (
                <li key={p.txHash} className="k-stack">
                  <div className="k-row k-between">
                    <span>
                      <strong>{usdc(p.amountBase)}</strong>{' '}
                      <span className="k-small k-muted">confirmed sent</span>
                    </span>
                    <span className="k-small k-muted">{when(p.closedAt)}</span>
                  </div>
                  {reviewed !== undefined && reviewed !== p.amountBase && (
                    <p className="k-small k-muted">
                      You reviewed {usdc(reviewed)}; more arrived before the network processed it,
                      and the whole balance was sent.
                    </p>
                  )}
                  <a
                    href={`${EXPLORER}/tx/${p.txHash}`}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="k-small k-num"
                  >
                    View on Stellar Expert ({short(p.txHash)})
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Card>
  );
}
