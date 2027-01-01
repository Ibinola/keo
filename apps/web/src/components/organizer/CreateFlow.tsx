'use client';

// Guided four-step creation flow (Prompt 13C). Draft state is local to this browser (see
// lib/draft-store.ts); every figure comes from @keo/shared through lib/draft.ts, and locking the
// terms is re-validated and re-derived on the server (create/actions.ts).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Lock,
  Pencil,
  Save,
  Send,
  UserRound,
  Users,
} from 'lucide-react';
import {
  CURRENCY_SYMBOL,
  DEMO_RATE_LABEL,
  DEMO_RATES_PER_UNIT,
  DISPLAY_CURRENCIES,
  formatMinor,
  KeoError,
  parseMinor,
  type CollectionType,
  type DisplayCurrency,
} from '@keo/shared';
import { PracticeAmounts, PracticeReview } from './PracticeSetup';
import { chosenCover } from '../../lib/covers';
import { CoverPicker } from './CoverPicker';
import { CoverArt } from './CoverArt';
import { freezeTerms } from '../../app/(app)/create/actions';
import {
  AMOUNT_SUGGESTIONS,
  closingShortcut,
  validateAll,
  apply,
  computeEconomics,
  convertEntry,
  entryFits,
  maxEntryText,
  type ConversionProblem,
  type Converted,
  economicsWith,
  emptyInput,
  expectedMembersOf,
  formatDeadline,
  INVITATION_DAYS,
  isTimeZone,
  MAX_DESCRIPTION,
  OCCASIONS,
  ORGANIZER,
  parseLocalDeadline,
  recipientLabel,
  settle,
  STEPS,
  TITLE_EXAMPLES,
  validateStep,
  type Draft,
  type DraftInput,
  type Economics,
  type Errors,
  type StepNumber,
} from '../../lib/draft';
import {
  createDraft,
  flushDrafts,
  forgetDraft,
  getDraft,
  saveDraft,
  useDrafts,
  useDraftSync,
} from '../../lib/draft-store';
import { useAccount } from '../../lib/account';
import type { ConfirmedFigures, DraftFigures } from '../../lib/draft-figures';
import { ESTIMATE_UNAVAILABLE } from '../../lib/estimates';
import { useConversion, useDraftFigures } from '../../lib/use-draft-figures';
import { api, ApiError } from '../../lib/api';
import { CURRENCY_NAMES, TYPE_COPY } from '../../lib/present';
import { Button, LinkButton } from '../ui/Button';
import { RadioCards, Segmented } from '../ui/Choice';
import { Card, Notice, SummaryList } from '../ui/Display';
import { RateSource } from '../ui/Estimate';
import { Checkbox, FieldShell, SelectField, TextField } from '../ui/Field';
import { useToast } from '../ui/Interactive';
import { Disclosure } from '../ui/Keo';
import { LoadingCard, StatePanel } from '../ui/States';
import { PageHeader } from '../shell/AppShell';
import { PracticeGuide } from '../practice/PracticeGuide';

const stepOf = (v: string | null): StepNumber => {
  const n = Number(v);
  return (n >= 1 && n <= 4 ? n : 1) as StepNumber;
};

function browserZone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz && isTimeZone(tz) ? tz : 'Africa/Lagos';
  } catch {
    return 'Africa/Lagos';
  }
}

/** The page: the practice guide first, then one heading, then the form or what stands in its way. */
export function CreateFlow() {
  const params = useSearchParams();
  const account = useAccount();
  const [createdId, setCreatedId] = useState<string | null>(null);
  return (
    <>
      <PracticeGuide id={params.get('draft') ?? createdId} as="organizer" />
      {account ? (
        <PageHeader title="Create a collection" />
      ) : (
        <h1 className="k-sr-only">Create a collection</h1>
      )}
      <Form createdId={createdId} onCreated={setCreatedId} />
    </>
  );
}

