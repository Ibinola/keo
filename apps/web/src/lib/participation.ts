// Contribution journey logic (Prompt 13D). Pure and framework-free: every figure comes from
// @keo/shared accounting (classification, status, guided bounds, integer money). Nothing here
// touches the browser, the network or Stellar. The browser store is participation-store.ts.
//
// Boundaries (D15, D16, K09 to K11): the contract never enforces Fixed/Minimum/Flexible. These
// are GUIDED-PAYMENT rules enforced by the app before a payment is sent; an outside transfer is
// classified, never rejected. A member number says which personal address was credited, never who
// the payer was.
import {
  CIRCLE_TESTNET_USDC,
  computeAccounting,
  contributionBaseFromEntered,
  contributorFacts,
  demoRate,
  displayMinorFromBase,
  formatDecimal,
  formatMinor,
  guidedContributionBounds,
  KeoError,
  minimumGuidedContribution,
  outstandingBase,
  parseMinor,
  sep11,
  validateGuidedContribution,
  WEDDING_CAPTURED_AT,
  WEDDING_MEMBERS,
  WEDDING_POT,
  WEDDING_TERMS,
  weddingTransfers,
  type Accounting,
  type AccountingTerms,
  type DisplayCurrency,
  type MemberRef,
  type NormalizedTransfer,
} from '@keo/shared';
import { DEMO_LINK_CODE } from './demo';
import { DEMO_WEDDING_DAYS, demoDay } from './demo-dates';
import { amountErrorMessage, peopleLine, type PeopleLine } from './present';
import {
  formatDeadline,
  MAX_ENTERED_MAJOR,
  ORGANIZER,
  recipientLabel,
  settle,
  type Draft,
} from './draft';

export const POT = WEDDING_POT;
export const ASSET = CIRCLE_TESTNET_USDC;
export const PARTICIPATION_VERSION = 1;

export type Identity = 'contributor' | 'organizer';

export interface LocalMember {
  number: string;
  name: string;
  kind: Identity;
  joinedAt: string;
}

export type AttemptStatus = 'pending' | 'uncertain' | 'confirmed' | 'failed';
/** What the simulated network does with a submission. Chosen on screen, never random. */
export type Outcome = 'confirm' | 'pending' | 'uncertain' | 'fail';

export interface Attempt {
  id: string;
  /** Idempotency key: a repeated submission with the same key returns this attempt. */
  key: string;
  memberNumber: string;
  base: string;
  enteredMinor: string | null;
  currency: DisplayCurrency;
  status: AttemptStatus;
  createdAt: string;
  updatedAt: string;
}

/** Who someone is acting as while trying a simulated collection. */
export type Player = 'organizer' | 'recipient' | 'contributor';

/** A simulated payout. Always the whole balance, always to the recipient. */
export interface Payout {
  id: string;
  base: string;
  by: Player;
  createdAt: string;
}

export interface Part {
  members: LocalMember[];
  attempts: Attempt[];
  payouts?: Payout[];
  /** The closing date was moved into the past with a demonstration control. */
  closed?: boolean;
  /** Which member number each identity has on this device (the returning-contributor memory). */
  device: Partial<Record<Identity, string>>;
}

export interface ParticipationData {
  v: typeof PARTICIPATION_VERSION;
  byCode: Record<string, Part>;
}

export const emptyData = (): ParticipationData => ({ v: PARTICIPATION_VERSION, byCode: {} });
export const emptyPart = (): Part => ({ members: [], attempts: [], device: {} });
export const partOf = (d: ParticipationData | undefined, code: string): Part =>
  d?.byCode[code] ?? emptyPart();
export const hasJoined = (d: ParticipationData | undefined, code: string): boolean => {
  const p = d?.byCode[code];
  return Boolean(p && (p.members.length > 0 || p.device.contributor));
};

// ----------------------------------------------------------------------------------- context

export interface Ctx {
  code: string;
  kind: 'demo' | 'local';
  title: string;
  description: string;
  organizer: string;
  /** Recipient display name without "(you)". */
  recipient: string;
  recipientIsOrganizer: boolean;
  acceptedAt?: string;
  terms: AccountingTerms;
  entryCurrency: DisplayCurrency;
  /** The organizer's own entry (what they typed), when there is a required amount. */
  enteredMinor: bigint | null;
  deadlineMs: number;
  timeZone: string;
  active: boolean;
  /** Member number the organizer already holds (the fixture's Dorcas), if any. */
  organizerMember: string | null;
  baseMembers: readonly MemberRef[];
  baseTransfers: readonly NormalizedTransfer[];
  lastMemberNumber: number;
}

