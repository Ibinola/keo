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
  WEDDING_CAPTURED_AT,
  type CollectionType,
  type DisplayCurrency,
} from '@keo/shared';
import { CoverPicker } from './CoverPicker';
import { CoverArt } from './CoverArt';
import { freezeTerms } from '../../app/(app)/create/actions';
import {
  AMOUNT_SUGGESTIONS,
  apply,
  computeEconomics,
  convertEntry,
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
import { api, ApiError } from '../../lib/api';
import { CURRENCY_NAMES, TYPE_COPY } from '../../lib/present';
import { Button, LinkButton } from '../ui/Button';
import { RadioCards, Segmented } from '../ui/Choice';
import { Card, Notice, SummaryList } from '../ui/Display';
import { Checkbox, FieldShell, SelectField, TextField } from '../ui/Field';
import { useToast } from '../ui/Interactive';
import { Disclosure } from '../ui/Keo';
import { LoadingCard, StatePanel } from '../ui/States';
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

export function CreateFlow() {
  const router = useRouter();
  const params = useSearchParams();
  const toast = useToast();
  const account = useAccount();
  const drafts = useDrafts();
  const urlDraft = params.get('draft');
  const [createdId, setCreatedId] = useState<string | null>(null);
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
      <PracticeGuide id={stored?.id ?? null} as="organizer" />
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
        onCreated={setCreatedId}
      />
    </>
  );
}

