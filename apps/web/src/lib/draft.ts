// Organizer draft model and validation (Prompt 13C). Pure and framework-free so the browser form
// and the server action run the SAME rules. Money uses @keo/shared only: strict parsing, integer
// arithmetic, D08 rounding. Nothing here is persisted or sent; see draft-store.ts and
// app/(app)/create/actions.ts.
import {
  CIRCLE_TESTNET_USDC,
  crossMinor,
  dailyRate,
  demoRate,
  displayMinorFromBase,
  formatDecimal,
  formatMinor,
  groupDigits,
  KeoError,
  minimumGuidedContribution,
  parseMinor,
  requiredBaseFromEntered,
  transition,
  usdConvention,
  WEDDING_CAPTURED_AT,
  type CollectionEvent,
  type CollectionState,
  type CollectionType,
  type DisplayCurrency,
  type FxObservation,
  type RateSnapshot,
} from '@keo/shared';
import { amountErrorMessage } from './present';

export const DRAFT_VERSION = 1;
export const ORGANIZER = 'Dorcas';
export const ASSET = CIRCLE_TESTNET_USDC;

export const OCCASIONS = [
  'Wedding',
  'Birthday',
  'Family support',
  'Medical support',
  'Community project',
  'Group gift',
  'Other',
] as const;
export type Occasion = (typeof OCCASIONS)[number];

export const STEPS = [
  { n: 1, name: 'Details' },
  { n: 2, name: 'Contributions' },
  { n: 3, name: 'Recipient' },
  { n: 4, name: 'Review' },
] as const;
export type StepNumber = 1 | 2 | 3 | 4;

export const AMOUNT_SUGGESTIONS: Record<DisplayCurrency, readonly string[]> = {
  NGN: ['1000', '2000', '5000', '10000'],
  GBP: ['5', '10', '20', '50'],
  USD: ['5', '10', '25', '50'],
  EUR: ['5', '10', '20', '50'],
};

export const TITLE_EXAMPLES = ["Nafiu's wedding", "Mama's 70th birthday", 'Church roof fund'];

// Limits. Expected contributors and deadline follow the terms and factory limits in @keo/shared
// (terms.ts: 1 to 100,000 members; factory: deadline within 5 years).
export const MIN_EXPECTED = 1;
export const MAX_EXPECTED = 100_000;
export const MAX_TITLE = 120;
export const MAX_DESCRIPTION = 500;
export const MAX_NAME = 60;
export const MAX_ENTERED_MAJOR = 1_000_000_000n; // one billion in the entry currency
const FIVE_YEARS_MS = 5 * 365 * 86_400_000;
export const MIN_LEAD_MS = 60 * 60_000; // the closing time must be at least an hour away
export const INVITATION_DAYS = 7; // organizer-side invitation validity (offer maximum is 30 days)

import { validCover } from './covers';
export interface DraftInput {
  cover?: string | undefined;
  title: string;
  description: string;
  occasion: Occasion | '';
  expectedMembers: string;
  /** Local wall-clock "YYYY-MM-DDTHH:mm" in `timeZone`. */
  deadlineLocal: string;
  timeZone: string;
  type: CollectionType;
  currency: DisplayCurrency;
  amount: string;
  goal: string;
  recipientKind: 'other' | 'self';
  recipientName: string;
  acknowledged: boolean;
  /**
   * Account drafts only (D73): the stored daily-rate snapshot behind the test USDC figures the
   * organizer last saw. Missing in a practice draft (demo rate), in a draft from before daily
   * rates and in a copy: those get today's figures, which the organizer then has to look at.
   */
  rateId?: string | undefined;
}

export const RATE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function emptyInput(timeZone = 'Africa/Lagos'): DraftInput {
  return {
    title: '',
    description: '',
    occasion: '',
    expectedMembers: '',
    deadlineLocal: '',
    timeZone,
    type: 'minimum',
    currency: 'NGN',
    amount: '',
    goal: '',
    recipientKind: 'other',
    recipientName: '',
    acknowledged: false,
  };
}

/**
 * The form for a new collection based on an earlier one (D67). Only what the organizer wrote is
 * copied, field by field, so nothing about the old collection's people, approvals or money can
 * come along. The recipient, the closing date and the confirmation always start empty.
 */
