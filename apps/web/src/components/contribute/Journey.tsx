'use client';

// Contributor and organizer-as-contributor journey (Prompt 13D). One component serves both:
// `as` only decides how the member is identified and where "back" goes. All money rules come from
// lib/participation.ts (@keo/shared); this file holds screens and focus only. SIMULATED: no
// payment, transaction hash or on-chain event exists, and the network outcome is chosen on screen.
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { KeoLogo } from '../brand/Logo';
import { ArrowLeft, ArrowRight, Check, LogIn, RotateCcw, ShieldCheck } from 'lucide-react';
import {
  CURRENCY_SYMBOL,
  formatMinor,
  KeoError,
  projectCollection,
  type DisplayCurrency,
} from '@keo/shared';
import { DEMO_LINK_CODE } from '../../lib/demo';
import { AMOUNT_SUGGESTIONS, formatDeadline, ORGANIZER, settle } from '../../lib/draft';
import { useDrafts } from '../../lib/draft-store';
import {
  accountingFor,
  askLine,
  attemptsOf,
  attemptStatusWord,
  closesText,
  continueAs,
  convertTyped,
  ctxForDraft,
  ctxForWedding,
  deadlinePassed,
  estimateText,
  exactAvailable,
  joinMember,
  memberName,
  nameProblem,
  openAttempt,
  OUTCOME_LABEL,
  paidBy,
  resolveIdentity,
  partOf,
  planContribution,
  resolveAttempt,
  smallest,
  submitAttempt,
  type Attempt,
  type Ctx,
  type Identity,
  type Outcome,
  type Part,
  type Selection,
} from '../../lib/participation';
import { getPart, newAttemptId, updatePart, useParticipation } from '../../lib/participation-store';
import { memberStatusView, releaseRule } from '../../lib/present';
import { Button, LinkButton } from '../ui/Button';
import { Segmented } from '../ui/Choice';
import { DemoControls } from '../ui/DemoControls';
import { Card, Notice, ProgressBar, StatusBadge, SummaryList } from '../ui/Display';
import { SelectField, TextField } from '../ui/Field';
import { writeClipboard } from '../ui/Interactive';
import { ContributionProgress, Disclosure, LockedTerms } from '../ui/Keo';
import { EstimatedAmount } from '../ui/Money';
import { LoadingCard, Spinner, StatePanel } from '../ui/States';
import { PracticeMoney } from '../practice/PracticeMoney';

const CURRENCIES: DisplayCurrency[] = ['NGN', 'GBP', 'USD', 'EUR'];

// ------------------------------------------------------------------------------------ hooks

/** undefined while the browser loads, null when this device has no such collection. */
export function useCtx(code: string): Ctx | null | undefined {
  const drafts = useDrafts();
  return useMemo(() => {
    if (code === DEMO_LINK_CODE) return ctxForWedding();
    if (drafts === undefined) return undefined;
    const d = drafts.find((x) => `new-${x.id}` === code);
    return d ? ctxForDraft(d) : null;
  }, [code, drafts]);
}

function useJourney(code: string, as: Identity) {
  const ctx = useCtx(code);
  const data = useParticipation();
  const part = partOf(data, code);
  const ready = ctx !== undefined && data !== undefined;
  const acc = ctx ? accountingFor(ctx, part) : null;
  const number = ctx ? resolveIdentity(ctx, part, as) : undefined;
  return { ctx, ready, part, acc, number };
}

function newKey(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return newAttemptId() + newAttemptId();
  }
}

const money = (base: bigint, cur: DisplayCurrency) => `${estimateText(base, cur)}`;

// ------------------------------------------------------------------------------- shared bits

function Unavailable({ ctx, home }: { ctx: Ctx | null; home: string }) {
  return (
    <StatePanel
      kind="empty"
      title={ctx ? 'This collection is not open yet' : 'This link only works where it was made'}
      headingLevel="h1"
      action={<LinkButton href={home}>Back</LinkButton>}
    >
      {ctx
        ? 'Nobody can contribute until the recipient has accepted and the organizer has opened it.'
        : 'Collections made in this test version are saved only in the browser that created them, so this one cannot be opened here.'}
    </StatePanel>
  );
}

