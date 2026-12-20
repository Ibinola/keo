'use client';
// Live guided payments for an active collection (Prompt 16). Every step is an explicit button; the
// server re-checks the pot, the index, the rules and the balance before preparing and again before
// sending. Nothing here is simulated: a state is shown only as the server reports it.
import { useCallback, useEffect, useRef, useState } from 'react';
import { busyText, createActionLock, type ActionLock } from '../../lib/action-lock';
import { useRouter } from 'next/navigation';
import { startAuthentication } from '@simplewebauthn/browser';
import {
  DEMO_RATE_LABEL,
  DISPLAY_CURRENCIES,
  formatDecimal,
  isDisplayCurrency,
  parseMoneyInput,
  type CollectionType,
  type DisplayCurrency,
} from '@keo/shared';
import { api, ApiError } from '../../lib/api';
import { estimateIn } from '../../lib/draft';
import type { Tone } from '../../lib/present';
import { Button } from '../ui/Button';
import { Card, Notice, StatusBadge, SummaryList } from '../ui/Display';
import { SelectField, TextField } from '../ui/Field';
import { Disclosure } from '../ui/Keo';
import { ReleasePanel, type ReleaseViewData } from './ReleasePanel';

const EXPLORER = 'https://stellar.expert/explorer/testnet';
const DECIMALS = 7;
const usdc = (base: string | bigint) => `${formatDecimal(BigInt(base), DECIMALS, 2)} test USDC`;
const short = (s: string) => (s.length > 16 ? `${s.slice(0, 6)}…${s.slice(-6)}` : s);
const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('en-GB', {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : 'Not yet';

type PaymentState =
  | 'awaiting_approval'
  | 'submitted'
  | 'uncertain'
  | 'failed'
  | 'not_sent'
  | 'confirmed_awaiting_indexing'
  | 'credited'
  | 'unmatched';

interface Attempt {
  id: string;
  requestId: string;
  state: PaymentState;
  amountBase: string;
  txHash: string | null;
  createdAt: string;
  creditedAt: string | null;
  secondsToCredit: number | null;
}

interface Receipt {
  eventId: string;
  txHash: string;
  ledger: number;
  closedAt: string | null;
  amountBase: string;
  memberNumber: string | null;
  guided: boolean;
}

interface View {
  configured: true;
  verification: {
    status: 'verified' | 'stale' | 'mismatch' | 'unavailable' | 'unchecked';
    checkedAt: string | null;
    reason: string | null;
    proof: Record<string, unknown> | null;
  };
  reconciliation: {
    outcome: 'reconciled' | 'lag' | 'mismatch' | 'unavailable' | 'history_gap';
    checkedAt: string;
    onChainBalanceBase: string | null;
    projectedBase: string | null;
    balanceLedger: number | null;
    coveredLedger: number | null;
  } | null;
  index: { coveredLedger: number | null; historyGap: boolean; startLedger: number | null } | null;
  open: boolean;
  member: { memberNumber: string; destination: string | null; paidBase: string } | null;
  bounds: { minBase: string; maxBase: string | null; allowed: boolean } | null;
  attempts: Attempt[];
  receipts: Receipt[];
  exceptions: {
    unknownMembers: { memberNumber: string; payments: number; totalBase: string }[];
    unassigned: { payments: number; totalBase: string };
    foreignAssets: { contractId: string; asset: string; payments: number; rawAmount: string }[];
  } | null;
  release?: ReleaseViewData;
}

interface Prepared {
  requestId: string;
  challenge: string;
  credentialId: string;
  rpId: string;
  review: {
    amountBase: string;
    asset: string;
    pot: string;
    recipient: string;
    destination: string;
    memberNumber: string;
    payer: string;
  };
}

const CHECK: Record<View['verification']['status'], { tone: Tone; label: string; text: string }> = {
  verified: {
    tone: 'success',
    label: 'Checked',
    text: 'This collection’s Stellar account matches the agreed terms and recipient.',
  },
  stale: {
    tone: 'warning',
    label: 'Check again',
    text: 'The last check is more than 10 minutes old. Keo checks again before any payment.',
  },
  mismatch: {
    tone: 'danger',
    label: 'Does not match',
    text: 'The Stellar account does not match the agreed terms. Payments from Keo are turned off.',
  },
  unavailable: {
    tone: 'warning',
    label: 'Could not check',
    text: 'The Stellar test network could not be reached. Payments are paused; you can still view.',
  },
  unchecked: {
    tone: 'neutral',
    label: 'Not checked yet',
    text: 'Keo has not checked this collection on the Stellar test network yet.',
  },
};

const RECONCILE: Record<NonNullable<View['reconciliation']>['outcome'], string> = {
  reconciled: 'Every payment Keo has counted matches the balance on the network.',
  lag: 'Keo is still catching up with the latest payments. Try again in a few seconds.',
  mismatch:
    'The balance on the network differs from the payments Keo has counted. Payments are paused while this is looked at.',
  unavailable: 'The balance could not be read just now. Payments are paused.',
  history_gap:
    'Some early payment history is no longer available from the network. Totals may be incomplete, so payments are paused.',
};

const PAYMENT: Record<PaymentState, { tone: Tone; label: string }> = {
  awaiting_approval: { tone: 'info', label: 'Waiting for your approval' },
  submitted: { tone: 'info', label: 'Sent, waiting for the network' },
  uncertain: { tone: 'warning', label: 'Checking whether it went through' },
  failed: { tone: 'danger', label: 'Did not go through' },
  not_sent: { tone: 'neutral', label: 'Not sent' },
  confirmed_awaiting_indexing: { tone: 'info', label: 'Confirmed, being counted' },
  credited: { tone: 'success', label: 'Counted' },
  unmatched: { tone: 'warning', label: 'Confirmed, not matched to you' },
};
/**
 * Cancelled attempts ("Not sent") only matter while they are the latest thing that happened;
 * once a later attempt exists they are history. Newest first, at most five.
 */
export function visibleAttempts<T extends { state: PaymentState }>(attempts: T[]): T[] {
  return attempts.filter((a, i) => a.state !== 'not_sent' || i === 0).slice(0, 5);
}
const PENDING: PaymentState[] = ['submitted', 'uncertain', 'confirmed_awaiting_indexing'];

function boundsText(type: CollectionType, b: NonNullable<View['bounds']>, paid: bigint): string {
  if (!b.allowed)
    return type === 'fixed'
      ? 'You have paid the full amount. Nothing more is needed.'
      : 'Payments are not possible right now.';
  if (type === 'fixed') return `Amount to pay: ${usdc(b.minBase)}.`;
  if (type === 'minimum')
    return paid === 0n
      ? `Pay at least ${usdc(b.minBase)}. You can add more later.`
      : `Optional top-up, from ${usdc(b.minBase)}.`;
  return `Any amount you choose, from ${usdc(b.minBase)}.`;
}

// 32 hex characters; the server adds its own namespace.
const newKey = () => crypto.randomUUID().replaceAll('-', '');

export function LivePayments({
  collectionId,
  type,
  title,
}: {
  collectionId: string;
  type: CollectionType;
  title: string;
}) {
  const [view, setView] = useState<View | { configured: false } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<DisplayCurrency>('NGN');
  const [prep, setPrep] = useState<Prepared | null>(null);
  const [lastSentAt, setLastSentAt] = useState<number | null>(null);
  // One idempotency key per amount: repeating "Review" for the same amount resumes the same payment.
  const key = useRef<{ amount: string; key: string } | null>(null);
  const path = `/api/collections/${collectionId}/contributions`;
  const router = useRouter();
  const seenReceipts = useRef<number | null>(null);
  // One lock for this panel and the release panel inside it: no two requests at once.
  const lockRef = useRef<ActionLock | null>(null);
  lockRef.current ??= createActionLock(setBusy);
  const lock = lockRef.current;
  /** True when another action holds the lock: that button is disabled, not silently ignored. */
  const blocked = (label: string) => busy !== null && busy !== label;

  const load = useCallback(async () => {
    try {
      setView(await api<View | { configured: false }>(path));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not load payments.');
    }
  }, [path]);
  useEffect(() => {
    void load();
  }, [load]);

  const act = async (label: string, body: Record<string, unknown>) => {
    const r = await lock.run(label, async () => {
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

  const v = view && view.configured ? view : null;
  const shownAttempts = v ? visibleAttempts(v.attempts) : [];
  // The totals above this panel are rendered by the server: refresh them when a receipt appears.
  const receiptCount = v ? v.receipts.length + (v.release?.payouts.length ?? 0) : null;
  useEffect(() => {
    if (receiptCount === null) return;
    if (seenReceipts.current !== null && receiptCount > seenReceipts.current) router.refresh();
    seenReceipts.current = receiptCount;
  }, [receiptCount, router]);
  const pending = v?.attempts.some((a) => PENDING.includes(a.state)) ?? false;

  // After sending, ask the server to read the network (guarded POST) every 3 s for up to 60 s.
  // The check takes the shared lock, so it never overlaps a click; it waits while one runs.
  useEffect(() => {
    if (!pending || lastSentAt === null || busy !== null) return;
    if (Date.now() - lastSentAt > 60_000) return;
    const t = setTimeout(() => {
      void lock.run('sync', async () => {
        try {
          setView(await api<View>(path, { method: 'POST', body: { action: 'refresh' } }));
        } catch {
          /* a throttled or failed refresh leaves the last known state on screen */
        }
      });
    }, 3_000);
    return () => clearTimeout(t);
  }, [pending, lastSentAt, path, view, busy, lock]);

  if (!view) return <p className="k-muted">Loading payments…</p>;
  if (!v)
    return (
      <Notice tone="neutral" title="Payments">
        This server is not connected to the Stellar test network, so payments are not available.
      </Notice>
    );

  const check = CHECK[v.verification.status];
  const paid = BigInt(v.member?.paidBase ?? '0');
  let parsed: bigint | null = null;
  let amountProblem: string | null = null;
  if (amount.trim()) {
    try {
      parsed = parseMoneyInput(amount, DECIMALS);
    } catch {
      amountProblem = 'Enter an amount like 5 or 5.25 (up to 7 decimal places).';
    }
  }
  if (parsed !== null && v.bounds) {
    if (parsed < BigInt(v.bounds.minBase))
      amountProblem = `The smallest amount is ${usdc(v.bounds.minBase)}.`;
    else if (v.bounds.maxBase && parsed > BigInt(v.bounds.maxBase))
      amountProblem = `The largest amount is ${usdc(v.bounds.maxBase)}.`;
  }

  const review = async () => {
    const value = type === 'fixed' && v.bounds ? v.bounds.minBase : parsed?.toString();
    if (!value) return;
    if (key.current?.amount !== value) key.current = { amount: value, key: newKey() };
    const r = (await act('review', {
      action: 'prepare',
      amountBase: value,
      idempotencyKey: key.current.key,
    })) as Prepared | null;
    if (r) setPrep(r);
    await load();
  };

  const approve = () =>
    lock.run('approve', async () => {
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
        await api(path, {
          method: 'POST',
          body: { action: 'approve', requestId: prep.requestId, response },
        });
        setPrep(null);
        key.current = null;
        setAmount('');
        setLastSentAt(Date.now());
      } catch (e) {
        const cancelled = e instanceof Error && e.name === 'NotAllowedError';
        setError(
          cancelled
            ? 'The passkey approval was cancelled. Nothing was signed or sent.'
            : e instanceof ApiError
              ? e.message
              : 'The payment was not approved.',
        );
        if (!cancelled) setPrep(null);
      }
      await load();
    });

  const cancel = async () => {
    if (!prep) return;
    const r = (await act('cancel', { action: 'cancel', requestId: prep.requestId })) as View | null;
    setPrep(null);
    key.current = null;
    if (r) setView(r);
    else await load();
  };

  const recheck = async () => {
    const r = (await act('check', { action: 'check' })) as View | null;
    if (r) setView(r);
    else await load();
  };

  const estimate = (base: string) => `about ${estimateIn(BigInt(base), currency)}`;

  const status = busyText(busy);
  return (
    <div className="k-stack" aria-live="polite" data-panel-state={busy ? 'busy' : 'ready'}>
      <p role="status" className="k-small k-muted" aria-live="polite">
        {status}
        {busy === 'approve' && (
          <>
            {' '}
            A wallet&rsquo;s first payment can take up to a minute while its account is set up. Keo
            never sends a payment twice.
          </>
        )}
      </p>
      <Card className="k-stack">
        <div className="k-row k-between">
          <h2>Collection check</h2>
          <StatusBadge tone={check.tone}>{check.label}</StatusBadge>
        </div>
        <p>{check.text}</p>
        {v.reconciliation && <p className="k-small">{RECONCILE[v.reconciliation.outcome]}</p>}
        <p className="k-small k-muted">Last check: {when(v.verification.checkedAt)}</p>
        <Button
          variant="ghost"
          onClick={recheck}
          loading={busy === 'check'}
          loadingLabel="Checking"
          disabled={blocked('check')}
        >
          Check now
        </Button>
        <Disclosure summary="Technical proof">
          <SummaryList
            items={[
              { term: 'Network', detail: 'Stellar test network' },
              ...(v.verification.reason
                ? [{ term: 'Why it did not pass', detail: v.verification.reason }]
                : []),
              ...(v.reconciliation
                ? [
                    {
                      term: 'Balance on the network',
                      detail:
                        v.reconciliation.onChainBalanceBase === null
                          ? 'Not read'
                          : `${usdc(v.reconciliation.onChainBalanceBase)} at ledger ${v.reconciliation.balanceLedger}`,
                    },
                    {
                      term: 'Counted by Keo',
                      detail:
                        v.reconciliation.projectedBase === null
                          ? 'Not compared'
                          : `${usdc(v.reconciliation.projectedBase)} up to ledger ${v.reconciliation.coveredLedger}`,
                    },
                  ]
                : []),
              ...(v.index
                ? [
                    {
                      term: 'Payments read from ledger',
                      detail: `${v.index.startLedger ?? '?'} to ${v.index.coveredLedger ?? 'not yet'}${v.index.historyGap ? ' (with a history gap)' : ''}`,
                    },
                  ]
                : []),
            ]}
          />
          {v.verification.proof && (
            <pre
              className="k-small k-num"
              style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}
            >
              {JSON.stringify(v.verification.proof, null, 2)}
            </pre>
          )}
        </Disclosure>
      </Card>

      {v.release && (
        <ReleasePanel
          path={path}
          release={v.release}
          busy={busy}
          run={lock.run}
          recipient={
            typeof v.verification.proof?.recipient === 'string'
              ? v.verification.proof.recipient
              : null
          }
          onView={async (x) => {
            if (x && typeof x === 'object' && 'configured' in x) setView(x as View);
            else await load();
          }}
        />
      )}

      {v.member && (
        <Card className="k-stack">
          <h2>Your payments</h2>
          <SummaryList
            items={[
              { term: 'Paid so far', detail: `${usdc(paid)} (member ${v.member.memberNumber})` },
              ...(v.receipts.length
                ? [{ term: 'Payments counted', detail: String(v.receipts.length) }]
                : []),
            ]}
          />
          {v.bounds && <p>{boundsText(type, v.bounds, paid)}</p>}
          <SelectField
            label="Show estimates in"
            hint={`${DEMO_RATE_LABEL}. Changing this changes the display only; payments are in test USDC.`}
            value={currency}
            onChange={(e) => isDisplayCurrency(e.target.value) && setCurrency(e.target.value)}
            options={DISPLAY_CURRENCIES.map((c) => ({ value: c, label: c }))}
          />
          {!v.open && v.bounds?.allowed !== false && (
            <Notice tone="neutral">
              Paying from Keo opens once this collection has been checked and its payments are
              counted up to date. Use &ldquo;Check now&rdquo; above.
            </Notice>
          )}
          {v.open && v.bounds?.allowed && !prep && !pending && (
            <div className="k-stack">
              {type !== 'fixed' && (
                <TextField
                  label="Amount (test USDC)"
                  inputMode="decimal"
                  autoComplete="off"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  error={amountProblem ?? undefined}
                  hint={parsed !== null && !amountProblem ? estimate(parsed.toString()) : undefined}
                />
              )}
              <Button
                onClick={review}
                loading={busy === 'review'}
                loadingLabel="Preparing"
                disabled={
                  blocked('review') ||
                  (type !== 'fixed' && (parsed === null || amountProblem !== null))
                }
              >
                Review payment
              </Button>
            </div>
          )}
          {prep && (
            <Card className="k-stack">
              <h3>Check before you approve</h3>
              <SummaryList
                items={[
                  { term: 'You pay', detail: usdc(prep.review.amountBase) },
                  {
                    term: 'Estimate',
                    detail: `${estimate(prep.review.amountBase)} · ${DEMO_RATE_LABEL}`,
                  },
                  { term: 'Collection', detail: title },
                  { term: 'Credited to', detail: `Member ${prep.review.memberNumber}` },
                  { term: 'Recipient account', detail: short(prep.review.recipient) },
                  { term: 'Fees', detail: 'Paid by Keo on the test network' },
                ]}
              />
              <Disclosure summary="Technical details">
                <SummaryList
                  items={[
                    { term: 'Asset', detail: prep.review.asset },
                    { term: 'Exact amount (base units)', detail: prep.review.amountBase },
                    { term: 'From (your wallet)', detail: prep.review.payer },
                    { term: 'To (your member address)', detail: prep.review.destination },
                    { term: 'Collection account', detail: prep.review.pot },
                    { term: 'Recipient', detail: prep.review.recipient },
                  ]}
                />
              </Disclosure>
              <div className="k-row">
                <Button
                  onClick={approve}
                  loading={busy === 'approve'}
                  loadingLabel="Approving"
                  disabled={blocked('approve')}
                >
                  Approve with passkey
                </Button>
                <Button
                  variant="ghost"
                  onClick={cancel}
                  loading={busy === 'cancel'}
                  disabled={blocked('cancel')}
                >
                  Cancel
                </Button>
              </div>
            </Card>
          )}
          {shownAttempts.length > 0 && (
            <ul className="k-stack k-plain-list" aria-label="Your payments from Keo">
              {shownAttempts.map((a) => (
                <li key={a.id} className="k-row k-between">
                  <span>
                    {usdc(a.amountBase)}
                    {a.secondsToCredit !== null && (
                      <span className="k-small k-muted"> · counted in {a.secondsToCredit}s</span>
                    )}
                  </span>
                  <StatusBadge tone={PAYMENT[a.state].tone}>{PAYMENT[a.state].label}</StatusBadge>
                </li>
              ))}
            </ul>
          )}
          {v.attempts.some((a) => a.state === 'uncertain') && (
            <Notice tone="warning">
              Keo is checking whether a payment went through. It will not send it again. Wait for
              this to settle before paying more.
            </Notice>
          )}
          {pending && (
            <Button
              variant="ghost"
              loading={busy === 'refresh'}
              disabled={blocked('refresh')}
              onClick={async () => {
                const r = (await act('refresh', { action: 'refresh' })) as View | null;
                if (r) setView(r);
              }}
            >
              Check payment status
            </Button>
          )}
        </Card>
      )}

      {v.receipts.length > 0 && (
        <Card className="k-stack">
          <h2>Receipts</h2>
          <ul className="k-stack k-plain-list">
            {v.receipts.map((r) => (
              <li key={r.eventId} className="k-stack">
                <div className="k-row k-between">
                  <strong>{usdc(r.amountBase)}</strong>
                  <span className="k-small k-muted">{when(r.closedAt)}</span>
                </div>
                <span className="k-small">
                  {estimate(r.amountBase)} · {DEMO_RATE_LABEL}
                  {!r.guided && ' · paid to your member address outside Keo'}
                </span>
                <a
                  href={`${EXPLORER}/tx/${r.txHash}`}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="k-small k-num"
                >
                  View on Stellar Expert ({short(r.txHash)})
                </a>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {v.exceptions && (
        <Card className="k-stack">
          <h2>Payments not credited to a member</h2>
          <p className="k-small k-muted">
            Only you, the organizer, see this. These count towards the total but credit no one. Keo
            never guesses who sent them.
          </p>
          <SummaryList
            items={[
              {
                term: 'Without a member number',
                detail: `${v.exceptions.unassigned.payments} payments, ${usdc(v.exceptions.unassigned.totalBase)}`,
              },
              ...v.exceptions.unknownMembers.map((u) => ({
                term: `Unknown member ${u.memberNumber}`,
                detail: `${u.payments} payments, ${usdc(u.totalBase)}`,
              })),
              ...v.exceptions.foreignAssets.map((f) => ({
                term: `Other asset ${short(f.contractId)}`,
                detail: `${f.payments} payments (raw amount ${f.rawAmount}); not counted`,
              })),
            ]}
          />
        </Card>
      )}

      {error && (
        <Notice tone="danger" live>
          {error}
        </Notice>
      )}
    </div>
  );
}