export function copyInput(i: DraftInput): DraftInput {
  return {
    ...emptyInput(i.timeZone),
    title: i.title,
    description: i.description,
    occasion: i.occasion,
    ...(i.cover === undefined ? {} : { cover: i.cover }),
    expectedMembers: i.expectedMembers,
    type: i.type,
    currency: i.currency,
    amount: i.amount,
    goal: i.goal,
  };
}

// ----------------------------------------------------------------------------------- time

/** Add calendar days in the saved draft zone, even across a daylight-saving change. */
export function closingShortcut(days: number, timeZone: string, nowMs: number) {
  const local = new Date(nowMs + zoneOffsetMs(nowMs, timeZone));
  local.setUTCDate(local.getUTCDate() + days);
  return local.toISOString().slice(0, 10) + 'T18:00';
}

/** Offset (ms) of `timeZone` from UTC at the UTC instant `at`. */
function zoneOffsetMs(at: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(at));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second'),
  );
  return asUtc - Math.floor(at / 1000) * 1000;
}

export function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** "2027-01-15T18:00" in `timeZone` to epoch milliseconds, or null when malformed or not real. */
export function parseLocalDeadline(local: string, timeZone: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m || !isTimeZone(timeZone)) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number) as [number, number, number, number, number];
  const naive = Date.UTC(y, mo - 1, d, h, mi);
  const check = new Date(naive);
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== mo - 1 ||
    check.getUTCDate() !== d ||
    check.getUTCHours() !== h
  )
    return null;
  let guess = naive - zoneOffsetMs(naive, timeZone);
  guess = naive - zoneOffsetMs(guess, timeZone); // second pass handles daylight-saving edges
  return guess;
}

/** "Fri, 1 Jan 2027, 18:00 WAT". Lagos time is named the way Nigerians name it, not as an offset. */
export function formatDeadline(unixMs: number, timeZone: string): string {
  const text = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(new Date(unixMs));
  return timeZone === 'Africa/Lagos' ? text.replace('GMT+1', 'WAT') : text;
}

export function formatDay(unixMs: number, timeZone = 'Africa/Lagos'): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(unixMs));
}

// -------------------------------------------------------------------------------- validation

export type Errors = Partial<Record<keyof DraftInput | 'goal' | 'amount', string>>;

// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
const LONE_SURROGATE_RE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

function textProblem(raw: string, max: number, what: string, required: boolean): string | null {
  if (LONE_SURROGATE_RE.test(raw) || CONTROL_RE.test(raw))
    return `${what} has characters Keo cannot use.`;
  const t = raw.normalize('NFC').trim();
  if (required && t.length === 0) return `Enter ${what.toLowerCase()}.`;
  if ([...t].length > max) return `${what} can be at most ${max} characters.`;
  return null;
}

export function expectedMembersOf(input: DraftInput): number | null {
  const t = input.expectedMembers.trim();
  if (!/^[1-9]\d{0,5}$/.test(t)) return null;
  const n = Number(t);
  return n >= MIN_EXPECTED && n <= MAX_EXPECTED ? n : null;
}

/**
 * Why an expected-contributors entry is not usable, or null when it is. The text is never
 * "repaired": 2.5 is refused, it must not turn into 25 (Prompt 13D correction).
 */
export function expectedMembersProblem(raw: string): string | null {
  const t = raw.trim();
  const range = `Enter a whole number from ${MIN_EXPECTED} to ${MAX_EXPECTED.toLocaleString('en-GB')}.`;
  if (t === '') return `How many people do you expect? ${range}`;
  if (/[.,]/.test(t) && /^[\d.,]+$/.test(t))
    return `People come in whole numbers, so ${t} will not work. ${range}`;
  if (!/^\d+$/.test(t)) return `Use digits only, for example 20. ${range}`;
  if (/^0/.test(t) && Number(t) > 0) return `Remove the leading zero. ${range}`;
  if (Number(t) < MIN_EXPECTED || t.length > 6 || Number(t) > MAX_EXPECTED) return range;
  return null;
}