/** Totals for the viewer's role. A visitor who has not joined sees totals only (public projection). */
export function Progress({
  ctx,
  part,
  number,
}: {
  ctx: Ctx;
  part: Part;
  number: string | undefined;
}) {
  const acc = accountingFor(ctx, part);
  const joined = Boolean(number);
  const view = projectCollection(joined ? 'contributor' : 'public', acc, number ?? null);
  const cur = ctx.entryCurrency;
  const a = view.aggregate;
  const t = ctx.terms;
  return (
    <div className="k-stack">
      <EstimatedAmount
        caption="Collected so far"
        estimate={estimateText(a.collectedBase, cur)}
        settlement={settle(a.collectedBase)}
        currency={cur}
        size="lg"
      />
      <p className="k-small k-muted k-num">
        {a.transactionCount} {a.transactionCount === 1 ? 'payment' : 'payments'} so far · closes{' '}
        {closesText(ctx)}
      </p>
      {view.role === 'contributor' && (
        <>
          {t.type === 'minimum' &&
          acc.meetingRuleCount !== null &&
          acc.ruleCompletionBps !== null ? (
            <ContributionProgress
              meeting={acc.meetingRuleCount}
              contributors={acc.contributorCount}
              expected={t.expectedMembers}
              ruleCompletionBps={acc.ruleCompletionBps}
              ruleCompletion={`${Math.trunc(acc.ruleCompletionBps / 100)}%`}
              participationBps={acc.participationBps}
              participation={`${Math.trunc(acc.participationBps / 100)}%`}
            />
          ) : (
            <div className="k-stack" style={{ ['--gap' as string]: 'var(--space-2)' }}>
              <p className="k-small k-num">
                <strong>
                  {acc.contributorCount} of {t.expectedMembers}
                </strong>{' '}
                people contributed
              </p>
              <ProgressBar
                bps={acc.participationBps}
                tone="accent"
                label="People who contributed"
                valueText={`${acc.contributorCount} of ${t.expectedMembers} people`}
              />
            </div>
          )}
        </>
      )}
      {t.goalBase !== null && (
        <p className="k-small k-muted k-num">
          Goal {estimateText(t.goalBase, cur)} ({settle(t.goalBase)}). The goal is for information:
          it never stops the money being released.
        </p>
      )}
    </div>
  );
}

function Who({ ctx, viewer }: { ctx: Ctx; viewer?: 'organizer' }) {
  return (
    <div className="k-stack" style={{ ['--gap' as string]: 'var(--space-2)' }}>
      <h2 className="k-card-title">Who receives the money</h2>
      <p>
        {ctx.recipientIsOrganizer
          ? `${ctx.organizer} organized this and receives the money.`
          : `${ctx.recipient} receives the money. ${ctx.organizer} organizes the collection but cannot send it anywhere else.`}
      </p>
      <p className="k-small">
        {releaseRule({
          organizer: ctx.organizer,
          recipient: ctx.recipient,
          viewer: viewer ?? 'other',
          self: ctx.recipientIsOrganizer,
        })}
      </p>
      <LockedTerms recipient={ctx.recipient} />
    </div>
  );
}

