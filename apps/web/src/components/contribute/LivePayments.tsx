'use client';
// Live guided payments for an active collection (Prompt 16). Financial actions always need an explicit button; the
// server re-checks the pot, the index, the rules and the balance before preparing and again before
// sending. Nothing here is simulated: a state is shown only as the server reports it.
import { useCallback, useEffect, useRef, useState } from 'react';
import { busyText, createActionLock, type ActionLock } from '../../lib/action-lock';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { startAuthentication } from '@simplewebauthn/browser';
import {
  DISPLAY_CURRENCIES,
  isDisplayCurrency,
  parseMoneyInput,
  type CollectionType,
  type DisplayCurrency,
} from '@keo/shared';
import { api, ApiError } from '../../lib/api';
import { settle } from '../../lib/draft';
import { approvalFailure } from '../../lib/outcome';
import type { Tone } from '../../lib/present';
import { Button } from '../ui/Button';
import { Card, Notice, StatusBadge, SummaryList } from '../ui/Display';
import { SelectField, TextField } from '../ui/Field';
import { needsVerification } from '../../lib/automatic-check';
import { PausedNotice } from './PausedNotice';
import { PaymentEstimate } from './PaymentEstimate';
import { ReviewSheet } from './ReviewSheet';
import { Disclosure } from '../ui/Keo';
import { ReviewWallet, shortId, TxLink } from '../ui/Proof';
import { LoadingCard, StatePanel } from '../ui/States';
import { WalletNeeded } from '../chain/WalletSetup';
import { ReleasePanel, type ReleaseViewData } from './ReleasePanel';

const DECIMALS = 7;
const usdc = (base: string | bigint) => settle(BigInt(base));
const CURRENCY_NAME: Record<DisplayCurrency, string> = {
  NGN: 'Naira (NGN)',
  GBP: 'Pounds (GBP)',
  USD: 'US dollars (USD)',
  EUR: 'Euros (EUR)',
};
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
  walletReady: boolean;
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
  paused: boolean;
  member: { memberNumber: string; destination: string | null; paidBase: string } | null;
  bounds: {
    minBase: string;
    maxBase: string | null;
    allowed: boolean;
    outstandingBase: string | null;
  } | null;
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
    text: 'The Stellar test network could not be reached, so payments are on hold. Try again in a moment.',
  },
  unchecked: {
    tone: 'neutral',
    label: 'Not checked yet',
    text: 'Keo compares a collection with the Stellar test network before any money moves. It takes a few seconds.',
  },
};

const RECONCILE: Record<NonNullable<View['reconciliation']>['outcome'], string> = {
  reconciled: 'Every payment Keo has counted matches the balance on the network.',
  lag: 'Keo is still catching up with the latest payments. Try again in a few seconds.',
  mismatch:
    'The balance on the network differs from the payments Keo has counted. Payments are on hold while this is looked at.',
  unavailable: 'The balance could not be read just now. Payments are on hold.',
  history_gap:
    'The network no longer holds some of this collection’s payment history, so its totals may be incomplete. Payments and payouts from Keo are on hold. Checking again will not bring it back. The money itself is safe in the collection. Please report this to the Keo team.',
};

/**
 * What a finished check says. A check that did not pass never reads as a success (F13). Payments
 * Keo stops itself are "on hold"; "paused" is only ever the organizer's choice (D82).
 */
export function checkResult(v: {
  verification: Pick<View['verification'], 'status'>;
  reconciliation: Pick<NonNullable<View['reconciliation']>, 'outcome'> | null;
}): string {
  const status = v.verification.status;
  if (status === 'mismatch')
    return 'Checked, and there is a problem: the account does not match the agreed terms.';
  if (status !== 'verified') return 'The check could not be completed. Payments stay on hold.';
  switch (v.reconciliation?.outcome) {
    case 'reconciled':
      return 'Checked. The collection matches the network.';
    case 'mismatch':
      return 'Checked, and there is a problem: the balance does not match. Payments stay on hold.';
    case 'history_gap':
      return 'Checked, and there is a problem: some payment history is missing. Payments stay on hold.';
    case 'lag':
      return 'Not confirmed yet: Keo is still reading the latest payments. Try again in a few seconds.';
    default:
      return 'The check could not be completed. Payments stay on hold.';
  }
}