function parseEntry(
  text: string,
  currency: DisplayCurrency,
  what: string,
): { ok: true; minor: bigint } | { ok: false; message: string } {
  let minor: bigint;
  try {
    minor = parseMinor(text);
  } catch (e) {
    return { ok: false, message: amountErrorMessage(e instanceof KeoError ? e.code : '') };
  }
  if (minor > MAX_ENTRY_MINOR)
    return {
      ok: false,
      message: `${what} is too large. Keep it under ${maxEntryText(currency)}.`,
    };
  return { ok: true, minor };
}

/**
 * `rate` decides only the smallest-amount check. The default is the labelled demo rate of a practice
 * draft; null skips that check, for an account draft whose figures come from the server.
 */
export function validateStep(
  step: StepNumber,
  i: DraftInput,
  nowMs: number,
  rate: RateSnapshot | null = practiceRate(i.currency),
  layout: 'account' | 'practice' = 'account',
): Errors {
  const e: Errors = {};
  if (step === 1) {
    const t = textProblem(i.title, MAX_TITLE, 'Collection title', true);
    if (t) e.title = t;
    const d = textProblem(i.description, MAX_DESCRIPTION, 'Description', false);
    if (d) e.description = d;
    if (i.occasion !== '' && !(OCCASIONS as readonly string[]).includes(i.occasion))
      e.occasion = 'Choose one of the listed occasions.';
  }
  if (step === (layout === 'practice' ? 3 : 1)) {
    const em = expectedMembersProblem(i.expectedMembers);
    if (em) e.expectedMembers = em;
    if (!isTimeZone(i.timeZone)) e.deadlineLocal = 'Keo could not read your time zone.';
    else if (i.deadlineLocal === '') e.deadlineLocal = 'Choose a closing date and time.';
    else {
      const at = parseLocalDeadline(i.deadlineLocal, i.timeZone);
      if (at === null) e.deadlineLocal = 'Enter a real date and time.';
      else if (at < nowMs + MIN_LEAD_MS)
        e.deadlineLocal = 'Choose a closing time at least an hour from now.';
      else if (at > nowMs + FIVE_YEARS_MS)
        e.deadlineLocal = 'The closing date can be at most 5 years away.';
    }
  }
  if (step === 2) {
    const needsAmount = i.type !== 'flexible';
    let enteredMinor: bigint | null = null;
    if (needsAmount) {
      if (i.amount.trim() === '')
        e.amount = i.type === 'fixed' ? 'Enter the amount each person pays.' : 'Enter the minimum.';
      else {
        const r = parseEntry(i.amount, i.currency, 'The amount');
        if (!r.ok) e.amount = r.message;
        else {
          enteredMinor = r.minor;
          if (
            rate &&
            requiredBaseFromEntered(r.minor, rate, ASSET.decimals) <
              minimumGuidedContribution(ASSET.decimals)
          )
            e.amount = `That is below the smallest amount Keo can collect (0.01 USDC, about ${displayLower(rate)}).`;
        }
      }
    }
    if (i.type !== 'fixed' && i.goal.trim() !== '') {
      const g = parseEntry(i.goal, i.currency, 'The goal');
      if (!g.ok) e.goal = g.message;
      else {
        const members = expectedMembersOf(i);
        if (enteredMinor !== null && members !== null && g.minor < enteredMinor * BigInt(members))
          e.goal = 'The goal is lower than the expected minimum total. Raise it or leave it empty.';
      }
    }
  }
  if (step === 3) {
    if (i.recipientKind === 'other') {
      const t = textProblem(i.recipientName, MAX_NAME, "The recipient's name", true);
      if (t) e.recipientName = t;
      else if (i.recipientName.normalize('NFC').trim().toLowerCase() === ORGANIZER.toLowerCase())
        e.recipientName = `That is your own name. Choose "Myself" to receive the money yourself.`;
    } else if (i.recipientKind !== 'self') e.recipientKind = 'Choose who receives the money.';
  }
  if (step === 4 && !i.acknowledged) {
    e.acknowledged =
      i.recipientKind === 'self'
        ? 'Confirm that you are the recipient and understand the terms will be locked.'
        : 'Confirm the recipient and that the terms will be locked.';
  }
  return e;
}

/** About the smallest amount in the entry currency, for the "below 0.01 USDC" message. */
function displayLower(rate: RateSnapshot): string {
  const minor = displayMinorFromBase(
    minimumGuidedContribution(ASSET.decimals),
    rate,
    ASSET.decimals,
  );
  return formatMinor(minor, rate.currency).replace(/\.00$/, '');
}