export function ctxForWedding(): Ctx {
  return {
    code: DEMO_LINK_CODE,
    kind: 'demo',
    title: "Nafiu's Wedding",
    description: '',
    organizer: ORGANIZER,
    recipient: 'Nafiu',
    recipientIsOrganizer: false,
    terms: WEDDING_TERMS,
    entryCurrency: 'NGN',
    enteredMinor: 200_000n,
    deadlineMs: demoDay(DEMO_WEDDING_DAYS),
    timeZone: 'Africa/Lagos',
    active: true,
    organizerMember: WEDDING_MEMBERS.find((m) => m.name === ORGANIZER)?.memberNumber ?? null,
    baseMembers: WEDDING_MEMBERS,
    baseTransfers: weddingTransfers(),
    lastMemberNumber: WEDDING_MEMBERS.length,
  };
}

/** Context for a collection created in this browser. Null until its terms are locked. */
export function ctxForDraft(d: Draft): Ctx | null {
  if (!d.frozen) return null;
  const f = d.frozen;
  const goal = BigInt(f.goalBase);
  const members = Number(d.input.expectedMembers);
  if (!Number.isSafeInteger(members) || members < 1) return null;
  const type = d.input.type;
  let entered: bigint | null = null;
  if (type !== 'flexible') {
    try {
      entered = parseMinor(d.input.amount);
    } catch {
      return null;
    }
  }
  return {
    code: `new-${d.id}`,
    kind: 'local',
    title: d.input.title.trim(),
    description: d.input.description.trim(),
    organizer: ORGANIZER,
    recipient:
      d.input.recipientKind === 'self' ? ORGANIZER : recipientLabel(d.input).replace(' (you)', ''),
    recipientIsOrganizer: d.input.recipientKind === 'self',
    ...(d.acceptedAt && { acceptedAt: d.acceptedAt }),
    terms: {
      type,
      asset: ASSET,
      amountBase: type === 'flexible' ? null : BigInt(f.amountBase),
      goalBase: type !== 'fixed' && goal > 0n ? goal : null,
      expectedMembers: members,
    },
    entryCurrency: d.input.currency,
    enteredMinor: entered,
    deadlineMs: f.deadlineUnix * 1000,
    timeZone: d.input.timeZone,
    active: d.state === 'active',
    organizerMember: null,
    baseMembers: [],
    baseTransfers: [],
    lastMemberNumber: 0,
  };
}

// -------------------------------------------------------------------------------- membership

export function nextMemberNumber(ctx: Ctx, part: Part): string {
  const mine = part.members.map((m) => Number(m.number));
  return String(Math.max(ctx.lastMemberNumber, ...mine) + 1);
}

const cleanName = (raw: string): string => raw.normalize('NFC').trim().replace(/\s+/g, ' ');

/** Display name is the only personal detail Keo asks for. */
export function nameProblem(raw: string): string | null {
  const t = cleanName(raw);
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(raw))
    return 'That name has characters Keo cannot use.';
  if (t.length === 0) return 'Enter the name you want shown on your receipts.';
  if ([...t].length > 40) return 'Use 40 characters or fewer.';
  return null;
}

/**
 * The member number a perspective acts as. Derived, never trusted from a stored mapping, and never
 * matched by display name. The organizer is the fixture's own member (the example wedding) or the
 * one organizer-kind member of this collection; the contributor perspective can never resolve to
 * the organizer's number, so one perspective cannot overwrite or impersonate the other.
 * SIMULATED identity: authenticated ownership is a Prompt 14 requirement.
 */
export function resolveIdentity(ctx: Ctx, part: Part, kind: Identity): string | undefined {
  const org = ctx.organizerMember ?? part.members.find((m) => m.kind === 'organizer')?.number;
  if (kind === 'organizer') return org;
  const n = part.device.contributor;
  if (!n || n === org) return undefined;
  const known =
    ctx.baseMembers.some((m) => m.memberNumber === n) ||
    part.members.some((m) => m.number === n && m.kind === 'contributor');
  return known ? n : undefined;
}