export function History({
  ctx,
  part,
  number,
  receiptBase,
  suffix = '',
}: {
  ctx: Ctx;
  part: Part;
  number: string;
  receiptBase: string;
  suffix?: string;
}) {
  const rows = attemptsOf(part, number);
  const acc = accountingFor(ctx, part);
  const paid = paidBy(acc, number);
  const mine = acc.members.find((m) => m.memberNumber === number);
  const view = mine ? memberStatusView(ctx.terms.type, mine.status) : null;
  const fixtureRows =
    ctx.kind === 'demo'
      ? (mine?.payments ?? 0) - rows.filter((r) => r.status === 'confirmed').length
      : 0;
  return (
    <Card className="k-stack">
      <div className="k-row k-between">
        <h2 className="k-card-title">Your contributions</h2>
        {view && <StatusBadge tone={view.tone}>{view.label}</StatusBadge>}
      </div>
      <p className="k-num">
        <strong>{settle(paid)}</strong> in total · about {money(paid, ctx.entryCurrency)}
      </p>
      {fixtureRows > 0 && (
        <p className="k-small k-muted">
          Includes {fixtureRows} earlier {fixtureRows === 1 ? 'payment' : 'payments'} from the
          example data.
        </p>
      )}
      {rows.length === 0 ? (
        <p className="k-small k-muted">
          No contributions made on this device yet. Receipts appear here.
        </p>
      ) : (
        <ul className="k-list" aria-label="Your payments">
          {rows.map((a) => (
            <li key={a.id} className="k-row k-between k-j-row">
              <span className="k-num">
                {settle(BigInt(a.base))}
                <span className="k-small k-muted"> · {attemptStatusWord(a.status)}</span>
              </span>
              <Link href={`${receiptBase}/${a.id}${suffix}`} className="k-small">
                {a.status === 'confirmed' ? 'Receipt' : 'Status'}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------- landing (link)

export function Landing({ code }: { code: string }) {
  const { ctx, ready, part, number } = useJourney(code, 'contributor');
  const orgNumber = ctx ? resolveIdentity(ctx, part, 'organizer') : undefined;
  if (!ready) return <LoadingCard label="Opening the collection" />;
  if (!ctx || !ctx.active) return <Unavailable ctx={ctx ?? null} home="/" />;
  const name = number ? memberName(ctx, part, number) : null;
  const cta = !number
    ? 'Contribute'
    : openAttempt(part, number)
      ? 'Check my payment'
      : 'Contribute again';
  const orgOwnPage = orgNumber && ctx.kind === 'local' ? true : false;
  return (
    <div className="k-stack">
      <div className="k-stack" style={{ ['--gap' as string]: 'var(--space-2)' }}>
        <p className="k-eyebrow">
          {name ? `Welcome back, ${name}` : 'You have been invited to contribute'}
        </p>
        <h1>{ctx.title}</h1>
        <p className="k-muted">
          Organized by {ctx.organizer}. The money goes to {ctx.recipient}.
        </p>
        {ctx.description && <p>{ctx.description}</p>}
      </div>
      <Card className="k-stack">
        <div className="k-stack" style={{ ['--gap' as string]: 'var(--space-1)' }}>
          <h2 className="k-invite__ask">{askLine(ctx)}</h2>
          {ctx.terms.amountBase !== null && (
            <p className="k-muted">
              {ctx.terms.type === 'minimum' ? 'You can give more if you’d like. ' : ''}
              {ctx.terms.type === 'fixed' ? 'Everyone pays the same amount. ' : ''}
              Exact {ctx.terms.type === 'fixed' ? 'amount' : 'minimum'}:{' '}
              {settle(ctx.terms.amountBase)}.
            </p>
          )}
          {ctx.terms.type === 'flexible' && (
            <p className="k-muted">There is no minimum. Give what feels right.</p>
          )}
        </div>
        {(part.closed || deadlinePassed(ctx, Date.now())) && (
          <Notice tone="warning">
            The closing date has passed. Late contributions still reach {ctx.recipient}, but they
            may be sent after the first payout.
          </Notice>
        )}
        <Progress ctx={ctx} part={part} number={number} />
        <LinkButton href={`/c/${code}/pay`} iconEnd={ArrowRight} className="k-j-cta">
          {cta}
        </LinkButton>
      </Card>
      {number && ctx.kind === 'local' && <PracticeMoney ctx={ctx} part={part} as="contributor" />}
      {number && (
        <History ctx={ctx} part={part} number={number} receiptBase={`/c/${code}/receipt`} />
      )}
      <Card className="k-stack">
        <Who ctx={ctx} />
      </Card>
      {orgOwnPage && (
        <Notice tone="neutral">
          You are also the organizer. Manage this collection from{' '}
          <Link href={`/collections/${code.replace(/^new-/, '')}`}>your collection page</Link>.
        </Notice>
      )}
      <Notice tone="neutral" title="Demonstration page">
        {ctx.kind === 'demo'
          ? 'This is example data. '
          : 'This page was made from a collection created in this browser, so the link only works here. '}
        Payments are simulated. No money moves and nothing is recorded on the Stellar network.
      </Notice>
    </div>
  );
}

// ---------------------------------------------------------------------------------- pay flow

type Stage = 'amount' | 'review' | 'result' | 'cancelled';
interface Work {
  kind: 'exact' | 'typed';
  text: string;
  currency: DisplayCurrency;
  key: string;
  stage: Stage;
  outcome: Outcome;
}

const workKey = (code: string, as: Identity) => `keo.pay.v1.${code}.${as}`;

function readWork(code: string, as: Identity, fallback: DisplayCurrency): Work {
  const fresh: Work = {
    kind: 'typed',
    text: '',
    currency: fallback,
    key: newKey(),
    stage: 'amount',
    outcome: 'confirm',
  };
  try {
    const raw = window.sessionStorage.getItem(workKey(code, as));
    if (!raw) return fresh;
    const w = JSON.parse(raw) as Partial<Work>;
    if (
      (w.kind === 'exact' || w.kind === 'typed') &&
      typeof w.text === 'string' &&
      w.text.length < 60 &&
      CURRENCIES.includes(w.currency as DisplayCurrency) &&
      typeof w.key === 'string' &&
      w.key.length < 80 &&
      ['amount', 'review', 'result', 'cancelled'].includes(w.stage as string) &&
      ['confirm', 'pending', 'uncertain', 'fail'].includes(w.outcome as string)
    )
      return w as Work;
  } catch {
    /* fall through */
  }
  return fresh;
}

export function PayFlow({
  code,
  as = 'contributor',
  home,
  receiptSuffix = '',
}: {
  code: string;
  as?: Identity;
  /** Where "back to the collection" goes. */
  home: string;
  receiptSuffix?: string;
}) {
  const { ctx, ready, part, number } = useJourney(code, as);
  const [work, setWork] = useState<Work | null>(null);
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const busy = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const loaded = useRef(false);
  const stage = work?.stage;

  useEffect(() => {
    if (ctx && !loaded.current) {
      loaded.current = true;
      setWork(readWork(code, as, ctx.entryCurrency));
    }
  }, [ctx, code, as]);
  useEffect(() => {
    if (work) {
      try {
        window.sessionStorage.setItem(workKey(code, as), JSON.stringify(work));
      } catch {
        /* progress is a convenience */
      }
    }
  }, [work, code, as]);
  // Move focus to the new step's heading so keyboard and screen-reader users land on it.
  useEffect(() => {
    if (stage) headingRef.current?.focus();
  }, [stage, number]);

  if (!ready || (ctx && !work)) return <LoadingCard label="Opening the collection" />;
  if (!ctx || !ctx.active || !work) return <Unavailable ctx={ctx ?? null} home={home} />;

  const patch = (p: Partial<Work>) => setWork((w) => (w ? { ...w, ...p } : w));
  const cur = work.currency;
  const receiptBase = `/c/${code}/receipt`;

  // ---------------------------------------------------------------------- join (name only)
  if (!number) {
    if (as === 'organizer') {
      return (
        <OrganizerJoin
          onJoin={() => {
            updatePart(code, (p) => {
              const r = joinMember(ctx, p, 'organizer', ORGANIZER, new Date().toISOString());
              return { part: r.part, result: r.number };
            });
          }}
          ctx={ctx}
          home={home}
        />
      );
    }
    return (
      <div className="k-stack">
        <BackLink href={home}>Back to the collection</BackLink>
        <h1 tabIndex={-1} ref={headingRef}>
          Join to contribute
        </h1>
        <p className="k-muted">
          Contributing to <strong>{ctx.title}</strong>. The money goes to {ctx.recipient}.
        </p>
        <Card className="k-stack">
          <form
            className="k-stack"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              const problem = nameProblem(name);
              if (problem) {
                setNameError(problem);
                return;
              }
              try {
                updatePart(code, (p) => {
                  const r = joinMember(ctx, p, as, name, new Date().toISOString());
                  return { part: r.part, result: r.number };
                });
                setNameError(null);
              } catch (err) {
                setNotice(err instanceof KeoError ? err.message : 'That did not save. Try again.');
              }
            }}
          >
            <TextField
              label="Your name"
              name="displayName"
              autoComplete="given-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              error={nameError}
              hint="Shown on your receipts and to the organizer. Keo does not ask for a phone number, email or bank details."
              required={false}
              aria-required="true"
            />
            <div className="k-row">
              <Button type="submit" iconEnd={ArrowRight}>
                Continue
              </Button>
            </div>
          </form>
          {notice && (
            <Notice tone="warning" live>
              {notice}
            </Notice>
          )}
          <p className="k-small k-muted">
            You get a personal member number, so Keo can tell which payments are yours. This browser
            remembers you on this collection.
          </p>
        </Card>
        {ctx.kind === 'demo' && (
          <DemoControls note="Pretend you contributed before, so you can see how returning contributors are recognised.">
            <Button
              variant="outline"
              icon={LogIn}
              onClick={() =>
                updatePart(code, (p) => ({ part: continueAs(ctx, p, as, '4'), result: null }))
              }
            >
              Continue as Yusuf (returning)
            </Button>
          </DemoControls>
        )}
      </div>
    );
  }

  // --------------------------------------------------------- known member: compute from store
  const acc = accountingFor(ctx, part);
  const paid = paidBy(acc, number);
  const display = memberName(ctx, part, number);
  const open = openAttempt(part, number);
  const byKey = part.attempts.find((a) => a.key === work.key);
  const shown: Attempt | undefined = open ?? (stage === 'result' ? byKey : undefined);
  const sel: Selection =
    work.kind === 'exact' ? { kind: 'exact' } : { kind: 'typed', text: work.text };
  const exactOk = exactAvailable(ctx, paid);
  const fixed = ctx.terms.type === 'fixed';
  const effectiveSel: Selection = fixed ? { kind: 'exact' } : sel;
  const plan = planContribution(ctx, paid, effectiveSel, cur);
  const status = memberStatusView(
    ctx.terms.type,
    acc.members.find((m) => m.memberNumber === number)?.status ?? 'awaiting',
  );

  const settle1 = (a: Attempt, to: 'confirmed' | 'failed') => {
    try {
      updatePart(code, (p) => ({
        part: resolveAttempt(p, a.id, to, new Date().toISOString()),
        result: null,
      }));
    } catch {
      setNotice('That payment has already settled. The page now shows where it stands.');
    }
  };

  const submit = async () => {
    if (busy.current) return; // a second tap while the first is working does nothing
    busy.current = true;
    setSubmitting(true);
    setNotice(null);
    try {
      await new Promise((r) => setTimeout(r, 600)); // simulated network round trip
      const latestPaid = paidBy(accountingFor(ctx, getPart(code)), number);
      const p = planContribution(ctx, latestPaid, effectiveSel, cur);
      if (!p.ok) {
        setFieldError(p.message);
        patch({ stage: 'amount' });
        return;
      }
      updatePart(code, (prev) => {
        const r = submitAttempt(ctx, prev, {
          id: newAttemptId(),
          key: work.key,
          memberNumber: number,
          base: p.base,
          enteredMinor: p.enteredMinor,
          currency: cur,
          outcome: work.outcome,
          nowIso: new Date().toISOString(),
        });
        return { part: r.part, result: r.attempt };
      });
      patch({ stage: 'result' });
    } catch (e) {
      setNotice(
        e instanceof KeoError
          ? e.message
          : 'Something went wrong and nothing was sent. You can try again.',
      );
    } finally {
      busy.current = false;
      setSubmitting(false);
    }
  };

  const header = (
    <div className="k-stack" style={{ ['--gap' as string]: 'var(--space-2)' }}>
      <BackLink href={home}>Back to the collection</BackLink>
      <p className="k-small k-muted">
        {ctx.title} · for {ctx.recipient}
      </p>
      <p className="k-j-member k-small">
        <span>
          Contributing as <strong>{display}</strong>
        </span>
        <span className="k-num">Member {number}</span>
        <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
      </p>
    </div>
  );

  // -------------------------------------------------------------- result / unresolved states
  if (shown) {
    return (
      <div className="k-stack">
        {header}
        <ResultPanel
          ctx={ctx}
          attempt={shown}
          headingRef={headingRef}
          earlier={open !== undefined && open.key !== work.key}
          receiptHref={`${receiptBase}/${shown.id}${receiptSuffix}`}
          home={home}
          onTryAgain={() => patch({ stage: 'review', key: newKey() })}
          onCheck={() => setNotice('Still checking. We have not seen a final result yet.')}
          onResolve={(to) => settle1(shown, to)}
          onAnother={() => patch({ stage: 'amount', key: newKey(), text: '', kind: 'typed' })}
          notice={notice}
        />
      </div>
    );
  }

  if (stage === 'cancelled') {
    return (
      <div className="k-stack">
        {header}
        <StatePanel
          kind="empty"
          title="Cancelled. Nothing was sent."
          headingLevel="h1"
          action={
            <div className="k-row">
              <Button onClick={() => patch({ stage: 'amount' })}>Choose an amount again</Button>
              <LinkButton href={home} variant="ghost">
                Back to the collection
              </LinkButton>
            </div>
          }
        >
          You were not charged. Your amount is still here if you want to continue.
        </StatePanel>
      </div>
    );
  }

  // --------------------------------------------------------------------------------- review
  if (stage === 'review') {
    if (!plan.ok) {
      patch({ stage: 'amount' });
      return null;
    }
    const after = paid + plan.base;
    const afterStatus = (() => {
      const t = ctx.terms;
      if (t.type === 'fixed' && t.amountBase !== null)
        return after === t.amountBase ? 'Paid in full' : 'Part payment';
      if (t.type === 'minimum' && t.amountBase !== null)
        return after >= t.amountBase ? 'Reached the minimum' : 'Below the minimum';
      return 'Contributed';
    })();
    return (
      <div className="k-stack">
        {header}
        <h1 tabIndex={-1} ref={headingRef} className="k-j-h">
          Check and confirm
        </h1>
        <Card className="k-stack">
          <EstimatedAmount
            caption="You are contributing"
            estimate={estimateText(plan.base, cur)}
            settlement={settle(plan.base)}
            currency={cur}
            size="lg"
          />
          <SummaryList
            items={[
              { term: 'Money goes to', detail: ctx.recipient },
              { term: 'Exact amount', detail: settle(plan.base), emphasis: true },
              { term: 'Paid in', detail: 'Test USDC (Circle’s test network dollar)' },
              { term: 'Credited to', detail: `${display}, member ${number}` },
              { term: 'Your total after this', detail: `${settle(after)} · ${afterStatus}` },
            ]}
          />
          <Notice tone="neutral" title="Credited to your member number">
            Your member number shows where this payment is credited. It does not prove who paid.
          </Notice>
          <Disclosure summary="About test USDC">
            <p>
              Test USDC is a practice version of a digital dollar on the Stellar test network. It
              has no real value and no real money moves. It is not KEOTEST, Keo’s separate practice
              token. The naira, pound, dollar or euro figure is an estimate and does not change what
              you pay.
            </p>
          </Disclosure>
          {notice && (
            <Notice tone="warning" live>
              {notice}
            </Notice>
          )}
          <div className="k-row">
            <Button onClick={submit} disabled={submitting} iconEnd={submitting ? undefined : Check}>
              {submitting ? 'Sending…' : 'Confirm contribution'}
            </Button>
            <Button
              variant="outline"
              disabled={submitting}
              onClick={() => patch({ stage: 'amount' })}
              icon={ArrowLeft}
            >
              Change amount
            </Button>
            <Button
              variant="ghost"
              disabled={submitting}
              onClick={() => patch({ stage: 'cancelled' })}
            >
              Cancel
            </Button>
          </div>
          {submitting && (
            <p className="k-small k-muted" role="status">
              <Spinner size={14} /> Sending. Please do not close this page.
            </p>
          )}
        </Card>
        <DemoControls note="Choose what the simulated network does with this payment, so you can see every outcome.">
          <SelectField
            label="What should the simulated network do?"
            name="outcome"
            value={work.outcome}
            onChange={(e) => patch({ outcome: e.target.value as Outcome })}
            options={(Object.keys(OUTCOME_LABEL) as Outcome[]).map((o) => ({
              value: o,
              label: OUTCOME_LABEL[o],
            }))}
          />
        </DemoControls>
      </div>
    );
  }

  // --------------------------------------------------------------------------------- amount
  const closed = !plan.ok && plan.field === 'closed';
  const preview = plan.ok ? plan : null;
  const minBase = ctx.terms.amountBase;
  const outstanding = minBase === null ? null : minBase > paid ? minBase - paid : 0n;
  return (
    <div className="k-stack">
      {header}
      <h1 tabIndex={-1} ref={headingRef} className="k-j-h">
        {fixed ? 'Your contribution' : 'How much would you like to give?'}
      </h1>
      {closed ? (
        <StatePanel
          kind="success"
          title="You have paid in full"
          headingLevel="h2"
          action={<LinkButton href={home}>Back to the collection</LinkButton>}
        >
          Thank you. You contributed {settle(paid)}. Your receipts stay on the collection page.
        </StatePanel>
      ) : (
        <Card className="k-stack">
          {ctx.terms.type !== 'flexible' && minBase !== null && (
            <div className="k-stack" style={{ ['--gap' as string]: 'var(--space-1)' }}>
              <p className="k-eyebrow">{fixed ? 'Set amount' : 'Minimum contribution'}</p>
              <p className="k-j-big k-num">
                {ctx.enteredMinor !== null && formatMinor(ctx.enteredMinor, ctx.entryCurrency)}
                <span className="k-small k-muted"> · {settle(minBase)}</span>
              </p>
              {paid > 0n && outstanding !== null && (
                <p className="k-small k-num">
                  You have paid {settle(paid)}.{' '}
                  {outstanding > 0n
                    ? `${settle(outstanding)} more ${fixed ? 'completes your payment' : 'reaches the minimum'}.`
                    : 'You have reached the minimum. Adding more is welcome.'}
                </p>
              )}
            </div>
          )}
          {ctx.terms.type === 'flexible' && (
            <p className="k-muted">
              There is no minimum. Any amount from {settle(smallest())} helps.
            </p>
          )}

          <Segmented
            legend="Show amounts in"
            hideLegend={false}
            value={cur}
            name="currency"
            size="sm"
            onChange={(c) => {
              patch({
                currency: c,
                text: work.kind === 'typed' ? convertTyped(work.text, cur, c) : work.text,
              });
              setFieldError(null);
            }}
            options={CURRENCIES.map((c) => ({ value: c, label: `${CURRENCY_SYMBOL[c]} ${c}` }))}
          />
          <p className="k-xs k-muted">
            Only the display changes. You always pay in test USDC, and switching currency never
            changes an amount you have already chosen.
          </p>

          {ctx.terms.type === 'minimum' && exactOk && (
            <Segmented
              legend="Amount"
              hideLegend={false}
              name="mode"
              value={work.kind}
              onChange={(k) => {
                patch({ kind: k });
                setFieldError(null);
              }}
              options={[
                { value: 'exact', label: 'Pay the minimum' },
                { value: 'typed', label: 'Choose an amount' },
              ]}
            />
          )}

          {!fixed && (work.kind === 'typed' || !exactOk) && (
            <div className="k-stack">
              <TextField
                label={`Amount in ${cur}`}
                name="amount"
                inputMode="decimal"
                autoComplete="off"
                spellCheck={false}
                placeholder={`${CURRENCY_SYMBOL[cur]}0`}
                value={work.text}
                onChange={(e) => {
                  patch({ text: e.target.value, kind: 'typed' });
                  setFieldError(null);
                }}
                error={fieldError}
                required={false}
                aria-required="true"
                className="k-input--short k-num"
              />
              {ctx.terms.type === 'flexible' && (
                <div className="k-row k-j-chips" role="group" aria-label="Quick amounts">
                  {AMOUNT_SUGGESTIONS[cur].map((s) => (
                    <button
                      key={s}
                      type="button"
                      className="k-j-chip"
                      onClick={() => {
                        patch({ text: s, kind: 'typed' });
                        setFieldError(null);
                      }}
                    >
                      {CURRENCY_SYMBOL[cur]}
                      {Number(s).toLocaleString('en-GB')}
                    </button>
                  ))}
                </div>
              )}
              {ctx.terms.type === 'flexible' && (
                <p className="k-xs k-muted">Quick amounts are only ideas. Any amount works.</p>
              )}
            </div>
          )}

          <p className="k-small k-num" aria-live="polite">
            {preview
              ? `You will pay ${settle(preview.base)} (about ${estimateText(preview.base, cur)}).`
              : ''}
          </p>
          <div className="k-row">
            <Button
              iconEnd={ArrowRight}
              onClick={() => {
                if (!plan.ok) {
                  setFieldError(plan.message);
                  return;
                }
                setFieldError(null);
                patch({ stage: 'review' });
              }}
            >
              Review
            </Button>
          </div>
        </Card>
      )}
      <Card className="k-stack">
        <Who ctx={ctx} viewer={as === 'organizer' ? 'organizer' : undefined} />
      </Card>
      {attemptsOf(part, number).length > 0 && (
        <History
          ctx={ctx}
          part={part}
          number={number}
          receiptBase={receiptBase}
          suffix={receiptSuffix}
        />
      )}
    </div>
  );
}

function BackLink({ href, children }: { href: string; children: string }) {
  return (
    <p>
      <Link href={href} className="k-small k-j-back">
        <ArrowLeft aria-hidden size={14} /> {children}
      </Link>
    </p>
  );
}

function OrganizerJoin({ ctx, onJoin, home }: { ctx: Ctx; onJoin: () => void; home: string }) {
  return (
    <div className="k-stack">
      <BackLink href={home}>Back to your collection</BackLink>
      <h1>Make my contribution</h1>
      <Card className="k-stack">
        <p>
          You can contribute to <strong>{ctx.title}</strong> like anyone else. It is optional, and
          it follows exactly the same rules.
        </p>
        <ul className="k-ul k-small">
          <li>You will get your own member number. You need no other account.</li>
          <li>You are counted once, however many payments you make.</li>
          <li>It does not change the number of people you expected or who receives the money.</li>
          <li>You stay the organizer whether or not you contribute.</li>
        </ul>
        <div className="k-row">
          <Button onClick={onJoin} iconEnd={ArrowRight}>
            Continue
          </Button>
        </div>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------- result states

function ResultPanel({
  ctx,
  attempt,
  headingRef,
  earlier,
  receiptHref,
  home,
  onTryAgain,
  onCheck,
  onResolve,
  onAnother,
  notice,
}: {
  ctx: Ctx;
  attempt: Attempt;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  earlier: boolean;
  receiptHref: string;
  home: string;
  onTryAgain: () => void;
  onCheck: () => void;
  onResolve: (to: 'confirmed' | 'failed') => void;
  onAnother: () => void;
  notice: string | null;
}) {
  const amount = settle(BigInt(attempt.base));
  const est = estimateText(BigInt(attempt.base), attempt.currency);
  const noticeEl = notice && (
    <Notice tone="info" live>
      {notice}
    </Notice>
  );
  if (attempt.status === 'confirmed')
    return (
      <Card className="k-stack k-success">
        <h1 tabIndex={-1} ref={headingRef} className="k-card-title">
          Thank you. Your contribution is confirmed.
        </h1>
        <p className="k-num">
          <strong>{amount}</strong> (about {est}) to {ctx.recipient}.
        </p>
        <p className="k-small k-muted">
          This is a simulation: no money moved and nothing was recorded on the Stellar network.
        </p>
        <div className="k-row">
          <LinkButton href={receiptHref} iconEnd={ArrowRight}>
            View receipt
          </LinkButton>
          <LinkButton href={home} variant="outline">
            Back to the collection
          </LinkButton>
          <Button variant="ghost" onClick={onAnother}>
            Contribute again
          </Button>
        </div>
      </Card>
    );
  if (attempt.status === 'failed')
    return (
      <Card className="k-stack">
        <h1 tabIndex={-1} ref={headingRef} className="k-card-title">
          That did not go through
        </h1>
        <Notice tone="danger" live>
          The network did not accept the payment, so nothing was sent and your total has not
          changed. It is safe to try again.
        </Notice>
        <div className="k-row">
          <Button onClick={onTryAgain} icon={RotateCcw}>
            Try again
          </Button>
          <LinkButton href={home} variant="ghost">
            Back to the collection
          </LinkButton>
        </div>
      </Card>
    );
  const uncertain = attempt.status === 'uncertain';
  return (
    <Card className="k-stack">
      <h1 tabIndex={-1} ref={headingRef} className="k-card-title">
        {uncertain ? 'Still being checked' : 'Sending your contribution'}
      </h1>
      {earlier && (
        <Notice tone="info">
          You have an earlier payment of {amount} that has not finished. Please wait for it before
          paying again, so you are not charged twice.
        </Notice>
      )}
      <Notice tone="warning" live>
        {uncertain
          ? 'We have not seen a final result yet. Please do not pay again. Your contribution is not counted until it is confirmed.'
          : 'Waiting for the network to confirm. Your contribution is not counted until it is.'}
      </Notice>
      <p className="k-small k-num">
        {amount} · about {est}
      </p>
      {noticeEl}
      <div className="k-row">
        <Button variant="secondary" onClick={onCheck} icon={RotateCcw}>
          Check again
        </Button>
        <LinkButton href={home} variant="ghost">
          Back to the collection
        </LinkButton>
      </div>
      <DemoControls note="Decide how the simulated network settles this payment.">
        <Button variant="secondary" onClick={() => onResolve('confirmed')}>
          Simulate it going through
        </Button>
        <Button variant="outline" onClick={() => onResolve('failed')}>
          Simulate it failing
        </Button>
      </DemoControls>
    </Card>
  );
}

// --------------------------------------------------------------------------------- receipt

export function ReceiptView({
  code,
  id,
  as,
}: {
  code: string;
  id: string;
  as: 'contributor' | 'organizer';
}) {
  const { ctx, ready, part } = useJourney(code, as);
  const [copied, setCopied] = useState(false);
  if (!ready) return <LoadingCard label="Opening the receipt" />;
  const a = part.attempts.find((x) => x.id === id);
  // Attribution and the way back come from the payment's own member, never from the URL: the
  // `as` parameter cannot move a receipt between the organizer and contributor perspectives.
  const orgId = ctx ? resolveIdentity(ctx, part, 'organizer') : undefined;
  const conId = ctx ? resolveIdentity(ctx, part, 'contributor') : undefined;
  const mine = a && (a.memberNumber === orgId || a.memberNumber === conId);
  const home =
    ctx && a && a.memberNumber === orgId
      ? ctx.kind === 'demo'
        ? `/collections/${code}`
        : `/collections/${code.replace(/^new-/, '')}`
      : `/c/${code}`;
  if (!ctx || !a || !mine)
    return (
      <StatePanel
        kind="empty"
        title="This receipt is not available here"
        headingLevel="h1"
        action={<LinkButton href={ctx ? `/c/${code}` : '/'}>Back</LinkButton>}
      >
        Receipts are private to the person who paid and, in this test version, saved only in the
        browser where the payment was made.
      </StatePanel>
    );
  const base = BigInt(a.base);
  const confirmed = a.status === 'confirmed';
  const name = memberName(ctx, part, a.memberNumber);
  const rows = [
    { term: 'Receipt reference', detail: `DEMO-${a.id.toUpperCase()}` },
    { term: 'Collection', detail: ctx.title },
    { term: 'Money goes to', detail: ctx.recipient },
    { term: 'Credited to', detail: `${name}, member ${a.memberNumber}` },
    { term: 'Exact amount', detail: settle(base), emphasis: true },
    { term: 'Estimated value', detail: `About ${estimateText(base, a.currency)} (estimate)` },
    { term: 'Date', detail: formatDeadline(Date.parse(a.updatedAt), ctx.timeZone) },
    { term: 'Status', detail: attemptStatusWord(a.status) },
  ];
  const text = ['Keo demo · No money moved', ...rows.map((r) => `${r.term}: ${r.detail}`)].join(
    '\n',
  );
  return (
    <div className="k-stack">
      <BackLink href={home}>Back to the collection</BackLink>
      <section className="k-receipt" aria-labelledby="receipt-h">
        <KeoLogo height={24} />
        <h1 id="receipt-h" className="k-receipt__title">
          {confirmed ? 'Contribution receipt' : 'Payment status'}
        </h1>
        {!confirmed && (
          <Notice tone="warning">
            This payment is not confirmed, so it is not counted and this is not a receipt of a
            payment.
          </Notice>
        )}
        <SummaryList items={rows} />
        <div className="k-receipt__footer k-small k-muted">
          Demonstration receipt. No Stellar transaction exists for it, so there is no transaction
          hash or explorer link. A member number shows where a payment was credited, not who paid.
        </div>
      </section>
      <div className="k-row">
        <Button variant="secondary" onClick={async () => setCopied(await writeClipboard(text))}>
          {copied ? 'Copied' : 'Copy receipt'}
        </Button>
        <Button variant="outline" onClick={() => window.print()}>
          Print or save
        </Button>
        <LinkButton href={home} variant="ghost">
          Back to the collection
        </LinkButton>
      </div>
      <p className="k-small k-muted" role="status">
        {copied ? 'Receipt copied to your clipboard.' : ''}
      </p>
      <p className="k-xs k-muted">
        <ShieldCheck aria-hidden size={14} style={{ verticalAlign: '-2px' }} /> {ctx.organizer}{' '}
        organizes this collection and cannot redirect the money.
      </p>
    </div>
  );
}

export { closesText };