export function validateAll(
  i: DraftInput,
  nowMs: number,
  rate?: RateSnapshot | null,
  layout: 'account' | 'practice' = 'account',
): { step: StepNumber; errors: Errors } | null {
  for (const s of [1, 2, 3, 4] as const) {
    const errors = validateStep(s, i, nowMs, rate, layout);
    if (Object.keys(errors).length) return { step: s, errors };
  }
  return null;
}

export const firstErrorField = (e: Errors): string | undefined => Object.keys(e)[0];

// ---------------------------------------------------------------------------------- economics

export interface Economics {
  currency: DisplayCurrency;
  rate: RateSnapshot;
  type: CollectionType;
  members: number;
  enteredMinor: bigint | null;
  amountBase: bigint | null;
  goalMinor: bigint | null;
  goalBase: bigint | null;
  expectedTotalMinor: bigint | null;
  baselineBase: bigint | null;
}

/** Practice collections and examples: the fixed, labelled demo rate (D12). Never an account's. */
export const practiceRate = (currency: DisplayCurrency): RateSnapshot =>
  demoRate(currency, WEDDING_CAPTURED_AT);

/** Something was entered in a currency other than dollars, so an exchange rate decides the amount. */
export const needsRate = (i: DraftInput): boolean =>
  i.currency !== 'USD' && (i.type !== 'flexible' || i.goal.trim() !== '');

/**
 * The rate of an account draft (D73). Dollars, and a draft that asks for no amount at all, need no
 * provider. Otherwise null without a snapshot: nothing is ever worked out at a made-up rate.
 */
export function rateFor(i: DraftInput, fx: FxObservation | null, now: Date): RateSnapshot | null {
  if (!needsRate(i)) return usdConvention(now);
  return fx && dailyRate(fx, i.currency);
}

/** Integer-only derivation of every figure the review shows. Throws on invalid input. */
export function computeEconomics(
  i: DraftInput,
  rate: RateSnapshot = practiceRate(i.currency),
): Economics {
  const members = expectedMembersOf(i);
  if (members === null) throw new KeoError('INVALID_TERMS', 'expected contributors');
  let enteredMinor: bigint | null = null;
  let amountBase: bigint | null = null;
  if (i.type !== 'flexible') {
    enteredMinor = parseMinor(i.amount);
    amountBase = requiredBaseFromEntered(enteredMinor, rate, ASSET.decimals);
  }
  let goalMinor: bigint | null = null;
  let goalBase: bigint | null = null;
  if (i.type !== 'fixed' && i.goal.trim() !== '') {
    goalMinor = parseMinor(i.goal);
    goalBase = requiredBaseFromEntered(goalMinor, rate, ASSET.decimals);
  }
  return {
    currency: i.currency,
    rate,
    type: i.type,
    members,
    enteredMinor,
    amountBase,
    goalMinor,
    goalBase,
    expectedTotalMinor: enteredMinor === null ? null : enteredMinor * BigInt(members),
    baselineBase: amountBase === null ? null : amountBase * BigInt(members),
  };
}

/** The same figures with test USDC amounts the server worked out (account drafts, D73). */
export function economicsWith(
  i: DraftInput,
  f: { amountBase: string | null; goalBase: string | null },
): Omit<Economics, 'rate'> | null {
  const members = expectedMembersOf(i);
  if (members === null) return null;
  const enteredMinor = i.type === 'flexible' ? null : parseMinor(i.amount);
  const amountBase = f.amountBase === null ? null : BigInt(f.amountBase);
  if ((enteredMinor === null) !== (amountBase === null)) return null;
  const goalMinor = i.type !== 'fixed' && i.goal.trim() !== '' ? parseMinor(i.goal) : null;
  const goalBase = f.goalBase === null ? null : BigInt(f.goalBase);
  if ((goalMinor === null) !== (goalBase === null)) return null;
  return {
    currency: i.currency,
    type: i.type,
    members,
    enteredMinor,
    amountBase,
    goalMinor,
    goalBase,
    expectedTotalMinor: enteredMinor === null ? null : enteredMinor * BigInt(members),
    baselineBase: amountBase === null ? null : amountBase * BigInt(members),
  };
}