/** Joins as a contributor or organizer, or returns the member this perspective already has (no duplicates). */
export function joinMember(
  ctx: Ctx,
  part: Part,
  kind: Identity,
  name: string,
  nowIso: string,
): { part: Part; number: string; created: boolean } {
  const existing = resolveIdentity(ctx, part, kind);
  if (existing) return { part, number: existing, created: false };
  if (practiceClosed(ctx, part, Date.parse(nowIso))) throw new KeoError('COLLECTION_CLOSED');
  const problem = nameProblem(name);
  if (problem) throw new KeoError('INVALID_TERMS', problem);
  const number = nextMemberNumber(ctx, part);
  const member: LocalMember = { number, name: cleanName(name), kind, joinedAt: nowIso };
  return {
    part: {
      ...part,
      members: [...part.members, member],
      device: kind === 'contributor' ? { ...part.device, contributor: number } : part.device,
    },
    number,
    created: true,
  };
}

/** Demonstration only: act as a member the fixture already contains (a returning contributor). */
export function continueAs(ctx: Ctx, part: Part, kind: Identity, number: string): Part {
  if (kind !== 'contributor' || number === ctx.organizerMember)
    throw new KeoError('INVALID_TERMS', 'only a contributor can continue as a fixture member');
  if (!ctx.baseMembers.some((m) => m.memberNumber === number))
    throw new KeoError('INVALID_TERMS', 'unknown member');
  return { ...part, device: { ...part.device, [kind]: number } };
}

export function memberName(ctx: Ctx, part: Part, number: string): string {
  return (
    part.members.find((m) => m.number === number)?.name ??
    ctx.baseMembers.find((m) => m.memberNumber === number)?.name ??
    `Member ${number}`
  );
}

// ------------------------------------------------------------------------------- accounting

/** Shared accounting over the fixture rows (if any) plus this browser's CONFIRMED attempts only. */
export function accountingFor(ctx: Ctx, part: Part): Accounting {
  const members: MemberRef[] = [
    ...ctx.baseMembers,
    ...part.members.map((m) => ({ memberNumber: m.number, name: m.name })),
  ];
  const local: NormalizedTransfer[] = part.attempts
    .filter((a) => a.status === 'confirmed')
    .map((a) => ({
      id: `local:${ctx.code}:${a.id}`,
      name: 'transfer',
      to: POT,
      contractId: ASSET.contractId,
      asset: sep11(ASSET),
      muxed: { type: 'ScValU64', value: a.memberNumber },
      amount: BigInt(a.base),
    }));
  return computeAccounting({
    terms: ctx.terms,
    pot: POT,
    members,
    transfers: [...ctx.baseTransfers, ...local],
    releases: (part.payouts ?? []).map((p) => ({ id: p.id, amountBase: BigInt(p.base) })),
  });
}

export const paidBy = (acc: Accounting, number: string | undefined): bigint =>
  (number && acc.members.find((m) => m.memberNumber === number)?.paidBase) || 0n;

/** An unresolved attempt for this member: no new payment may start until it is settled. */
export const openAttempt = (part: Part, number: string): Attempt | undefined =>
  part.attempts.find(
    (a) => a.memberNumber === number && (a.status === 'pending' || a.status === 'uncertain'),
  );

export const attemptsOf = (part: Part, number: string): Attempt[] =>
  part.attempts.filter((a) => a.memberNumber === number);

// --------------------------------------------------------------------------------- payments

export type Selection =
  | { kind: 'exact' } // pay exactly what is outstanding (Fixed; Minimum "pay the minimum")
  | { kind: 'typed'; text: string };

export type Plan =
  | { ok: true; base: bigint; enteredMinor: bigint | null }
  | { ok: false; message: string; field: 'amount' | 'closed' };

const cap = MAX_ENTERED_MAJOR * 100n;

export function exactAvailable(ctx: Ctx, alreadyPaid: bigint): boolean {
  const b = guidedContributionBounds(ctx.terms, alreadyPaid);
  const out = outstandingBase(ctx.terms, alreadyPaid);
  return b.allowed && ctx.terms.type !== 'flexible' && out !== null && out > 0n;
}