const NEEDS_CHECK_TITLE: Partial<Record<NonNullable<View['reconciliation']>['outcome'], string>> = {
  history_gap: 'Some payment history is missing',
  mismatch: 'The balance does not match',
  lag: 'Keo is still catching up',
  unavailable: 'The balance could not be read',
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
export function visibleAttempts<T extends { state: PaymentState; requestId?: string }>(
  attempts: T[],
  reviewId?: string,
): T[] {
  // Only an open review has a passkey action. Keep submitted and uncertain attempts visible.
  return attempts
    .filter((a, i) =>
      a.state === 'awaiting_approval'
        ? !!reviewId && a.requestId === reviewId
        : a.state !== 'not_sent' || i === 0,
    )
    .slice(0, 5);
}

const paymentsWord = (n: number) => `${n} ${n === 1 ? 'payment' : 'payments'}`;
const CLOSED_REVIEW =
  'The collection closed before you approved this payment. It was not started, and nothing was sent.';
const WAITING = 'Waiting for the test network’s answer. You can leave this page open.';
const PENDING: PaymentState[] = ['submitted', 'uncertain', 'confirmed_awaiting_indexing'];

/**
 * What is asked of this member now. Whether the amount is met comes from what is outstanding, never
 * from the smallest next payment. While paused it states the facts and asks for nothing.
 */
export function boundsText(
  type: CollectionType,
  b: NonNullable<View['bounds']>,
  paid: bigint,
  paused: boolean,
): string | null {
  if (type === 'fixed')
    return b.allowed
      ? 'Everyone pays the same amount.'
      : 'You have paid the full amount. Nothing more is needed.';
  if (!b.allowed) return 'Payments are not possible right now.';
  if (type === 'flexible') return paused ? null : `Any amount you choose, from ${usdc(b.minBase)}.`;
  const short = BigInt(b.outstandingBase ?? '0');
  if (short === 0n)
    return `You have reached the minimum.${paused ? '' : ` Optional top-up, from ${usdc(b.minBase)}.`}`;
  if (paid === 0n)
    return paused
      ? `The minimum is ${usdc(short)}.`
      : `Pay at least ${usdc(b.minBase)}. You can add more later.`;
  return paused
    ? `You are ${usdc(short)} short of the minimum.`
    : `You are ${usdc(short)} short of the minimum. Pay at least ${usdc(b.minBase)} to reach it.`;
}

/**
 * An approval whose answer never came back. `checked` turns true once Keo has answered since and
 * still shows it unapproved; any other answer replaces this with the ordinary status.
 */
export interface Unsure {
  kind: 'payment' | 'release';
  requestId: string;
  checked: boolean;
}

/** Re-reads an unanswered approval against a fresh server view. */
export function settleUnsure(
  u: Unsure | null,
  v: Pick<View, 'attempts'> & {
    release?: { requests: Pick<ReleaseViewData['requests'][number], 'requestId' | 'state'>[] };
  },
): Unsure | null {
  if (!u) return null;
  const rows = u.kind === 'payment' ? v.attempts : (v.release?.requests ?? []);
  const row = rows.find((r) => r.requestId === u.requestId);
  return !row || row.state === 'awaiting_approval' ? { ...u, checked: true } : null;
}

// 32 hex characters; the server adds its own namespace.
const newKey = () => crypto.randomUUID().replaceAll('-', '');

export function LivePayments({
  collectionId,
  type,
  title,
  recipientName = null,
  youReceive = false,
  youOrganize = false,
  checked = null,
  pageClosed = false,
}: {
  collectionId: string;
  type: CollectionType;
  title: string;
  recipientName?: string | null;
  /** The signed-in person is the recipient, so the words speak to them (F12). */
  youReceive?: boolean;
  /** The signed-in person can pause and resume, so the words speak to them (F15). */
  youOrganize?: boolean;
  /**
   * What the page was rendered with: the balance check and the pause. Archiving, pausing and
   * resuming happen outside this panel, so a change here makes it read again.
   */
  checked?: string | null;
  /** The page around this panel was rendered after the closing date. */
  pageClosed?: boolean;
}) {
  const [view, setViewState] = useState<View | { configured: false } | null>(null);
  const [error, setError] = useState<{ text: string; code: string | null } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<DisplayCurrency>('NGN');
  const currencyKey = `keo:currency:${collectionId}`;
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(currencyKey);
      setCurrency(saved && isDisplayCurrency(saved) ? saved : 'NGN');
    } catch {
      /* Private browsing may limit storage. */
    }
  }, [currencyKey]);
  const [prep, setPrep] = useState<Prepared | null>(null);
  const [unsure, setUnsure] = useState<Unsure | null>(null);
  const [lastSentAt, setLastSentAt] = useState<number | null>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  // One idempotency key per amount: repeating "Review" for the same amount resumes the same payment.
  const key = useRef<{ amount: string; key: string } | null>(null);
  const path = `/api/collections/${collectionId}/contributions`;
  const router = useRouter();
  const seen = useRef<string | null>(null);
  // One lock for this panel and the release panel inside it: no two requests at once.
  const lockRef = useRef<ActionLock | null>(null);
  lockRef.current ??= createActionLock(setBusy);
  const lock = lockRef.current;
  /** True when another action holds the lock: that button is disabled, not silently ignored. */
  const blocked = (label: string) => busy !== null && busy !== label;

  const setView = useCallback((x: View | { configured: false }) => {
    setViewState(x);
    if (!x.configured) return;
    setUnsure((u) => settleUnsure(u, x));
    // A review opened before the pause cannot be approved any more, so it does not stay open.
    if (x.paused) setPrep(null);
    // Resumed: the refusal that said it was paused is no longer true.
    else setError((e) => (e?.code === 'CONTRIBUTIONS_PAUSED' ? null : e));
  }, []);
  const load = useCallback(async () => {
    try {
      setView(await api<View | { configured: false }>(path));
      return true;
    } catch (e) {
      // Keep whatever explanation is already on screen; the last known figures stay visible too.
      setError(
        (old) =>
          old ?? {
            text: e instanceof ApiError ? e.message : 'Payments could not be loaded.',
            code: null,
          },
      );
      return false;
    }
  }, [path, setView]);

  const readCollection = useCallback(async () => {
    try {
      const snapshot = await api<View | { configured: false }>(path);
      setView(snapshot);
      if (snapshot.configured && needsVerification(snapshot))
        setView(await api<View>(path, { method: 'POST', body: { action: 'verify' } }));
    } catch (e) {
      setError(
        (old) =>
          old ?? {
            text: e instanceof ApiError ? e.message : 'Could not load payments.',
            code: null,
          },
      );
    }
  }, [path, setView]);
  const retryLoad = () =>
    lock.run('load', async () => {
      setError(null);
      await readCollection();
    });

  const act = async (label: string, body: Record<string, unknown>) => {
    const r = await lock.run(label, async () => {
      setError(null);
      setNote(null);
      try {
        return await api<unknown>(path, { method: 'POST', body });
      } catch (e) {
        setError(
          e instanceof ApiError
            ? { text: e.message, code: e.code }
            : { text: 'That did not work. Try again.', code: null },
        );
        return null;
      }
    });
    return r.ran ? r.value : null;
  };

  const v = view && view.configured ? view : null;
  const deadlinePassed = v?.release?.deadlinePassed ?? false;
  // A review that was open when the collection closed cannot be approved any more. A payment already
  // approved is not a review: it stays listed, or in the question about its missing answer.
  const openReview = deadlinePassed ? null : prep;
  const shownAttempts = v ? visibleAttempts(v.attempts, openReview?.requestId) : [];
  // The status and totals above this panel are rendered by the server: refresh them when a receipt
  // appears, or when a check changes what is known about the balance (late money, a failed check).
  const known = v
    ? [
        v.receipts.length + (v.release?.payouts.length ?? 0),
        v.verification.status,
        v.reconciliation?.outcome,
        v.reconciliation?.onChainBalanceBase,
        v.paused,
        v.release?.deadlinePassed,
      ].join()
    : null;
  // Closing changes the page even when no money moves: the link, the pause control and the status go.
  const pageBehind = deadlinePassed && !pageClosed;
  useEffect(() => {
    if (known === null) return;
    // The first answer can already be ahead of a page that was rendered just before closing.
    if (seen.current === null ? pageBehind : known !== seen.current) router.refresh();
    seen.current = known;
  }, [known, pageBehind, router]);
  const shownCheck = useRef(checked);
  useEffect(() => {
    if (shownCheck.current === checked) return;
    shownCheck.current = checked;
    void load();
  }, [checked, load]);
  const pending = v?.attempts.some((a) => PENDING.includes(a.state)) ?? false;
  const releasePending =
    v?.release?.requests.some((q) => q.state === 'sent' || q.state === 'uncertain') ?? false;
  const watching =
    pending || unsure?.kind === 'payment'
      ? 'refresh'
      : releasePending || unsure?.kind === 'release'
        ? 'release-refresh'
        : null;

  // After sending, ask the server to read the network (guarded POST) every 3 s for up to 60 s.
  // The check takes the shared lock, so it never overlaps a click; it waits while one runs.
  useEffect(() => {
    if (!watching || lastSentAt === null || busy !== null) return;
    if (Date.now() - lastSentAt > 60_000) return;
    const t = setTimeout(() => {
      void lock.run('sync', async () => {
        try {
          setView(await api<View>(path, { method: 'POST', body: { action: watching } }));
        } catch {
          /* a throttled or failed refresh leaves the last known state on screen */
        }
      });
    }, 3_000);
    return () => clearTimeout(t);
  }, [watching, lastSentAt, path, view, busy, lock, setView]);

  // Back online after losing the connection: look for the answer straight away.
  useEffect(() => {
    if (!watching) return;
    const resume = () => setLastSentAt(Date.now());
    window.addEventListener('online', resume);
    return () => window.removeEventListener('online', resume);
  }, [watching]);

  // One guarded verification on entry when stored facts are stale or incomplete, and again when
  // returning to an old tab. No recurring RPC loop.
  const deadline = v?.release?.deadlineUnix;
  const paused = v?.paused ?? false;
  const [releaseReview, setReleaseReview] = useState(false);
  const activeReview = !!openReview || releaseReview;
  const entered = useRef('');
  const lastRead = useRef(0);
  useEffect(() => {
    const read = async (force: boolean) => {
      if (document.hidden || lock.holder || activeReview || watching) return;
      if (!force && Date.now() - lastRead.current < 600000) return;
      lastRead.current = Date.now();
      await lock.run('check', readCollection);
    };
    if (entered.current !== path && !document.hidden) {
      entered.current = path;
      void read(true);
    }
    const resume = () => {
      if (!document.hidden) {
        entered.current = path;
        void read(paused); // it may have been resumed meanwhile
      }
    };
    document.addEventListener('visibilitychange', resume);
    return () => document.removeEventListener('visibilitychange', resume);
  }, [path, lock, readCollection, activeReview, watching, paused]);

  // The closing date passes while the page is open. It is read once the running action has ended, or
  // when the tab is looked at again, also with a review open or a payment on its way; then only the
  // stored facts are read. If this device's clock is ahead of Keo's, it asks again, ever more rarely.
  const looks = useRef(0);
  useEffect(() => {
    if (!deadline || deadlinePassed || busy !== null) return;
    const look = () => {
      if (document.hidden || Date.now() < deadline * 1000) return;
      looks.current += 1;
      void lock.run('check', async () => {
        await (activeReview || watching ? load() : readCollection());
      });
    };
    const delay = Math.max(
      deadline * 1000 + 1200 - Date.now(),
      looks.current === 0 ? 0 : Math.min(1200 * 2 ** looks.current, 600_000),
    );
    const timer = delay < 2147483647 ? setTimeout(look, delay) : undefined;
    document.addEventListener('visibilitychange', look);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, [deadline, deadlinePassed, busy, lock, load, readCollection, activeReview, watching]);
  if (!view)
    return error ? (
      <Card>
        <StatePanel
          kind="error"
          title="Payments could not be loaded"
          action={
            <Button variant="secondary" onClick={retryLoad} loading={busy === 'load'}>
              Try again
            </Button>
          }
        >
          {error.text} Nothing was sent or changed.
        </StatePanel>
      </Card>
    ) : (
      <LoadingCard label="Loading payments" />
    );
  if (!v)
    return (
      <Notice tone="neutral" title="Payments">
        This copy of Keo is not connected to the Stellar test network, so payments are not available
        here.
      </Notice>
    );

  const check = CHECK[v.verification.status];
  const asked = v.bounds && boundsText(type, v.bounds, BigInt(v.member?.paidBase ?? '0'), v.paused);
  const closed = deadlinePassed;
  const reconciled = v.reconciliation?.outcome === 'reconciled';
  const fresh = v.verification.status === 'verified' && reconciled;
  // One place to check from: at the top while something needs it, otherwise in the check card.
  const needsCheck = needsVerification(v);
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

  const reviewDisabled =
    busy !== null || (type !== 'fixed' && (parsed === null || amountProblem !== null));
  const review = async () => {
    const value = type === 'fixed' && v.bounds ? v.bounds.minBase : parsed?.toString();
    if (!value) return;
    if (key.current?.amount !== value) key.current = { amount: value, key: newKey() };
    const r = (await act('review', {
      action: 'prepare',
      amountBase: value,
      idempotencyKey: key.current.key,
    })) as Prepared | null;
    if (r) {
      setPrep(r);
      setUnsure(null);
    } else if (!unsure) key.current = null;
    await load();
  };

  const approve = () =>
    lock.run('approve', async () => {
      if (!prep) return;
      setError(null);
      setNote(null);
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
        const f = approvalFailure(e, { refused: 'The payment was not approved.', unknown: '' });
        if (f.kind === 'unknown') {
          // The approval left this browser and no answer came back. The idempotency key is kept,
          // so reviewing the same amount again resumes this payment instead of starting another.
          setUnsure({ kind: 'payment', requestId: prep.requestId, checked: false });
          setLastSentAt(Date.now());
          setPrep(null);
          return;
        }
        setError({ text: f.text, code: e instanceof ApiError ? e.code : null });
        if (f.kind === 'refused') {
          // Keo said no and nothing was signed: the next review is a new request, not this one.
          setPrep(null);
          key.current = null;
        }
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

  const refresh = async () => {
    const r = (await act('refresh', { action: 'refresh' })) as View | null;
    if (r) setView(r);
  };

  const recheck = async () => {
    const r = (await act('check', { action: needsCheck ? 'verify' : 'check' })) as View | null;
    if (r) {
      setView(r);
      setNote(checkResult(r));
      // The button that was pressed may be gone now: continue from the result, not the page top.
      statusRef.current?.focus();
    } else await load();
  };

  const estimate = (base: string) => (
    <PaymentEstimate collectionId={collectionId} amountBase={base} currency={currency} />
  );

  // One steady sentence while waiting, so the regular background checks do not keep announcing.
  const waiting = watching && lastSentAt !== null ? WAITING : null;
  const status =
    (busy === 'sync' ? null : busyText(busy)) ??
    waiting ??
    note ??
    (prep && !openReview ? CLOSED_REVIEW : null);
  const paymentUnsure = unsure?.kind === 'payment' ? unsure : null;
  const checkButton = (
    <Button
      variant={v.member && !v.open && !paused && !closed ? 'primary' : 'secondary'}
      onClick={recheck}
      loading={busy === 'check'}
      loadingLabel="Checking"
      disabled={blocked('check')}
    >
      {needsCheck ? 'Try again' : 'Check now'}
    </Button>
  );
  // Every member sees the pause, also one who has nothing left to pay. The notice carries its own
  // refusal, so that is not said twice.
  const refusedByPause = paused && v.member !== null && error?.code === 'CONTRIBUTIONS_PAUSED';
  const problem = error && !refusedByPause && (
    <Notice tone="danger" live>
      {error.text}{' '}
      {(error.code === 'WALLET_REQUIRED' || error.code === 'INSUFFICIENT_FUNDS') && (
        <Link href="/profile">Open your wallet in Profile</Link>
      )}
    </Notice>
  );
  const exceptions =
    v.exceptions &&
    (v.exceptions.unassigned.payments > 0 ||
      v.exceptions.unknownMembers.length > 0 ||
      v.exceptions.foreignAssets.length > 0)
      ? v.exceptions
      : null;

  return (
    <div className="k-stack k-live" data-panel-state={busy ? 'busy' : 'ready'}>
      <p ref={statusRef} role="status" tabIndex={-1} className="k-panel-status">
        {status}
        {busy === 'approve' && (
          <>
            {' '}
            A wallet&rsquo;s first payment can take up to a minute while its account is set up. Keo
            never sends a payment twice.
          </>
        )}
      </p>

      {needsCheck && busy !== 'check' && (
        <Notice
          tone={
            v.verification.status === 'mismatch' || v.reconciliation?.outcome === 'mismatch'
              ? 'danger'
              : v.verification.status === 'unavailable'
                ? 'warning'
                : 'info'
          }
          title={
            v.verification.status === 'unchecked'
              ? 'We couldn’t verify this collection'
              : v.verification.status === 'mismatch'
                ? 'This collection does not match its terms'
                : v.verification.status === 'unavailable'
                  ? 'The network could not be reached'
                  : (v.verification.status === 'verified' &&
                      v.reconciliation &&
                      NEEDS_CHECK_TITLE[v.reconciliation.outcome]) ||
                    'This collection needs a fresh check'
          }
          action={checkButton}
        >
          {v.verification.status !== 'verified'
            ? check.text
            : v.reconciliation && !reconciled
              ? RECONCILE[v.reconciliation.outcome]
              : 'Something changed since the last check. Check again to see what can be sent.'}
        </Notice>
      )}

      {!v.member && problem}

      {v.member && (
        <Card className="k-stack k-your-share">
          <h2>Your payments</h2>
          <SummaryList
            items={[
              {
                term: 'Paid so far',
                detail: `${usdc(paid)} (member ${v.member.memberNumber})`,
              },
              ...(type === 'fixed' && v.bounds?.allowed && !closed
                ? [
                    {
                      term: 'Left to pay',
                      detail: (
                        <>
                          {usdc(v.bounds.minBase)}
                          <span className="k-summary__sub">{estimate(v.bounds.minBase)}</span>
                        </>
                      ),
                      emphasis: true,
                    },
                  ]
                : []),
            ]}
          />
          {closed ? (
            <Notice tone="neutral" title="This collection has closed">
              Keo no longer takes payments for it. Money already received can still be sent to the
              recipient.
            </Notice>
          ) : (
            <>
              {paused && v.release && (
                <PausedNotice
                  deadlineUnix={v.release.deadlineUnix}
                  youOrganize={youOrganize}
                  refused={refusedByPause}
                />
              )}
              {asked && <p>{asked}</p>}
            </>
          )}

          {paymentUnsure && (
            <Notice
              tone="warning"
              live
              title={
                paymentUnsure.checked ? 'Your approval did not arrive' : 'Checking payment status'
              }
              action={
                <div className="k-row">
                  {paymentUnsure.checked && !paused && !closed && (
                    <Button
                      variant="secondary"
                      disabled={blocked('review')}
                      loading={busy === 'review'}
                      onClick={review}
                    >
                      Review the same payment
                    </Button>
                  )}
                  <Button
                    variant={paymentUnsure.checked ? 'ghost' : 'secondary'}
                    loading={busy === 'refresh'}
                    loadingLabel="Checking"
                    disabled={blocked('refresh')}
                    onClick={refresh}
                  >
                    Check payment status
                  </Button>
                </div>
              }
            >
              {paymentUnsure.checked && closed
                ? 'Keo has no record of approval yet, and this collection has closed. If the original approval arrives now, Keo does not start the payment.'
                : paymentUnsure.checked && paused
                  ? 'Keo has no record of approval yet, and contributions are paused now. If the original approval arrives while they are paused, Keo does not start the payment.'
                  : paymentUnsure.checked
                    ? 'Keo has no record of approval yet. Review the same payment to try again. If the original approval arrives late, Keo sends the payment only once.'
                    : 'Your payment may already be on its way. Do not start another one. Keo checks what happened as soon as you are back online and never sends the same payment twice.'}
            </Notice>
          )}

          {!closed && !v.walletReady && v.bounds?.allowed && (
            <WalletNeeded title="Paying needs your test wallet">
              You have joined and your place is kept. Payments come from a wallet only your passkey
              can use, so set yours up before you pay.
            </WalletNeeded>
          )}
          {v.walletReady &&
            fresh &&
            v.open &&
            v.bounds?.allowed &&
            !openReview &&
            !pending &&
            !paymentUnsure && (
              <form
                className="k-stack"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!reviewDisabled) void review();
                }}
              >
                {type !== 'fixed' && (
                  <TextField
                    label="Amount (test USDC)"
                    inputMode="decimal"
                    autoComplete="off"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    error={amountProblem ?? undefined}
                    hint={
                      parsed !== null && !amountProblem ? estimate(parsed.toString()) : undefined
                    }
                  />
                )}
                <Button
                  block
                  className={type === 'fixed' ? 'k-quick-pay' : undefined}
                  type="submit"
                  loading={busy === 'review'}
                  loadingLabel="Preparing"
                  disabled={reviewDisabled}
                >
                  Review payment
                  {type === 'fixed' && v.bounds ? (
                    <span className="k-quick-amount"> · {usdc(v.bounds.minBase)}</span>
                  ) : null}
                </Button>
                <p className="k-small k-muted">
                  You see every detail before your passkey approves anything. This is test money
                  with no real value.
                </p>
              </form>
            )}
          {!v.open && !paused && !closed && v.bounds?.allowed !== false && (
            <p className="k-small k-muted">You can contribute once Keo confirms the balance.</p>
          )}

          {openReview && (
            <ReviewSheet cancel={cancel} busy={busy !== null}>
              {busy && <p role="status">{busyText(busy)}</p>}
              {problem}
              <SummaryList
                items={[
                  {
                    term: 'You pay',
                    detail: (
                      <>
                        {usdc(openReview.review.amountBase)}
                        <span className="k-summary__sub">
                          {estimate(openReview.review.amountBase)}
                        </span>
                      </>
                    ),
                    emphasis: true,
                  },
                  { term: 'Collection', detail: title },
                  { term: 'Credited to', detail: `You, member ${openReview.review.memberNumber}` },
                  {
                    term: 'Recipient',
                    detail: (
                      <ReviewWallet
                        name={youReceive ? 'You' : recipientName}
                        address={openReview.review.recipient}
                      />
                    ),
                  },
                  { term: 'Fees', detail: 'Paid by Keo on the test network' },
                ]}
              />
              <Disclosure summary="Technical details">
                <SummaryList
                  items={[
                    { term: 'Asset', detail: openReview.review.asset },
                    { term: 'Exact amount (base units)', detail: openReview.review.amountBase },
                    { term: 'From (your wallet)', detail: openReview.review.payer },
                    { term: 'To (your member address)', detail: openReview.review.destination },
                    { term: 'Collection account', detail: openReview.review.pot },
                    { term: 'Recipient', detail: openReview.review.recipient },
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
            </ReviewSheet>
          )}

          {!openReview && problem}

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
              variant="secondary"
              loading={busy === 'refresh'}
              loadingLabel="Checking"
              disabled={blocked('refresh')}
              onClick={refresh}
            >
              Check payment status
            </Button>
          )}
          {v.bounds?.allowed && !closed && (
            <Disclosure summary={`Estimates in ${currency}`}>
              <SelectField
                label="Show estimates in"
                hint="At a daily reference rate. You always pay in test USDC."
                value={currency}
                onChange={(e) => {
                  const next = e.target.value;
                  if (!isDisplayCurrency(next)) return;
                  setCurrency(next);
                  try {
                    sessionStorage.setItem(currencyKey, next);
                  } catch {
                    /* Keep the in-memory selection. */
                  }
                }}
                options={DISPLAY_CURRENCIES.map((c) => ({ value: c, label: CURRENCY_NAME[c] }))}
              />
            </Disclosure>
          )}
        </Card>
      )}

      {v.release && (
        <ReleasePanel
          walletReady={v.walletReady}
          onReviewChange={setReleaseReview}
          path={path}
          release={fresh ? v.release : { ...v.release, decision: null, balanceBase: null }}
          busy={busy}
          run={lock.run}
          recipientName={recipientName}
          youReceive={youReceive}
          recipient={
            typeof v.verification.proof?.recipient === 'string'
              ? v.verification.proof.recipient
              : null
          }
          unsure={unsure?.kind === 'release' ? unsure : null}
          onReviewed={() => setUnsure(null)}
          onSent={(requestId) => {
            setLastSentAt(Date.now());
            if (requestId) setUnsure({ kind: 'release', requestId, checked: false });
          }}
          onView={async (x) => {
            if (x && typeof x === 'object' && 'configured' in x) setView(x as View);
            else await load();
          }}
        />
      )}

      {v.receipts.length > 0 && (
        <Card className="k-stack">
          <h2>Receipts</h2>
          <ul className="k-plain-list k-divided">
            {v.receipts.map((r) => (
              <li key={r.eventId} className="k-stack k-tight">
                <div className="k-row k-between">
                  <strong className="k-num">{usdc(r.amountBase)}</strong>
                  <span className="k-small k-muted">{when(r.closedAt)}</span>
                </div>
                {!r.guided && (
                  <span className="k-small k-muted">Paid to your member address outside Keo</span>
                )}
                <TxLink hash={r.txHash} />
              </li>
            ))}
          </ul>
        </Card>
      )}

      {exceptions && (
        <Card className="k-stack">
          <h2>Payments not credited to a member</h2>
          <p className="k-small k-muted">
            Only you, the organizer, see this. Test USDC here counts towards the total but credits
            no one. Keo never guesses who sent it.
          </p>
          <SummaryList
            items={[
              ...(exceptions.unassigned.payments > 0
                ? [
                    {
                      term: 'Without a member number',
                      detail: `${paymentsWord(exceptions.unassigned.payments)}, ${usdc(exceptions.unassigned.totalBase)}`,
                    },
                  ]
                : []),
              ...exceptions.unknownMembers.map((u) => ({
                term: `Unknown member ${u.memberNumber}`,
                detail: `${paymentsWord(u.payments)}, ${usdc(u.totalBase)}`,
              })),
              ...exceptions.foreignAssets.map((f) => ({
                term: `Other asset ${shortId(f.contractId)}`,
                detail: `${paymentsWord(f.payments)} (raw amount ${f.rawAmount}); not counted`,
              })),
            ]}
          />
        </Card>
      )}

      <Card className="k-stack">
        <div className="k-row k-between">
          <h2>Collection check</h2>
          <StatusBadge tone={check.tone}>{check.label}</StatusBadge>
        </div>
        <Disclosure summary="Verification details">
          {fresh && <p>{check.text}</p>}
          {fresh && v.reconciliation && (
            <p className="k-small">{RECONCILE[v.reconciliation.outcome]}</p>
          )}
          <p className="k-small k-muted">Last check: {when(v.verification.checkedAt)}</p>
          {!needsCheck && <div className="k-row">{checkButton}</div>}
        </Disclosure>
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
            <pre className="k-small k-num k-pre">
              {JSON.stringify(v.verification.proof, null, 2)}
            </pre>
          )}
        </Disclosure>
      </Card>
    </div>
  );
}