export const settle = (base: bigint): string =>
  `${groupDigits(formatDecimal(base, ASSET.decimals, 2))} test USDC`;

/** Practice estimate at the demo rate. Real collections use lib/estimates.ts. */
export function estimateIn(base: bigint, currency: DisplayCurrency): string {
  return formatMinor(displayMinorFromBase(base, practiceRate(currency), ASSET.decimals), currency);
}

/** Why an entry has no converted amount: unreadable, below one minor unit, or above Keo's maximum. */
export type ConversionProblem = 'invalid' | 'small' | 'large';
export interface Converted {
  /** The proposed entries: '' for an empty one, null for one with a problem. */
  amount: string | null;
  goal: string | null;
  problems: { amount?: ConversionProblem; goal?: ConversionProblem };
}

/** The most Keo accepts as an entry, in minor units. A converted amount is held to it as well. */
const MAX_ENTRY_MINOR = MAX_ENTERED_MAJOR * 100n;
export const maxEntryText = (c: DisplayCurrency): string => formatMinor(MAX_ENTRY_MINOR, c);

/** An entry Keo can read and accept. Checked again before a proposed amount is shown or applied. */
export function entryFits(text: string): boolean {
  try {
    return parseMinor(text) <= MAX_ENTRY_MINOR;
  } catch {
    return false;
  }
}

/** Both entries in another currency, from one snapshot. What was typed is never changed here. */
export function convertEntries(
  i: Pick<DraftInput, 'amount' | 'goal' | 'currency'>,
  fx: Pick<FxObservation, 'perUsdMicro'>,
  to: DisplayCurrency,
): Converted {
  const problems: Converted['problems'] = {};
  const conv = (k: 'amount' | 'goal'): string | null => {
    const no = (why: ConversionProblem) => ((problems[k] = why), null);
    if (i[k].trim() === '') return '';
    let minor: bigint;
    try {
      minor = parseMinor(i[k]);
    } catch (e) {
      return no(e instanceof KeoError && e.code === 'AMOUNT_OUT_OF_RANGE' ? 'large' : 'invalid');
    }
    const out = crossMinor(minor, fx, i.currency, to);
    if (out > MAX_ENTRY_MINOR) return no('large');
    return out === 0n ? no('small') : formatDecimal(out, 2, 0);
  };
  return { amount: conv('amount'), goal: conv('goal'), problems };
}

/**
 * Practice only: switching entry currency keeps the same value at the labelled demo rate, rounded
 * once to the new currency's minor unit, or the person clears and re-enters. The text is never
 * silently reinterpreted (₦2,000 does not become £2,000). Account drafts ask the server (D73).
 */
export function convertEntry(i: DraftInput, to: DisplayCurrency): Converted {
  const perUsdMicro = Object.fromEntries(
    [i.currency, to].map((c) => [c, practiceRate(c).perUnitMicro]),
  ) as FxObservation['perUsdMicro'];
  return convertEntries(i, { perUsdMicro }, to);
}

// ------------------------------------------------------------------------------ draft record

export interface FrozenTerms {
  /** Demonstration fingerprint of the Terms V2 document (blinding is not retained here). */
  termsHash: string;
  salt: string;
  amountBase: string;
  goalBase: string;
  deadlineUnix: number;
  frozenAt: string;
}

export interface InvitationSim {
  sentAt: string;
  expiresAt: string;
  /** Increments with each replacement invitation. */
  round: number;
}

export interface Draft {
  v: typeof DRAFT_VERSION;
  id: string;
  createdAt: string;
  updatedAt: string;
  /** Bumped on every write; a stale writer is refused. */
  revision: number;
  state: CollectionState;
  step: StepNumber;
  input: DraftInput;
  frozen?: FrozenTerms;
  invitation?: InvitationSim;
  /** Check code the organizer has confirmed (someone else only). */
  codeConfirmed?: boolean;
  activatedAt?: string;
  /** The recipient's own responses, recorded by the invitation page. Application-level only. */
  acceptedAt?: string;
  declinedAt?: string;
  revokedAt?: string;
  /** The organizer cancelled the invitation (the collection itself is still there). */
  inviteCancelledAt?: string;
  /** Put away by this browser's organizer. It changes nothing else (D67). */
  archivedAt?: string;
}