/** Turns what the person chose into the settlement amount, or says plainly why not. */
export function planContribution(
  ctx: Ctx,
  alreadyPaid: bigint,
  sel: Selection,
  currency: DisplayCurrency,
): Plan {
  const b = guidedContributionBounds(ctx.terms, alreadyPaid);
  if (!b.allowed)
    return {
      ok: false,
      field: 'closed',
      message: 'You have already paid the full amount, so there is nothing left to pay here.',
    };
  let base: bigint;
  let entered: bigint | null = null;
  if (sel.kind === 'exact') {
    if (!exactAvailable(ctx, alreadyPaid))
      return { ok: false, field: 'amount', message: 'Enter an amount.' };
    base = b.minBase;
  } else {
    if (ctx.terms.type === 'fixed')
      return { ok: false, field: 'amount', message: 'This collection has one set amount.' };
    if (sel.text.trim() === '') return { ok: false, field: 'amount', message: 'Enter an amount.' };
    try {
      entered = parseMinor(sel.text);
    } catch (e) {
      return {
        ok: false,
        field: 'amount',
        message: amountErrorMessage(e instanceof KeoError ? e.code : ''),
      };
    }
    if (entered <= 0n)
      return { ok: false, field: 'amount', message: 'Enter an amount above zero.' };
    if (entered > cap)
      return {
        ok: false,
        field: 'amount',
        message: 'That is more than Keo accepts in one payment.',
      };
    base = contributionBaseFromEntered(
      entered,
      demoRate(currency, WEDDING_CAPTURED_AT),
      ASSET.decimals,
    );
  }
  try {
    validateGuidedContribution(ctx.terms, alreadyPaid, base);
  } catch (e) {
    const code = e instanceof KeoError ? e.code : '';
    if (code === 'CONTRIBUTION_TOO_LOW')
      return {
        ok: false,
        field: 'amount',
        message: tooLowMessage(ctx, alreadyPaid, b.minBase, currency),
      };
    if (code === 'CONTRIBUTION_TOO_HIGH')
      return {
        ok: false,
        field: 'amount',
        message: `This collection takes exactly ${settle(b.maxBase ?? 0n)} more from you.`,
      };
    return { ok: false, field: 'amount', message: 'That amount cannot be used.' };
  }
  return { ok: true, base, enteredMinor: entered };
}

function tooLowMessage(ctx: Ctx, paid: bigint, min: bigint, currency: DisplayCurrency): string {
  const rate = demoRate(currency, WEDDING_CAPTURED_AT);
  const est = formatMinor(displayMinorFromBase(min, rate, ASSET.decimals), currency);
  if (ctx.terms.type === 'minimum' && paid > 0n)
    return `You have paid ${settle(paid)} so far. Add at least ${settle(min)} (about ${est}) to reach the minimum.`;
  return ctx.terms.type === 'minimum'
    ? `The minimum is ${settle(min)} (about ${est}). Enter that or more.`
    : `The smallest amount is ${settle(min)} (about ${est}).`;
}

export const smallest = (): bigint => minimumGuidedContribution(ASSET.decimals);

/** Same USDC amount, shown in another display currency. The obligation never changes (D08). */
export function convertTyped(text: string, from: DisplayCurrency, to: DisplayCurrency): string {
  if (from === to || text.trim() === '') return text;
  let minor: bigint;
  try {
    minor = parseMinor(text);
  } catch {
    return '';
  }
  const base = contributionBaseFromEntered(
    minor,
    demoRate(from, WEDDING_CAPTURED_AT),
    ASSET.decimals,
  );
  const out = displayMinorFromBase(base, demoRate(to, WEDDING_CAPTURED_AT), ASSET.decimals);
  return out <= 0n ? '' : formatDecimal(out, 2, 0);
}

/** Editable display only. The minimum shortcut settles the exact outstanding base units. */
export const estimateInput = (base: bigint, currency: DisplayCurrency) =>
  formatDecimal(
    displayMinorFromBase(base, demoRate(currency, WEDDING_CAPTURED_AT), ASSET.decimals),
    2,
    0,
  );

export const estimateText = (base: bigint, currency: DisplayCurrency): string =>
  formatMinor(
    displayMinorFromBase(base, demoRate(currency, WEDDING_CAPTURED_AT), ASSET.decimals),
    currency,
  );

// ------------------------------------------------------------------------------ live progress

/**
 * One progress projection for every card that summarises a collection. These cards belong to the
 * organizer of the collection, so they also say how many who joined have not done what was asked.
 */