function Form({
  createdId,
  onCreated,
}: {
  createdId: string | null;
  onCreated: (id: string) => void;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const toast = useToast();
  const account = useAccount();
  const drafts = useDrafts();
  const urlDraft = params.get('draft');
  const draftId = urlDraft ?? createdId;
  const stored = drafts && draftId ? (drafts.find((d) => d.id === draftId) ?? null) : null;

  if (drafts === undefined) return <LoadingCard label="Opening your draft" />;
  if (urlDraft && !stored)
    return (
      <StatePanel
        kind="empty"
        title="We could not find that draft"
        headingLevel="h2"
        action={<LinkButton href="/create">Start a new collection</LinkButton>}
      >
        {account
          ? 'It may have been discarded, or it belongs to a different Keo account.'
          : 'It may have been discarded, or it was saved in a different browser. Without an account, drafts stay in the browser where you made them.'}
      </StatePanel>
    );
  if (stored && stored.state !== 'draft')
    return (
      <StatePanel
        kind="empty"
        title="These terms are locked"
        headingLevel="h2"
        action={<LinkButton href={`/collections/${stored.id}`}>Open the collection</LinkButton>}
      >
        Once an invitation is sent, the terms cannot be edited. To change them, open the collection
        and choose Duplicate and edit.
      </StatePanel>
    );
  return (
    <>
      {params.get('copied') === '1' && stored && (
        <div className="k-create__copied">
          <Notice tone="info" title="This is a new copy">
            The details came from your earlier collection, which has not changed. Choose the closing
            date and who receives the money again. You can pick yourself.
          </Notice>
        </div>
      )}
      <Flow
        key={stored?.id ?? 'new'}
        stored={stored}
        step={stepOf(params.get('step'))}
        router={router}
        toast={toast}
        onCreated={onCreated}
      />
    </>
  );
}

type Router = ReturnType<typeof useRouter>;

/** The money behind the entries on screen: at the demo rate when practising, else from the server. */
interface Money {
  status: 'ready' | 'none' | 'loading' | 'unavailable';
  eco: Omit<Economics, 'rate'> | null;
  /** Where the rate comes from; null when nothing had to be converted. */
  source: ReactNode;
  practice: boolean;
  /** Why there are no figures, when they are unavailable. */
  problem: string | null;
  retry: () => void;
}

/** Said when the rate behind a draft's figures is not the one its organizer last saw (D73). */
type RateChange = { asOf: string; why: 'old' | 'first' };

const typed = (i: DraftInput) => i.amount.trim() !== '' || i.goal.trim() !== '';

function Flow({
  stored,
  step: urlStep,
  router,
  toast,
  onCreated,
}: {
  stored: Draft | null;
  step: StepNumber;
  router: Router;
  toast: ReturnType<typeof useToast>;
  onCreated: (id: string) => void;
}) {
  const account = useAccount();
  const practice = !account;
  const [input, setInput] = useState<DraftInput>(
    () => stored?.input ?? (practice ? { ...emptyInput(), cover: 'quiet' } : emptyInput()),
  );
  const [errors, setErrors] = useState<Errors>({});
  const [showErrors, setShowErrors] = useState(false);
  const [saved, setSaved] = useState<string>(() => JSON.stringify(input));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingCurrency, setPendingCurrency] = useState<DisplayCurrency | null>(null);
  const idRef = useRef<string | null>(stored?.id ?? null);
  const revRef = useRef<number>(stored?.revision ?? 0);
  const reachedRef = useRef<StepNumber>(stored?.step ?? 1);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const busyRef = useRef(false);
  const sync = useDraftSync();
  const [rateChange, setRateChange] = useState<RateChange | null>(null);
  // A saved draft with amounts but no daily rate: from before daily rates, a copy of an earlier
  // collection, or saved while no rate was available. Its figures are new to the organizer.
  const unseen = useRef(stored !== null && !stored.input.rateId && typed(stored.input));

  // A new draft takes the browser's own time zone.
  useEffect(() => {
    if (stored) return;
    const timeZone = browserZone();
    setInput((i) => ({ ...i, timeZone }));
    setSaved(
      JSON.stringify({ ...emptyInput(), timeZone, ...(practice ? { cover: 'quiet' } : {}) }),
    );
  }, [stored, practice]);

  // No jumping ahead of the furthest step already completed.
  const step = (urlStep > reachedRef.current ? reachedRef.current : urlStep) as StepNumber;
  const dirty = JSON.stringify(input) !== saved;

  // Continue from the new step's heading after moving between steps, but leave focus alone when the
  // page first opens on a new collection.
  const opening = useRef(stored === null && step === 1);
  useEffect(() => {
    if (opening.current) {
      opening.current = false;
      return;
    }
    headingRef.current?.focus({ preventScroll: false });
  }, [step]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const persist = useCallback(
    (toStep: StepNumber): Draft => {
      reachedRef.current = (
        toStep > reachedRef.current ? toStep : reachedRef.current
      ) as StepNumber;
      if (!idRef.current) {
        const d = createDraft(input, reachedRef.current);
        idRef.current = d.id;
        revRef.current = d.revision;
        onCreated(d.id);
        setSaved(JSON.stringify(input));
        return d;
      }
      const cur = getDraft(idRef.current);
      if (!cur) throw new KeoError('INVALID_TRANSITION', 'This draft no longer exists.');
      if (cur.state !== 'draft') throw new KeoError('TERMS_LOCKED', 'These terms are locked.');
      const next = saveDraft({ ...cur, input, step: reachedRef.current }, revRef.current);
      revRef.current = next.revision;
      setSaved(JSON.stringify(input));
      return next;
    },
    [input, onCreated],
  );

  // Autosave once a draft exists, so a refresh keeps what was typed.
  useEffect(() => {
    if (!dirty || !idRef.current || busy) return;
    const t = window.setTimeout(() => {
      try {
        persist(step);
      } catch (e) {
        setNotice(e instanceof KeoError ? e.message : 'Could not save.');
      }
    }, 900);
    return () => window.clearTimeout(t);
  }, [dirty, input, busy, persist, step]);

  const go = (to: StepNumber, id = idRef.current) => {
    router.push(`/create?draft=${id}&step=${to}`);
  };

  const update = (patch: Partial<DraftInput>) => {
    setInput((i) => ({ ...i, ...(practice ? { acknowledged: false } : {}), ...patch }));
    if ('amount' in patch || 'goal' in patch || patch.acknowledged) setRateChange(null);
    if (showErrors)
      setErrors((e) => {
        const next = { ...e };
        for (const k of Object.keys(patch)) delete next[k as keyof Errors];
        return next;
      });
  };

  const { asked, retry } = useDraftFigures(input, account !== null, (f: DraftFigures) => {
    const { rate } = f;
    if (!rate || rate.id === input.rateId) return;
    const why = input.rateId ? 'old' : unseen.current ? 'first' : null;
    unseen.current = false;
    if (why) setRateChange({ asOf: rate.asOf, why });
    // New figures were not confirmed yet, whatever was ticked before.
    setInput((i) => ({ ...i, rateId: rate.id, ...(why ? { acknowledged: false } : {}) }));
  });
  const money: Money = useMemo(() => {
    const none = { eco: null, source: null, problem: null, retry };
    if (!account) {
      try {
        if (expectedMembersOf(input) === null || Object.keys(validateStep(2, input, 0)).length)
          return { ...none, status: 'none', practice: true };
        return {
          ...none,
          status: 'ready',
          practice: true,
          eco: computeEconomics(input),
          source: `${rateText(input.currency)}. ${DEMO_RATE_LABEL}`,
        };
      } catch {
        return { ...none, status: 'none', practice: true };
      }
    }
    const mine = { ...none, practice: false };
    if (asked.status === 'idle') return { ...mine, status: 'none' };
    if (asked.status === 'loading') return { ...mine, status: 'loading' };
    if (asked.status === 'unavailable')
      return { ...mine, status: 'unavailable', problem: asked.message };
    const { figures } = asked;
    const eco = Object.keys(figures.errors).length ? null : economicsWith(input, figures);
    return {
      ...mine,
      status: eco ? 'ready' : 'none',
      eco,
      source: figures.rate ? (
        <RateSource asOf={figures.rate.asOf} />
      ) : input.currency === 'USD' ? (
        <RateSource asOf={null} />
      ) : null,
    };
  }, [account, asked, input, retry]);
  const refused: Errors = asked.status === 'ready' ? asked.figures.errors : {};

  const focusFirst = (e: Errors) => {
    const first = Object.keys(e)[0];
    if (!first) return;
    window.setTimeout(() => {
      const el = document.querySelector<HTMLElement>(`[name="${first}"]`);
      const details = el?.closest('details');
      if (details) details.open = true;
      el?.focus();
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 0);
  };

  const guard = <T,>(fn: () => T): T | undefined => {
    try {
      return fn();
    } catch (e) {
      setNotice(e instanceof KeoError ? e.message : 'Something went wrong. Try again.');
      return undefined;
    }
  };

  const onSave = () => {
    guard(() => {
      const d = persist(step);
      setNotice(null);
      toast(
        account ? 'Saving the draft to your Keo account' : 'Draft saved on this device',
        'success',
      );
      if (!stored) router.replace(`/create?draft=${d.id}&step=${step}`);
    });
  };

  const onBack = () => {
    if (practice) {
      setPendingCurrency(null);
      setShowErrors(false);
      setErrors({});
      setNotice(null);
    }
    if (step === 1) return;
    guard(() => {
      const d = persist(step);
      go((step - 1) as StepNumber, d.id);
    });
  };

  // A new headcount may invalidate an earlier minimum goal. Return to the
  // field that needs correcting before showing a review or locking any terms.
  const reviewReady = () => {
    if (!practice) return true;
    const bad = validateAll(input, Date.now(), undefined, 'practice');
    if (!bad || bad.step === 4) return true;
    guard(() => {
      const draft = persist(step);
      setShowErrors(true);
      setErrors(bad.errors);
      setNotice('Check the highlighted details before reviewing.');
      go(bad.step, draft.id);
    });
    return false;
  };

  const onContinue = () => {
    if (practice && step === 2 && pendingCurrency) return;
    const e = {
      ...validateStep(
        step,
        input,
        Date.now(),
        account ? null : undefined,
        practice ? 'practice' : 'account',
      ),
      ...(step === 2 ? refused : {}),
    };
    setErrors(e);
    setShowErrors(true);
    if (Object.keys(e).length) {
      focusFirst(e);
      return;
    }
    if (step === 3 && !reviewReady()) return;
    guard(() => {
      const next = (step + 1) as StepNumber;
      const d = persist(next);
      setShowErrors(false);
      setNotice(null);
      go(next, d.id);
    });
  };

  const onFinish = async () => {
    if (busyRef.current) return; // a second tap while the first is working does nothing
    if (!reviewReady()) return;
    const e = validateStep(4, input, Date.now());
    setErrors(e);
    setShowErrors(true);
    if (Object.keys(e).length) {
      focusFirst(e);
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setNotice(null);
    if (account) {
      // Signed in: the server re-derives everything from the saved draft and creates a collection
      // record owned by this account, only if the test USDC amounts equal the ones shown here.
      // Off-chain only; nothing is sent to the recipient yet.
      try {
        if (Object.keys(refused).length) {
          setErrors(refused);
          setNotice('One of your amounts needs another look.');
          go(2, persist(4).id);
          return;
        }
        if (asked.status !== 'ready' || !money.eco) {
          if (asked.status === 'unavailable') retry();
          setNotice(
            'Keo has not worked out the test USDC amounts yet. Nothing was locked. Check them below, then try again.',
          );
          return;
        }
        const confirmed: ConfirmedFigures = {
          amountBase: asked.figures.amountBase,
          goalBase: asked.figures.goalBase,
        };
        const d0 = persist(4);
        await flushDrafts();
        const cur = getDraft(d0.id) as Draft;
        const r = await api<
          | { ok: true; collectionId: string }
          | { ok: false; step: StepNumber | null; message: string }
        >(`/api/drafts/${cur.id}/lock`, {
          method: 'POST',
          body: { expectedRevision: cur.revision, confirmed },
        }).catch((e: unknown) => {
          if (e instanceof ApiError && e.status === 422) return null;
          throw e;
        });
        if (!r || !r.ok) {
          setNotice(r?.message ?? 'One of your answers needs another look.');
          if (r?.step) go(r.step);
          return;
        }
        setSaved(JSON.stringify(input));
        forgetDraft(cur.id);
        window.location.assign(`/collections/${r.collectionId}`);
      } catch (err) {
        if (err instanceof ApiError && err.code === 'RATE_REVIEW') {
          update({ acknowledged: false });
          retry(); // brings the current figures, and says so when the rate is a newer one
        }
        setNotice(
          err instanceof ApiError || err instanceof KeoError
            ? err.message
            : 'Something went wrong. Nothing was sent.',
        );
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
      return;
    }
    try {
      const res = await freezeTerms(input);
      if (!res.ok) {
        if (res.step) {
          setErrors(res.errors);
          setShowErrors(true);
          setNotice('One of your answers needs another look.');
          persist(res.step);
          go(res.step);
          focusFirst(res.errors);
        } else setNotice(res.message ?? 'These terms could not be locked.');
        return;
      }
      const d0 = persist(4);
      const cur = getDraft(d0.id) as Draft;
      const now = Date.now();
      const state = apply(
        cur,
        cur.input.recipientKind === 'self' ? 'submit_acceptance' : 'send_invitation',
      );
      const inviteMs = Math.min(now + INVITATION_DAYS * 86_400_000, res.frozen.deadlineUnix * 1000);
      const next: Draft = {
        ...cur,
        state,
        step: 4,
        frozen: res.frozen,
        ...(cur.input.recipientKind === 'other'
          ? {
              invitation: {
                sentAt: new Date(now).toISOString(),
                expiresAt: new Date(inviteMs).toISOString(),
                round: 1,
              },
            }
          : {}),
      };
      saveDraft(next, cur.revision);
      setSaved(JSON.stringify(input));
      router.push(`/collections/${cur.id}`);
    } catch (err) {
      setNotice(err instanceof KeoError ? err.message : 'Something went wrong. Nothing was sent.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const changeCurrency = (to: DisplayCurrency) => {
    if (to === input.currency) return;
    if (input.amount.trim() === '' && input.goal.trim() === '') update({ currency: to });
    else setPendingCurrency(to);
  };

  const errorCount = Object.keys(errors).length;
  const head = STEPS[step - 1]!;

  return (
    <form
      className="k-create k-stack"
      data-setup={practice || undefined}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (step === 4) void onFinish();
        else onContinue();
      }}
    >
      {practice ? (
        <p className="k-setup-count k-small k-muted">
          Step {step} of 4
          {step > 1 && (
            <>
              ,{' '}
              <button type="button" onClick={onBack}>
                Back to step {step - 1}
              </button>
            </>
          )}
        </p>
      ) : (
        <Progress
          step={step}
          reached={reachedRef.current}
          onGo={(n) => guard(() => go(n, persist(step).id))}
        />
      )}
      <h2 ref={headingRef} tabIndex={-1} className="k-create__heading">
        {practice ? (
          [
            'What are you collecting for?',
            'How much should people give?',
            'Who receives the money?',
            input.recipientKind === 'self'
              ? 'Check it once more'
              : 'Check it before you invite ' + input.recipientName.trim(),
          ][step - 1]
        ) : (
          <>
            {step === 1 && 'Tell us about the collection'}
            {step === 2 && 'How should people contribute?'}
            {step === 3 && 'Who should receive the money?'}
            {step === 4 && 'Check the details'}
          </>
        )}
      </h2>
      <span className="k-sr-only" aria-live="polite">
        Step {step} of 4: {head.name}
      </span>

      {showErrors && errorCount > 0 && (
        <Notice
          tone="danger"
          live
          title={`Please fix ${errorCount === 1 ? '1 thing' : `${errorCount} things`}`}
        >
          The fields to fix are marked below.
        </Notice>
      )}
      {notice && (
        <Notice tone="warning" live>
          {notice}
        </Notice>
      )}
      {sync.account && sync.status === 'error' && (
        <Notice tone="danger" live>
          {sync.message}
        </Notice>
      )}

      {step === 1 && (
        <StepDetails practice={practice} input={input} errors={errors} update={update} />
      )}
      {step === 2 && (
        <StepContributions
          input={input}
          errors={errors}
          update={update}
          changeCurrency={changeCurrency}
          pendingCurrency={pendingCurrency}
          money={money}
          rateChange={rateChange}
          resolveCurrency={(change) => {
            const to = pendingCurrency;
            setPendingCurrency(null);
            // Exactly the amounts that were shown, with the rate they were worked out with.
            if (to && change) update({ currency: to, acknowledged: false, ...change });
          }}
        />
      )}
      {step === 3 && (
        <StepRecipient practice={practice} input={input} errors={errors} update={update} />
      )}
      {step === 4 && (
        <StepReview
          input={input}
          errors={errors}
          update={update}
          edit={(n) => guard(() => go(n, persist(4).id))}
          signedIn={account !== null}
          money={money}
          rateChange={rateChange}
        />
      )}

      <div className="k-create__actions">
        <div className="k-create__actions-main">
          {step < 4 ? (
            <Button
              type="submit"
              disabled={practice && step === 2 && !!pendingCurrency}
              iconEnd={ArrowRight}
              block
            >
              Continue
            </Button>
          ) : (
            <Button
              type="submit"
              icon={input.recipientKind === 'self' ? Check : Send}
              loading={busy}
              loadingLabel="Locking the terms"
              block
            >
              {account
                ? 'Lock terms and save'
                : input.recipientKind === 'self'
                  ? 'Review and accept as recipient'
                  : 'Create the invitation'}
            </Button>
          )}
        </div>
        <div className="k-create__actions-side">
          {!practice && step > 1 && (
            <Button variant="ghost" icon={ArrowLeft} onClick={onBack}>
              Back
            </Button>
          )}
          <Button variant="secondary" icon={Save} onClick={onSave}>
            Save draft
          </Button>
        </div>
      </div>
      <p className="k-create__saved k-small k-muted">
        <span aria-live="polite">
          {dirty
            ? 'Unsaved changes'
            : !idRef.current
              ? 'Not saved yet'
              : !account
                ? 'Saved on this device'
                : sync.status === 'saving'
                  ? 'Saving to your account…'
                  : sync.status === 'error'
                    ? 'Not saved'
                    : 'Saved to your Keo account'}
        </span>
        <Link href="/collections" className="k-tap">
          Leave without finishing
        </Link>
      </p>
    </form>
  );
}

function Progress({
  step,
  reached,
  onGo,
}: {
  step: StepNumber;
  reached: StepNumber;
  onGo: (n: StepNumber) => void;
}) {
  return (
    <nav aria-label="Progress" className="k-create-progress">
      <ol>
        {STEPS.map((s) => {
          const done = s.n < step;
          const current = s.n === step;
          const reachable = s.n <= reached && !current;
          return (
            <li
              key={s.n}
              className="k-create-progress__item"
              data-state={current ? 'current' : done ? 'done' : 'todo'}
            >
              {reachable ? (
                <button
                  type="button"
                  className="k-create-progress__btn"
                  onClick={() => onGo(s.n)}
                  aria-label={`Go to step ${s.n}: ${s.name}`}
                >
                  <span className="k-create-progress__dot">
                    {done ? <Check aria-hidden size={14} /> : s.n}
                  </span>
                  <span className="k-create-progress__name">{s.name}</span>
                </button>
              ) : (
                <span
                  className="k-create-progress__btn"
                  aria-current={current ? 'step' : undefined}
                >
                  <span className="k-create-progress__dot">
                    {done ? <Check aria-hidden size={14} /> : s.n}
                  </span>
                  <span className="k-create-progress__name">{s.name}</span>
                  {current && <span className="k-sr-only"> (current step)</span>}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

type StepProps = {
  input: DraftInput;
  errors: Errors;
  update: (p: Partial<DraftInput>) => void;
};

function TextArea({
  label,
  hint,
  error,
  ...rest
}: {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  name: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <FieldShell label={label} hint={hint} error={error} optional>
      {({ id, describedBy, invalid }) => (
        <textarea
          id={id}
          name={rest.name}
          className="k-input k-textarea"
          rows={3}
          value={rest.value}
          onChange={(e) => rest.onChange(e.target.value)}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
        />
      )}
    </FieldShell>
  );
}

// ------------------------------------------------------------------------------ step 1
type SetupProps = StepProps & { practice: boolean };
function StepDetails({ input, errors, update, practice }: SetupProps) {
  return (
    <div className="k-stack">
      <TextField
        label={practice ? 'Name of the collection' : 'Collection title'}
        name="title"
        value={input.title}
        onChange={(e) => update({ title: e.target.value })}
        error={errors.title}
        hint={
          practice
            ? 'People see this first. For example, Amaka’s 60th birthday.'
            : `For example: ${TITLE_EXAMPLES.join(', ')}`
        }
        autoComplete="off"
        required={false}
        aria-required="true"
        enterKeyHint="next"
      />
      <TextArea
        label={practice ? 'A short message' : 'Description'}
        name="description"
        value={input.description}
        onChange={(v) => update({ description: v })}
        error={errors.description}
        hint={
          practice
            ? undefined
            : `A line or two so people know what this is for. Up to ${MAX_DESCRIPTION} characters.`
        }
      />
      {practice ? (
        <fieldset className="k-setup-occasions">
          <legend className="k-field__label">
            The occasion <span className="k-muted">(optional)</span>
          </legend>
          <div className="k-chips">
            {OCCASIONS.map((o) => (
              <button
                className="k-chip"
                key={o}
                type="button"
                aria-pressed={o === input.occasion}
                onClick={() =>
                  update({ occasion: input.occasion === o ? '' : o, cover: chosenCover(input) })
                }
              >
                {o}
              </button>
            ))}
          </div>
        </fieldset>
      ) : (
        <SelectField
          label="Occasion (optional)"
          name="occasion"
          value={input.occasion}
          onChange={(e) => update({ occasion: e.target.value as DraftInput['occasion'] })}
          error={errors.occasion}
          options={[
            { value: '', label: 'Choose an occasion' },
            ...OCCASIONS.map((o) => ({ value: o, label: o })),
          ]}
        />
      )}
      <CoverPicker practice={practice} input={input} update={update} />
      {!practice && <Schedule input={input} errors={errors} update={update} practice={false} />}
    </div>
  );
}
function Schedule({ input, errors, update, practice }: SetupProps) {
  const zone = useMemo(() => {
    try {
      return (
        new Intl.DateTimeFormat('en-GB', { timeZone: input.timeZone, timeZoneName: 'long' })
          .formatToParts(new Date())
          .find((p) => p.type === 'timeZoneName')?.value ?? input.timeZone
      );
    } catch {
      return input.timeZone;
    }
  }, [input.timeZone]);
  const deadline = parseLocalDeadline(input.deadlineLocal, input.timeZone);
  return (
    <>
      <TextField
        label={
          practice
            ? 'How many people do you expect?'
            : 'How many people do you expect to contribute?'
        }
        name="expectedMembers"
        inputMode="numeric"
        autoComplete="off"
        value={input.expectedMembers}
        onChange={(e) => update({ expectedMembers: e.target.value })}
        error={errors.expectedMembers}
        hint={
          practice
            ? 'Only for your overview. More people can join.'
            : 'A guess is fine. It never stops anyone else from joining. If you plan to contribute too, count yourself.'
        }
        required={false}
        aria-required="true"
        className="k-input--short"
      />
      <TextField
        label={practice ? 'When does it close?' : 'Closing date and time'}
        name="deadlineLocal"
        type="datetime-local"
        value={input.deadlineLocal}
        onChange={(e) => update({ deadlineLocal: e.target.value })}
        error={errors.deadlineLocal}
        hint={
          <>
            {practice ? zone + '.' : 'In your time zone: ' + zone + '.'}
            {deadline !== null && !errors.deadlineLocal && (
              <>
                {' '}
                <strong>{formatDeadline(deadline, input.timeZone)}</strong>.
              </>
            )}{' '}
            After this, Keo takes no new payments, but money already in can still be sent to the
            recipient. You cannot change the date later.
          </>
        }
        required={false}
        aria-required="true"
      />

      {practice && isTimeZone(input.timeZone) && (
        <div className="k-chips" role="group" aria-label="Common dates">
          {(
            [
              [7, 'In a week'],
              [14, 'In two weeks'],
              [30, 'In 30 days'],
            ] as const
          ).map(([days, label]) => (
            <button
              type="button"
              className="k-chip"
              key={days}
              onClick={() =>
                update({ deadlineLocal: closingShortcut(days, input.timeZone, Date.now()) })
              }
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

// ------------------------------------------------------------------------------ step 2
const TYPE_OPTIONS: {
  value: CollectionType;
  label: string;
  description: string;
  badge?: string;
}[] = [
  {
    value: 'fixed',
    label: 'Fixed',
    description: 'Everyone is asked to contribute the same amount.',
  },
  {
    value: 'minimum',
    label: 'Minimum',
    description: 'Set a minimum and let people give more.',
  },
  { value: 'flexible', label: 'Flexible', description: 'Everyone chooses how much to contribute.' },
];

function AmountInput({
  name,
  label,
  hint,
  currency,
  value,
  error,
  onChange,
  optional,
  suggestions,
  placeholder = '0',
}: {
  name: string;
  label: string;
  hint?: ReactNode;
  currency: DisplayCurrency;
  value: string;
  error?: string | null;
  onChange: (v: string) => void;
  optional?: boolean;
  suggestions?: readonly string[];
  placeholder?: string;
}) {
  return (
    <FieldShell label={label} hint={hint} error={error} optional={optional}>
      {({ id, describedBy, invalid }) => (
        <>
          <span className={`k-amount${invalid ? ' k-amount--invalid' : ''}`}>
            <span className="k-amount__symbol" aria-hidden>
              {CURRENCY_SYMBOL[currency]}
            </span>
            <input
              id={id}
              name={name}
              className="k-input k-amount__input k-num"
              inputMode="decimal"
              autoComplete="off"
              spellCheck={false}
              placeholder={placeholder}
              value={value}
              aria-describedby={describedBy}
              aria-invalid={invalid || undefined}
              onChange={(e) => onChange(e.target.value)}
            />
            <span className="k-amount__code">{currency}</span>
          </span>
          {suggestions && (
            <span className="k-chips" role="group" aria-label={`Suggested amounts in ${currency}`}>
              {suggestions.map((s) => (
                <button key={s} type="button" className="k-chip" onClick={() => onChange(s)}>
                  {formatMinor(parseMinor(s), currency)}
                </button>
              ))}
            </span>
          )}
        </>
      )}
    </FieldShell>
  );
}

function rateText(c: DisplayCurrency): string {
  return `1 USDC = ${formatMinor(parseMinor(DEMO_RATES_PER_UNIT[c]), c)}`;
}

/** New entries to apply together, or null to keep everything as it is. */
type CurrencyChange = Pick<DraftInput, 'amount' | 'goal'> & { rateId?: string };

function RateChanged({ change }: { change: RateChange }) {
  return (
    <Notice tone="warning" live title="Check the new figures">
      {change.why === 'old'
        ? 'The exchange rate behind this draft was more than 48 hours old.'
        : 'This draft had no daily exchange rate yet.'}{' '}
      What you typed has not changed. The test USDC amounts now use the rate of {change.asOf} (WAT).
    </Notice>
  );
}

function RateUnavailable({ retry }: { retry: () => void }) {
  return (
    <Notice
      tone="warning"
      live
      title={ESTIMATE_UNAVAILABLE}
      action={
        <Button size="sm" variant="secondary" onClick={retry}>
          Try again
        </Button>
      }
    >
      Keo could not get a recent exchange rate, so it cannot work out the test USDC amount yet. What
      you typed is kept, and you can save the draft and finish later.
    </Notice>
  );
}

const conversionProblem = (why: ConversionProblem, to: DisplayCurrency): string =>
  why === 'large'
    ? `too large in ${to}. The most Keo accepts is ${maxEntryText(to)}.`
    : why === 'small'
      ? `too small to show in ${to}.`
      : 'not a valid amount.';

/** Asks before a switch of currency, and shows every converted amount before it is applied. */
function CurrencySwitch({
  input,
  to,
  practice,
  resolve,
}: {
  input: DraftInput;
  to: DisplayCurrency;
  practice: boolean;
  resolve: (change: CurrencyChange | null) => void;
}) {
  const { asked, retry } = useConversion(input, practice ? null : to);
  const from = input.currency;
  const inUse = { amount: input.type !== 'flexible', goal: input.type !== 'fixed' };
  // An entry kept from another contribution type counts too: a switch must not drop it unseen.
  const typedIn = (['amount', 'goal'] as const).filter((k) => input[k].trim() !== '');
  const proposed: Converted | null = practice
    ? convertEntry(input, to)
    : asked.status === 'ready'
      ? asked.figures.converted
      : null;
  const rate = asked.status === 'ready' ? asked.figures.rate : null;
  const problems = proposed
    ? typedIn.flatMap((k) => {
        const text = proposed[k];
        const why = proposed.problems[k] ?? (text && entryFits(text) ? null : 'large');
        return why ? [{ k, why }] : [];
      })
    : [];
  const usable = proposed !== null && problems.length === 0;
  const read = (text: string) => {
    try {
      return formatMinor(parseMinor(text), from);
    } catch {
      return text;
    }
  };
  return (
    <Notice
      tone="warning"
      live
      title={`Change from ${from} to ${to}?`}
      action={
        <div className="k-row">
          {usable && (
            <Button
              size="sm"
              onClick={() =>
                resolve({
                  amount: proposed.amount ?? '',
                  goal: proposed.goal ?? '',
                  ...(rate ? { rateId: rate.id } : {}),
                })
              }
            >
              Convert my amounts
            </Button>
          )}
          {asked.status === 'unavailable' && (
            <Button size="sm" onClick={retry}>
              Try again
            </Button>
          )}
          <Button size="sm" variant="secondary" onClick={() => resolve({ amount: '', goal: '' })}>
            Clear and re-enter
          </Button>
          <Button size="sm" variant="ghost" onClick={() => resolve(null)}>
            Keep {from}
          </Button>
        </div>
      }
    >
      {usable ? (
        <>
          {typedIn.map((k) => (
            <span key={k} className="k-convert k-num">
              {k === 'amount' ? 'Amount' : 'Goal'}
              {inUse[k] ? '' : ' (not used by this type)'}: {read(input[k])} becomes{' '}
              <strong>{formatMinor(parseMinor(proposed[k]!), to)}</strong>
            </span>
          ))}
          <span className="k-convert">
            {practice ? (
              'At the example rate, not a market rate.'
            ) : (
              <RateSource asOf={rate?.asOf ?? null} />
            )}{' '}
          </span>
          Nothing changes until you choose.
        </>
      ) : asked.status === 'unavailable' ? (
        `${asked.message}`
      ) : asked.status === 'loading' ? (
        'Working out the new amounts…'
      ) : (
        <>
          {problems.map(({ k, why }) => (
            <span key={k} className="k-convert">
              {k === 'amount' ? 'Amount' : 'Goal'}
              {inUse[k] ? '' : ' (not used by this type)'}: {conversionProblem(why, to)}
            </span>
          ))}
          What you typed has not changed. Correct it first, keep {from}, or clear it.
        </>
      )}
    </Notice>
  );
}

function StepContributions({
  input,
  errors,
  update,
  changeCurrency,
  pendingCurrency,
  resolveCurrency,
  money,
  rateChange,
}: StepProps & {
  changeCurrency: (c: DisplayCurrency) => void;
  pendingCurrency: DisplayCurrency | null;
  resolveCurrency: (change: CurrencyChange | null) => void;
  money: Money;
  rateChange: RateChange | null;
}) {
  const { type, currency } = input;
  const { eco } = money;
  const members = expectedMembersOf(input);
  if (money.practice)
    return (
      <PracticeAmounts
        input={input}
        errors={errors}
        update={update}
        changeCurrency={changeCurrency}
        switchPrompt={
          pendingCurrency && (
            <CurrencySwitch input={input} to={pendingCurrency} practice resolve={resolveCurrency} />
          )
        }
      />
    );
  return (
    <div className="k-stack">
      <RadioCards
        legend="How should people contribute?"
        hideLegend
        name="type"
        value={type}
        onChange={(v) => update({ type: v })}
        options={TYPE_OPTIONS}
      />

      <div className="k-stack" style={{ ['--gap' as string]: 'var(--space-2)' }}>
        <Segmented
          legend="You are entering amounts in"
          hideLegend={false}
          name="currency"
          value={currency}
          onChange={changeCurrency}
          options={DISPLAY_CURRENCIES.map((c) => ({ value: c, label: c }))}
        />
        <p className="k-small k-muted">
          {CURRENCY_NAMES[currency]}. People can view the collection in their own currency later.
          Keo collects in test USDC, a digital dollar.
        </p>
      </div>

      {pendingCurrency && (
        <CurrencySwitch
          input={input}
          to={pendingCurrency}
          practice={money.practice}
          resolve={resolveCurrency}
        />
      )}

      {type !== 'flexible' ? (
        <AmountInput
          name="amount"
          label={type === 'fixed' ? 'Amount each person pays' : 'Minimum contribution'}
          currency={currency}
          value={input.amount}
          onChange={(v) => update({ amount: v })}
          error={errors.amount}
          suggestions={AMOUNT_SUGGESTIONS[currency]}
          hint={
            type === 'fixed'
              ? 'Everyone is asked for this amount. Part-payments add up until it is covered.'
              : 'Members can give more than this. Payments add up for each person.'
          }
        />
      ) : (
        <Notice tone="info">
          People choose their own amount. Nobody owes anything, and Keo does not ask for a fixed
          sum. The smallest payment Keo accepts is 0.01 USDC.
        </Notice>
      )}

      {type !== 'fixed' && (
        <AmountInput
          name="goal"
          label="Fundraising goal"
          placeholder="No goal"
          optional
          currency={currency}
          value={input.goal}
          onChange={(v) => update({ goal: v })}
          error={errors.goal}
          hint="A goal helps everyone see progress. You can receive more than your goal, and you don't need to reach it before sending the money."
        />
      )}

      {rateChange && <RateChanged change={rateChange} />}
      {money.status === 'unavailable' && <RateUnavailable retry={money.retry} />}
      {money.status === 'loading' && (
        <p className="k-small k-muted" role="status">
          Working out the test USDC amount…
        </p>
      )}
      {eco && (
        <Card className="k-stack k-calc" aria-live="polite">
          <h3 className="k-calc__title">What this means</h3>
          {eco.enteredMinor !== null &&
            eco.amountBase !== null &&
            eco.expectedTotalMinor !== null && (
              <SummaryList
                items={[
                  {
                    term: type === 'fixed' ? 'Each person pays' : 'Minimum each',
                    detail: formatMinor(eco.enteredMinor, currency),
                  },
                  {
                    term: type === 'fixed' ? 'Exact amount per person' : 'Exact minimum per person',
                    detail: settle(eco.amountBase),
                  },
                  {
                    term:
                      type === 'fixed'
                        ? 'Expected total'
                        : 'Expected if everyone gives the minimum',
                    detail: (
                      <>
                        {formatMinor(eco.expectedTotalMinor, currency)}
                        <span className="k-summary__sub">
                          {members} × {formatMinor(eco.enteredMinor, currency)}
                        </span>
                      </>
                    ),
                    emphasis: true,
                  },
                  {
                    term: type === 'fixed' ? 'Exact expected total' : 'Exact total at the minimum',
                    detail: settle(eco.baselineBase as bigint),
                  },
                ]}
              />
            )}
          {type === 'flexible' && (
            <p className="k-small">
              No expected total. Keo will show what has been raised and how many people gave.
            </p>
          )}
          {eco.goalBase !== null && eco.goalMinor !== null && (
            <p className="k-small">
              Goal: <strong>{formatMinor(eco.goalMinor, currency)}</strong> ({settle(eco.goalBase)}
              ). A target, not a requirement.
            </p>
          )}
          {money.source && <p className="k-small k-muted">{money.source}</p>}
          <Disclosure summary="What does this mean?">
            <div className="k-stack k-small">
              <p>
                Keo collects in test USDC, a digital dollar that holds no real value on the test
                network. You typed amounts in {CURRENCY_NAMES[currency]}; Keo converts them once and
                fixes the USDC amount when the terms are locked.
              </p>
              <p>
                The rate is a daily reference rate, not an offer to exchange money. Test USDC is
                counted as US dollars for this. Amounts you require are rounded up to the next
                0.0000001 USDC so the requirement is always covered.
              </p>
              <p>
                Keo does not exchange money, take bank transfers or pay out{' '}
                {CURRENCY_NAMES[currency].toLowerCase()}.
              </p>
            </div>
          </Disclosure>
        </Card>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------ step 3
function StepRecipient({ input, errors, update, practice }: SetupProps) {
  const organizerName = useAccount()?.displayName ?? ORGANIZER;
  return (
    <div className="k-stack">
      <RadioCards
        legend="Who should receive the money?"
        hideLegend
        name="recipientKind"
        value={input.recipientKind}
        onChange={(v) => update({ recipientKind: v })}
        options={
          practice
            ? [
                { value: 'other', label: 'Someone else' },
                { value: 'self', label: 'Myself', description: organizerName },
              ]
            : [
                {
                  value: 'other',
                  label: 'Someone else',
                  icon: Users,
                  description:
                    "You'll organize the collection. The money will go directly to the person you choose.",
                },
                {
                  value: 'self',
                  label: 'Myself',
                  icon: UserRound,
                  description: "You'll organize the collection and receive the money yourself.",
                },
              ]
        }
      />
      {errors.recipientKind && (
        <Notice tone="danger" live>
          {errors.recipientKind}
        </Notice>
      )}
      {input.recipientKind === 'other' ? (
        <div className="k-stack">
          <TextField
            label="Recipient's name"
            name="recipientName"
            value={input.recipientName}
            onChange={(e) => update({ recipientName: e.target.value })}
            error={errors.recipientName}
            hint={
              practice
                ? 'Send them a private invitation. Nobody can pay until they accept and you open the collection.'
                : 'The name your group knows them by. You can share their private invitation yourself, so Keo does not need their phone number or email.'
            }
            autoComplete="off"
            required={false}
            aria-required="true"
          />
          {!practice && (
            <Notice tone="info" title="They have to agree first">
              You send {input.recipientName.trim() || 'them'} a private invitation to review and
              accept. Nobody can contribute until they do. You never need a wallet address or any
              technical details.
            </Notice>
          )}
        </div>
      ) : practice ? (
        <p className="k-setup-note">
          Everyone will see that you organize and receive the money. Accept as recipient first, then
          open the collection.
        </p>
      ) : (
        <div className="k-stack">
          <Card className="k-stack">
            <p className="k-eyebrow">Recipient</p>
            <p>
              <strong>{organizerName} (you)</strong> will receive the money.
            </p>
          </Card>
          <Notice tone="info" title="You do both roles, but in two steps">
            There is no invitation and no check code. You accept the collection as the recipient
            first, and then, as organizer, you open it. Contributors can see that you are both.
          </Notice>
        </div>
      )}
      {practice && <Schedule practice input={input} errors={errors} update={update} />}
    </div>
  );
}

// ------------------------------------------------------------------------------ step 4
function StepReview({
  input,
  errors,
  update,
  edit,
  signedIn,
  money,
  rateChange,
}: StepProps & {
  edit: (n: StepNumber) => void;
  signedIn: boolean;
  money: Money;
  rateChange: RateChange | null;
}) {
  const organizerName = useAccount()?.displayName ?? ORGANIZER;
  const { eco } = money;
  const deadline = parseLocalDeadline(input.deadlineLocal, input.timeZone);
  const self = input.recipientKind === 'self';
  const recipient = recipientLabel(input, organizerName);
  const members = expectedMembersOf(input);
  const section = (title: string, items: { term: string; detail: ReactNode }[], n: StepNumber) => (
    <section className="k-lastlook__part">
      <div className="k-row k-between">
        <div className="k-row">
          {n === 1 && <CoverArt data={input} />}
          <h3 className="k-card-title">{title}</h3>
        </div>
        <Button
          variant="ghost"
          size="sm"
          icon={Pencil}
          onClick={() => edit(n)}
          aria-label={`Edit ${title.toLowerCase()}`}
        >
          Edit
        </Button>
      </div>
      <SummaryList items={items} />
    </section>
  );
  const exact = (minor: bigint, base: bigint) => (
    <>
      {formatMinor(minor, input.currency)}
      <span className="k-summary__sub">Exactly {settle(base)}</span>
    </>
  );
  return (
    <div className="k-stack">
      {rateChange && <RateChanged change={rateChange} />}
      {money.status === 'unavailable' && <RateUnavailable retry={money.retry} />}
      {!signedIn ? (
        <PracticeReview input={input} eco={eco} source={money.source} edit={edit} />
      ) : (
        <Card className="k-lastlook" pad={false}>
          {section(
            'Collection',
            [
              { term: 'Title', detail: input.title.trim() },
              ...(input.description.trim()
                ? [{ term: 'Description', detail: input.description.trim() }]
                : []),
              ...(input.occasion ? [{ term: 'Occasion', detail: input.occasion }] : []),
              { term: 'Organizer', detail: `${organizerName} (you)` },
              { term: 'Contributors expected', detail: String(members ?? '') },
              {
                term: 'Closes',
                detail: deadline === null ? '' : formatDeadline(deadline, input.timeZone),
              },
            ],
            1,
          )}
          {section(
            'Contributions',
            [
              { term: 'Type', detail: TYPE_COPY[input.type].name },
              ...(eco?.enteredMinor != null && eco.amountBase != null
                ? [
                    {
                      term: input.type === 'fixed' ? 'Each person pays' : 'Minimum contribution',
                      detail: exact(eco.enteredMinor, eco.amountBase),
                    },
                    {
                      term: input.type === 'fixed' ? 'Expected total' : 'Expected at the minimum',
                      detail: exact(eco.expectedTotalMinor as bigint, eco.baselineBase as bigint),
                    },
                  ]
                : [
                    {
                      term: 'Amount',
                      detail:
                        input.type === 'flexible'
                          ? 'Everyone chooses'
                          : money.status === 'loading'
                            ? 'Working out the test USDC amount…'
                            : `${CURRENCY_SYMBOL[input.currency]}${input.amount.trim()} (test USDC amount not known yet)`,
                    },
                  ]),
              ...(eco?.goalBase != null && eco.goalMinor != null
                ? [
                    {
                      term: 'Goal (not a requirement)',
                      detail: exact(eco.goalMinor, eco.goalBase),
                    },
                  ]
                : []),
              ...(money.source ? [{ term: 'Rate used', detail: money.source }] : []),
            ],
            2,
          )}
          {section(
            'Recipient',
            [
              { term: 'Money goes to', detail: recipient },
              {
                term: 'Before it opens',
                detail: self
                  ? 'You accept as recipient, then open the collection'
                  : `${recipient} accepts a private invitation`,
              },
            ],
            3,
          )}
        </Card>
      )}

      <Notice tone="warning" title="The next step locks these terms">
        To change them afterwards you would copy them into a new draft. The recipient cannot be
        changed once the collection opens.
      </Notice>
      <Checkbox
        name="acknowledged"
        checked={input.acknowledged}
        onChange={(e) => update({ acknowledged: e.target.checked })}
        aria-invalid={errors.acknowledged ? true : undefined}
        label={
          self
            ? 'I am the recipient, and I understand these terms will be locked.'
            : `The money should go to ${recipient}, and I understand these terms will be locked.`
        }
      />
      {errors.acknowledged && (
        <p className="k-field__error" role="alert">
          <Lock aria-hidden size={16} />
          <span>{errors.acknowledged}</span>
        </p>
      )}
      {signedIn ? (
        <p className="k-small k-muted">
          Locking saves these terms to your Keo account.{' '}
          {self
            ? 'Next, you use your passkey twice: once to accept as the recipient and once to open the collection.'
            : 'Next, you send the recipient a private invitation. Once they accept, you open the collection.'}{' '}
          Only test money is involved.
        </p>
      ) : (
        <p className="k-small k-muted">
          Nothing is sent to the Stellar network.{' '}
          <Link href="/sign-in?mode=create">Create an account</Link> to run a real test collection.
        </p>
      )}
    </div>
  );
}