export const isSelf = (d: Pick<Draft, 'input'>): boolean => d.input.recipientKind === 'self';

export const NO_RECIPIENT = 'Recipient not selected';

export function recipientLabel(i: DraftInput, me: string = ORGANIZER): string {
  if (i.recipientKind === 'self') return `${me} (you)`;
  return i.recipientName.normalize('NFC').trim() || NO_RECIPIENT;
}

/** Wording that stays grammatical with or without a name: "Nafiu" or "the recipient". */
export function recipientWho(i: DraftInput): { name: string | null; who: string; Who: string } {
  const name = i.recipientName.normalize('NFC').trim().replace(/\s+/g, ' ') || null;
  return { name, who: name ?? 'the recipient', Who: name ?? 'The recipient' };
}

/** Applies a lifecycle event through the shared table. Throws INVALID_TRANSITION when not allowed. */
export function apply(d: Draft, event: CollectionEvent['type']): CollectionState {
  return transition(d.state, { type: event } as CollectionEvent, { selfCollection: isSelf(d) });
}

/** Moves a pending invitation to "approval expired" once its time has passed. */
export function reconcile(d: Draft, nowMs: number): Draft {
  if (
    d.invitation &&
    !d.inviteCancelledAt &&
    (d.state === 'invitation_pending' || d.state === 'accepted') &&
    Date.parse(d.invitation.expiresAt) <= nowMs
  )
    return { ...d, state: apply(d, 'approval_expired') };
  return d;
}

export const publicCode = (d: Pick<Draft, 'id'>): string => `new-${d.id}`;
export const inviteCode = (d: Pick<Draft, 'id' | 'invitation'>): string =>
  `demo-${d.id}-${d.invitation?.round ?? 1}`;

/** Demonstration check code: derived from non-secret draft facts. A real code comes from the acceptance. */
export function demoCheckCode(d: Pick<Draft, 'id' | 'invitation'>): string {
  let h = 2166136261;
  for (const c of `${d.id}:${d.invitation?.round ?? 1}`)
    h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return String(h % 1_000_000).padStart(6, '0');
}

// ------------------------------------------------------------------ stored-shape check

const DRAFT_STATES: readonly CollectionState[] = [
  'draft',
  'invitation_pending',
  'acceptance_pending',
  'accepted',
  'revocation_pending',
  'revoked',
  'approval_expired',
  'activation_pending',
  'active',
  'abandoned',
];

const str = (v: unknown, max = 2000): v is string => typeof v === 'string' && v.length <= max;

/** Shape-checks a stored record. Anything unexpected is dropped, never trusted. */
export function parseDraft(raw: unknown): Draft | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const d = raw as Record<string, unknown>;
  const i = d.input as Record<string, unknown> | undefined;
  if (
    d.v !== DRAFT_VERSION ||
    !str(d.id, 24) ||
    !/^[a-z0-9]{6,24}$/.test(d.id) ||
    !str(d.createdAt, 40) ||
    !str(d.updatedAt, 40) ||
    typeof d.revision !== 'number' ||
    !DRAFT_STATES.includes(d.state as CollectionState) ||
    ![1, 2, 3, 4].includes(d.step as number) ||
    typeof i !== 'object' ||
    i === null
  )
    return null;
  if (i.cover !== undefined && !validCover(i.cover)) return null;
  if (i.rateId !== undefined && (typeof i.rateId !== 'string' || !RATE_ID.test(i.rateId)))
    return null;
  const base = emptyInput();
  for (const k of Object.keys(base) as (keyof DraftInput)[]) {
    if (typeof base[k] !== typeof i[k]) return null;
    if (typeof i[k] === 'string' && (i[k] as string).length > 2000) return null;
  }
  if (!['fixed', 'minimum', 'flexible'].includes(i.type as string)) return null;
  if (!['NGN', 'GBP', 'USD', 'EUR'].includes(i.currency as string)) return null;
  if (!['other', 'self'].includes(i.recipientKind as string)) return null;
  if (i.occasion !== '' && !(OCCASIONS as readonly string[]).includes(i.occasion as string))
    return null;
  return d as unknown as Draft;
}