export function liveProgress(ctx: Ctx, part: Part): PeopleLine & { collected: string } {
  const acc = accountingFor(ctx, part);
  return {
    collected: `${estimateText(acc.collectedBase, ctx.entryCurrency)} · ${settle(acc.collectedBase)}`,
    ...peopleLine(contributorFacts(acc), true),
  };
}

// ---------------------------------------------------------------------------------- attempts

export interface SubmitInput {
  id: string;
  key: string;
  memberNumber: string;
  base: bigint;
  enteredMinor: bigint | null;
  currency: DisplayCurrency;
  outcome: Outcome;
  nowIso: string;
}

const OUTCOME_STATUS: Record<Outcome, AttemptStatus> = {
  confirm: 'confirmed',
  pending: 'pending',
  uncertain: 'uncertain',
  fail: 'failed',
};

/**
 * Starts a guided payment. The same key never creates a second attempt, and a member with an
 * unresolved (pending or uncertain) attempt cannot start another: that is how a duplicate payment
 * is prevented while the result is unknown. Re-checks the collection and the amount.
 */
export function submitAttempt(
  ctx: Ctx,
  part: Part,
  i: SubmitInput,
): { part: Part; attempt: Attempt; duplicate: boolean } {
  const dup = part.attempts.find((a) => a.key === i.key);
  if (dup) return { part, attempt: dup, duplicate: true };
  if (!ctx.active) throw new KeoError('INVALID_TRANSITION', 'This collection is not open.');
  if (practiceClosed(ctx, part, Date.parse(i.nowIso))) throw new KeoError('COLLECTION_CLOSED');
  if (openAttempt(part, i.memberNumber))
    throw new KeoError('INVALID_TRANSITION', 'An earlier payment is still being checked.');
  const paid = paidBy(accountingFor(ctx, part), i.memberNumber);
  validateGuidedContribution(ctx.terms, paid, i.base);
  const attempt: Attempt = {
    id: i.id,
    key: i.key,
    memberNumber: i.memberNumber,
    base: i.base.toString(),
    enteredMinor: i.enteredMinor === null ? null : i.enteredMinor.toString(),
    currency: i.currency,
    status: OUTCOME_STATUS[i.outcome],
    createdAt: i.nowIso,
    updatedAt: i.nowIso,
  };
  return { part: { ...part, attempts: [...part.attempts, attempt] }, attempt, duplicate: false };
}

/** The network's final answer for a pending or uncertain attempt. Settled attempts never change. */
export function resolveAttempt(
  part: Part,
  id: string,
  to: 'confirmed' | 'failed',
  nowIso: string,
): Part {
  const a = part.attempts.find((x) => x.id === id);
  if (!a || (a.status !== 'pending' && a.status !== 'uncertain'))
    throw new KeoError('INVALID_TRANSITION', 'This payment is already settled.');
  return {
    ...part,
    attempts: part.attempts.map((x) => (x.id === id ? { ...x, status: to, updatedAt: nowIso } : x)),
  };
}

// --------------------------------------------------------------------------------- wording

export function askLine(ctx: Ctx): string {
  const t = ctx.terms.type;
  if (t === 'flexible' || ctx.enteredMinor === null) return 'Give any amount you choose';
  const amt = formatMinor(ctx.enteredMinor, ctx.entryCurrency);
  return t === 'fixed' ? `Contribute ${amt}` : `Contribute ${amt} or more`;
}

export const closesText = (ctx: Ctx): string => formatDeadline(ctx.deadlineMs, ctx.timeZone);
export const practiceClosed = (ctx: Ctx, part: Part, nowMs: number): boolean =>
  part.closed === true || deadlinePassed(ctx, nowMs);

export const deadlinePassed = (ctx: Ctx, nowMs: number): boolean => ctx.deadlineMs <= nowMs;

/** Receipt label for an attempt's status; only `confirmed` is a receipt of a payment. */
export function attemptStatusWord(s: AttemptStatus): string {
  return s === 'confirmed'
    ? 'Confirmed'
    : s === 'failed'
      ? 'Did not go through'
      : s === 'uncertain'
        ? 'Still being checked'
        : 'Sending';
}

export const OUTCOME_LABEL: Record<Outcome, string> = {
  confirm: 'It goes through',
  pending: 'It takes a moment, then goes through',
  uncertain: 'The result is unclear',
  fail: 'It does not go through',
};