type Router = ReturnType<typeof useRouter>;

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
  const [input, setInput] = useState<DraftInput>(() => stored?.input ?? emptyInput());
  const [errors, setErrors] = useState<Errors>({});
  const [showErrors, setShowErrors] = useState(false);
  const [saved, setSaved] = useState<string>(() => JSON.stringify(stored?.input ?? emptyInput()));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingCurrency, setPendingCurrency] = useState<DisplayCurrency | null>(null);
  const idRef = useRef<string | null>(stored?.id ?? null);
  const revRef = useRef<number>(stored?.revision ?? 0);
  const reachedRef = useRef<StepNumber>(stored?.step ?? 1);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const busyRef = useRef(false);
  const account = useAccount();
  const sync = useDraftSync();

  // A new draft takes the browser's own time zone.
  useEffect(() => {
    if (stored) return;
    const timeZone = browserZone();
    setInput((i) => ({ ...i, timeZone }));
    setSaved(JSON.stringify({ ...emptyInput(), timeZone }));
  }, [stored]);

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
    setInput((i) => ({ ...i, ...patch }));
    if (showErrors)
      setErrors((e) => {
        const next = { ...e };
        for (const k of Object.keys(patch)) delete next[k as keyof Errors];
        return next;
      });
  };

  const focusFirst = (e: Errors) => {
    const first = Object.keys(e)[0];
    if (!first) return;
    window.setTimeout(() => {
      const el = document.querySelector<HTMLElement>(`[name="${first}"]`);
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
    if (step === 1) return;
    guard(() => {
      const d = persist(step);
      go((step - 1) as StepNumber, d.id);
    });
  };

  const onContinue = () => {
    const e = validateStep(step, input, Date.now());
    setErrors(e);
    setShowErrors(true);
    if (Object.keys(e).length) {
      focusFirst(e);
      return;
    }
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
      // record owned by this account. Off-chain only; nothing is sent to the recipient yet.
      try {
        const d0 = persist(4);
        await flushDrafts();
        const cur = getDraft(d0.id) as Draft;
        const r = await api<
          | { ok: true; collectionId: string }
          | { ok: false; step: StepNumber | null; message: string }
        >(`/api/drafts/${cur.id}/lock`, {
          method: 'POST',
          body: { expectedRevision: cur.revision },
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
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (step === 4) void onFinish();
        else onContinue();
      }}
    >
      <p className="k-create__eyebrow k-small">
        <span className="k-create__eyebrow-dot" aria-hidden="true" />
        Step {step} of {STEPS.length}
      </p>
      <Progress
        step={step}
        reached={reachedRef.current}
        onGo={(n) => guard(() => go(n, persist(step).id))}
      />
      <p className="k-create__saved k-small k-muted" aria-live="polite">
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
      </p>
      <h2 ref={headingRef} tabIndex={-1} className="k-create__heading">
        {step === 1 && 'Tell us about the collection'}
        {step === 2 && 'How should people contribute?'}
        {step === 3 && 'Who should receive the money?'}
        {step === 4 && 'Check everything before you continue'}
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

      {step === 1 && <StepDetails input={input} errors={errors} update={update} />}
      {step === 2 && (
        <StepContributions
          input={input}
          errors={errors}
          update={update}
          changeCurrency={changeCurrency}
          pendingCurrency={pendingCurrency}
          resolveCurrency={(mode) => {
            const to = pendingCurrency;
            setPendingCurrency(null);
            if (!to || mode === 'cancel') return;
            update(
              mode === 'convert'
                ? { currency: to, ...convertEntry(input, to) }
                : { currency: to, amount: '', goal: '' },
            );
          }}
        />
      )}
      {step === 3 && <StepRecipient input={input} errors={errors} update={update} />}
      {step === 4 && (
        <StepReview
          input={input}
          errors={errors}
          update={update}
          edit={(n) => guard(() => go(n, persist(4).id))}
          signedIn={account !== null}
        />
      )}

      <div className="k-create__actions">
        <div className="k-create__actions-main">
          {step < 4 ? (
            <Button type="submit" iconEnd={ArrowRight} block>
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
                  : `Create recipient invitation`}
            </Button>
          )}
        </div>
        <div className="k-create__actions-side">
          {step > 1 && (
            <Button variant="ghost" icon={ArrowLeft} onClick={onBack}>
              Back
            </Button>
          )}
          <Button variant="outline" icon={Save} onClick={onSave}>
            Save draft
          </Button>
        </div>
      </div>
      <p className="k-small k-muted">
        <Link href="/collections">Leave without finishing</Link>
        {dirty ? ' (your latest changes are not saved yet)' : ''}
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
function StepDetails({ input, errors, update }: StepProps) {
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
    <div className="k-stack">
      <TextField
        label="Collection title"
        name="title"
        value={input.title}
        onChange={(e) => update({ title: e.target.value })}
        error={errors.title}
        hint={`For example: ${TITLE_EXAMPLES.join(', ')}`}
        autoComplete="off"
        required={false}
        aria-required="true"
        enterKeyHint="next"
      />
      <TextArea
        label="Description"
        name="description"
        value={input.description}
        onChange={(v) => update({ description: v })}
        error={errors.description}
        hint={`A line or two so people know what this is for. Up to ${MAX_DESCRIPTION} characters.`}
      />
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
      <CoverPicker input={input} update={update} />
      <TextField
        label="How many people do you expect to contribute?"
        name="expectedMembers"
        inputMode="numeric"
        autoComplete="off"
        value={input.expectedMembers}
        onChange={(e) => update({ expectedMembers: e.target.value })}
        error={errors.expectedMembers}
        hint="Used to plan and to show progress, for example 12 of 20 contributed. It does not stop anyone else from joining. If you plan to contribute too, include yourself in this number."
        required={false}
        aria-required="true"
        className="k-input--short"
      />
      <TextField
        label="Closing date and time"
        name="deadlineLocal"
        type="datetime-local"
        value={input.deadlineLocal}
        onChange={(e) => update({ deadlineLocal: e.target.value })}
        error={errors.deadlineLocal}
        hint={
          <>
            Shown in your time zone: {zone} ({input.timeZone}).
            {deadline !== null && !errors.deadlineLocal && (
              <>
                {' '}
                <strong>{formatDeadline(deadline, input.timeZone)}</strong>.
              </>
            )}{' '}
            After this, Keo takes no new payments here. Money already in it can still be sent to the
            recipient. You cannot change this date later. How long the recipient has to accept their
            invitation is separate.
          </>
        }
        required={false}
        aria-required="true"
      />
    </div>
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

function StepContributions({
  input,
  errors,
  update,
  changeCurrency,
  pendingCurrency,
  resolveCurrency,
}: StepProps & {
  changeCurrency: (c: DisplayCurrency) => void;
  pendingCurrency: DisplayCurrency | null;
  resolveCurrency: (m: 'convert' | 'clear' | 'cancel') => void;
}) {
  const { type, currency } = input;
  const eco = useMemo(() => {
    if (Object.keys(validateStep(2, input, 0)).length) return null;
    try {
      return computeEconomics(input);
    } catch {
      return null;
    }
  }, [input]);
  const members = expectedMembersOf(input);
  const preview = pendingCurrency ? convertEntry(input, pendingCurrency) : null;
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
        <Notice
          tone="warning"
          live
          title={`Change from ${currency} to ${pendingCurrency}?`}
          action={
            <div className="k-row">
              <Button size="sm" onClick={() => resolveCurrency('convert')}>
                Convert my amounts
              </Button>
              <Button size="sm" variant="outline" onClick={() => resolveCurrency('clear')}>
                Clear and re-enter
              </Button>
              <Button size="sm" variant="ghost" onClick={() => resolveCurrency('cancel')}>
                Keep {currency}
              </Button>
            </div>
          }
        >
          Your numbers are in {currency}. Converting keeps the same value at the example rate
          {preview?.amount
            ? `: ${formatMinor(parseMinor(input.amount), currency)} becomes ${formatMinor(parseMinor(preview.amount), pendingCurrency)}`
            : ''}
          . Keo will not simply swap the symbol.
        </Notice>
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
                    detail: `${formatMinor(eco.expectedTotalMinor, currency)} (${members} × ${formatMinor(eco.enteredMinor, currency)})`,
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
          <Disclosure summary="What does this mean?">
            <div className="k-stack k-small">
              <p>
                Keo collects in test USDC, a digital dollar that holds no real value on the test
                network. You typed amounts in {CURRENCY_NAMES[currency]}; Keo converts them once,
                now, and fixes the USDC amount when the invitation is sent.
              </p>
              <p>
                Rate used: {rateText(currency)}. {DEMO_RATE_LABEL}, captured{' '}
                {new Date(WEDDING_CAPTURED_AT).toLocaleDateString('en-GB', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                  timeZone: 'UTC',
                })}
                . It is not a live exchange rate. Amounts you require are rounded up to the next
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
function StepRecipient({ input, errors, update }: StepProps) {
  const organizerName = useAccount()?.displayName ?? ORGANIZER;
  return (
    <div className="k-stack">
      <RadioCards
        legend="Who should receive the money?"
        hideLegend
        name="recipientKind"
        value={input.recipientKind}
        onChange={(v) => update({ recipientKind: v })}
        options={[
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
        ]}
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
            hint="The name your group knows them by. You can share their private invitation yourself, so Keo does not need their phone number or email."
            autoComplete="off"
            required={false}
            aria-required="true"
          />
          <Notice tone="info" title="They have to agree first">
            After you send the invitation, {input.recipientName.trim() || 'they'} reviews the
            collection and accepts it. Nobody can contribute until they do. You never need a wallet
            address or any technical details.
          </Notice>
        </div>
      ) : (
        <div className="k-stack">
          <Card className="k-stack">
            <p className="k-eyebrow">Recipient</p>
            <p>
              <strong>{organizerName} (you)</strong> will receive the money.
            </p>
          </Card>
          <Notice tone="info" title="You do both roles, but in two steps">
            There is no separate invitation and no check code. You still accept the collection as
            the recipient first, and then, as organizer, you open it. Keo does not describe this as
            approved by someone independent.
          </Notice>
        </div>
      )}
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
}: StepProps & { edit: (n: StepNumber) => void; signedIn: boolean }) {
  const organizerName = useAccount()?.displayName ?? ORGANIZER;
  const eco = useMemo(() => {
    try {
      return computeEconomics(input);
    } catch {
      return null;
    }
  }, [input]);
  const deadline = parseLocalDeadline(input.deadlineLocal, input.timeZone);
  const self = input.recipientKind === 'self';
  const recipient = recipientLabel(input, organizerName);
  const members = expectedMembersOf(input);
  const section = (
    title: string,
    items: { term: string; detail: ReactNode; emphasis?: boolean }[],
    n: StepNumber,
  ) => (
    <Card className="k-stack k-review">
      <div className="k-row k-between">
        <h3 className="k-review__title">{title}</h3>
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
    </Card>
  );
  return (
    <div className="k-stack">
      <CoverArt data={input} />
      {section(
        'Collection',
        [
          { term: 'Title', detail: input.title.trim() },
          ...(input.description.trim()
            ? [{ term: 'Description', detail: input.description.trim() }]
            : []),
          ...(input.occasion ? [{ term: 'Occasion', detail: input.occasion }] : []),
          { term: 'Organizer', detail: `${organizerName} (you)` },
          { term: 'Expected contributors', detail: String(members ?? '') },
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
                  detail: formatMinor(eco.enteredMinor, input.currency),
                },
                { term: 'Exact amount', detail: `${settle(eco.amountBase)} each` },
                {
                  term: input.type === 'fixed' ? 'Expected total' : 'Expected at the minimum',
                  detail: `${formatMinor(eco.expectedTotalMinor as bigint, input.currency)} (${settle(eco.baselineBase as bigint)})`,
                  emphasis: true,
                },
              ]
            : [{ term: 'Amount', detail: 'Everyone chooses' }]),
          ...(eco?.goalBase != null && eco.goalMinor != null
            ? [
                {
                  term: 'Goal (not a requirement)',
                  detail: `${formatMinor(eco.goalMinor, input.currency)} (${settle(eco.goalBase)})`,
                },
              ]
            : []),
          {
            term: 'Rate used',
            detail: `${rateText(input.currency)}. ${DEMO_RATE_LABEL}`,
          },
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

      <Notice tone="warning" title="What gets locked, and when">
        {self
          ? 'After you accept as recipient, these collection terms are locked. You can still duplicate them into a new draft.'
          : 'After you send the invitation, these collection terms are locked. You can still duplicate them into a new draft.'}{' '}
        Until then you can edit freely or save this as a draft. The recipient cannot be changed
        after the collection opens.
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
            ? 'Next, you approve twice with your passkey: once to receive the money and once to open the collection.'
            : 'Next, you send the recipient a private invitation. Once they accept, you open the collection.'}{' '}
          Only test money is involved.
        </p>
      ) : (
        <p className="k-small k-muted">
          You are not signed in, so this is a simulation kept in this browser: nothing reaches the
          Stellar test network. <Link href="/sign-in?mode=create">Create an account</Link> to run a
          real test collection.
        </p>
      )}
    </div>
  );
}
