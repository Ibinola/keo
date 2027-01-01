import { chosenCover } from './covers';
// Collection summaries for the organizer screens: one shape for the synthetic examples and for
// locally created drafts. Status words come from the shared lifecycle states; nothing here moves
// money or invents balances. Seeds are labelled demonstration examples, not Dorcas's real data.
import type { BalanceCheck, CollectionState, CollectionType, Standing } from '@keo/shared';
import { canArchive, contributedText, expectedText, formatMinor, shelfOf } from '@keo/shared';
import { DEMO_LINK_CODE, weddingDemo } from './demo';
import { demoDayText } from './demo-dates';
import {
  computeEconomics,
  formatDay,
  isSelf,
  NO_RECIPIENT,
  ORGANIZER,
  parseLocalDeadline,
  recipientLabel,
  settle,
  type Draft,
} from './draft';
import {
  accountingFor,
  ctxForDraft,
  ctxForWedding,
  liveProgress,
  partOf,
  type ParticipationData,
} from './participation';
import { peopleLine, TYPE_COPY, type PeopleLine, type Tone } from './present';

export type MyRole = 'organizing' | 'contributing' | 'receiving';

export interface StatusView {
  label: string;
  tone: Tone;
  /** One plain sentence on what is happening. */
  detail: string;
}

/** A short extra fact beside the lifecycle status: money, the invitation, or this person's shelf. */
export type Tag = Pick<StatusView, 'label' | 'tone'>;

export type CollectionTab = 'active' | 'drafts' | 'history';

export interface NextAction {
  label: string;
  href: string;
  /** Needs the organizer's attention now. */
  attention: boolean;
}

export interface CollectionSummary {
  id: string;
  title: string;
  cover?: string;
  recipient: string;
  organizer: string;
  /** Every role the viewer holds in this collection. One collection can be all three. */
  roles: MyRole[];
  type: CollectionType;
  typeLabel: string;
  state: CollectionState;
  /** The lifecycle, kept apart from `tags` (money and invitation) and `tab` (where it is listed). */
  status: StatusView;
  tags: Tag[];
  tab: CollectionTab;
  archived: boolean;
  /** This person may put it away: nothing is unfinished and it is no longer running. */
  mayArchive: boolean;
  closes: string;
  /** The closing date has passed. */
  closed?: boolean;
  /** Active collections only. */
  progress?: PeopleLine & { collected?: string };
  next: NextAction;
  href: string;
  /** A locally saved draft (can be resumed or discarded). Seeds are read-only examples. */
  local: boolean;
  updatedAt?: string;
}

/** What happened to the recipient's part, when it needs the organizer. */
export type RecipientSetback = 'declined' | 'cancelled' | 'expired' | 'withdrawn';

const SETBACK: Record<RecipientSetback, { tag: Tag; detail: (r: string) => string }> = {
  declined: {
    tag: { label: 'Declined', tone: 'danger' },
    detail: (r) => `${r} declined. Nothing has opened and nothing was collected.`,
  },
  cancelled: {
    tag: { label: 'Invitation cancelled', tone: 'neutral' },
    detail: () => 'You cancelled the invitation. The collection is still here, not opened.',
  },
  expired: {
    tag: { label: 'Invitation expired', tone: 'danger' },
    detail: () => 'The invitation ran out before the collection opened.',
  },
  withdrawn: {
    tag: { label: 'Acceptance taken back', tone: 'danger' },
    detail: (r) => `${r} took back their acceptance before the collection opened.`,
  },
};

/** Paused collections stay open: closing date, recipient and payouts are as agreed (D72). */
const PAUSED_WORDS = 'Contributions are paused for now';

/**
 * The lifecycle in everyday words (D82). One short label per stage, the same for every viewer: the
 * recipient accepts, the organizer opens, and a collection is open once the network confirms it.
 */
export function statusView(
  state: CollectionState,
  opts: {
    self: boolean;
    recipient: string;
    codeConfirmed?: boolean;
    setback?: RecipientSetback | null;
    /** The closing date has passed. */
    closed?: boolean;
    /** The organizer paused new payments through Keo. */
    paused?: boolean;
  },
): StatusView {
  const r = opts.recipient;
  if (state === 'abandoned')
    return {
      label: 'Cancelled',
      tone: 'neutral',
      detail: 'This collection was cancelled before it opened. Nothing was collected.',
    };
  if (state === 'active')
    return opts.closed
      ? { label: 'Closed', tone: 'neutral', detail: 'The closing date has passed.' }
      : {
          label: 'Open',
          tone: 'success',
          detail: opts.paused
            ? `${PAUSED_WORDS}.`
            : 'People can contribute until the closing date.',
        };
  if (opts.closed && state !== 'activation_pending')
    return {
      label: 'Closed',
      tone: 'neutral',
      detail:
        'The closing date passed before this collection opened, so it can no longer open. Nothing was collected.',
    };
  const waiting = opts.self ? 'Not open yet' : 'Awaiting recipient';
  const ready = opts.self || opts.codeConfirmed === true;
  switch (state) {
    case 'draft':
      return {
        label: 'Draft',
        tone: 'neutral',
        detail: 'Not sent yet. You can still change anything.',
      };
    case 'invitation_pending':
      return {
        label: waiting,
        tone: 'neutral',
        detail: opts.setback ? SETBACK[opts.setback].detail(r) : `${r} has not accepted yet.`,
      };
    case 'acceptance_pending':
      return {
        label: waiting,
        tone: 'neutral',
        detail: 'Waiting for the acceptance to be confirmed.',
      };
    case 'accepted':
      return {
        label: ready ? 'Ready to open' : 'Accepted',
        tone: 'info',
        detail: ready
          ? 'Everything is agreed. You can open it now.'
          : `${r} accepted. Confirm the check code to continue.`,
      };
    case 'approval_expired':
      return {
        label: waiting,
        tone: 'neutral',
        detail: opts.self
          ? 'Your acceptance ran out before the collection opened. You can accept again.'
          : SETBACK.expired.detail(r),
      };
    case 'revocation_pending':
      return {
        label: 'Awaiting recipient',
        tone: 'neutral',
        detail: 'Taking the acceptance back is not confirmed yet, so it still counts.',
      };
    case 'revoked':
      return {
        label: waiting,
        tone: 'neutral',
        detail: opts.self
          ? 'You took back your acceptance. You can cancel the collection or copy it into a new draft.'
          : SETBACK.withdrawn.detail(r),
      };
    case 'activation_pending':
      return {
        label: 'Opening',
        tone: 'info',
        detail: 'Waiting for confirmation that it is open.',
      };
  }
}

export const lagosTime = (iso: string): string =>
  `${new Date(iso).toLocaleString('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Lagos',
  })} WAT`;

/**
 * Says when the balance shown may be out of date, instead of letting an old zero read as a fact.
 * An open collection is checked again whenever someone opens it, so only a failed check is shown.
 */
function balanceNote(s: Standing): { tag: Tag; text: string } | null {
  if (s.state !== 'active' || s.unmatched || !s.check || s.check.state === 'current') return null;
  const { state, at } = s.check;
  if (!s.closed && (state === 'old' || at === null)) return null;
  const last = at === null ? '' : ` It was last confirmed on ${lagosTime(at)}.`;
  return state === 'old'
    ? {
        tag: { label: 'Not checked recently', tone: 'neutral' },
        text: `Keo has not checked the balance recently, so money that arrived late may not show yet.${last}`,
      }
    : {
        tag: { label: 'Balance not confirmed', tone: 'warning' },
        text: `Keo could not confirm the balance, so money that arrived late may not show yet.${last}`,
      };
}

/** Money facts in words. A payout never closes a collection, and closing never empties one. */
export function moneyTags(s: Standing): Tag[] {
  const tags: Tag[] = [];
  if (s.state === 'active') {
    if (s.paused && !s.closed) tags.push({ label: 'Contributions paused', tone: 'warning' });
    if (s.payouts > 0 && s.heldBase === 0n) tags.push({ label: 'Paid out', tone: 'success' });
    if (s.heldBase > 0n && (s.closed || s.payouts > 0))
      tags.push({ label: `${settle(s.heldBase)} to send`, tone: 'info' });
  }
  if (s.pending) tags.push({ label: 'Being confirmed', tone: 'info' });
  if (s.unmatched) tags.push({ label: 'Balance being checked', tone: 'warning' });
  const note = balanceNote(s);
  if (note) tags.push(note.tag);
  return tags;
}

/** The money in an open or closed collection, for the page, with a word on an old balance. */
export function moneyDetail(s: Standing, recipient: string): string | null {
  const fact = moneyFact(s, recipient);
  const note = balanceNote(s);
  return fact && note ? `${fact} ${note.text}` : fact;
}

function moneyFact(s: Standing, recipient: string): string | null {
  if (s.state !== 'active') return null;
  const held = settle(s.heldBase);
  if (s.closed) {
    if (s.unmatched && s.heldBase === 0n)
      return 'The closing date has passed. The records and the network balance do not agree yet, so money may still be here.';
    if (s.heldBase > 0n)
      return s.payouts > 0
        ? `The closing date has passed. ${held} arrived after the last payout and can still be sent to ${recipient}.`
        : `The closing date has passed. ${held} is still here and can be sent to ${recipient}.`;
    return s.payouts > 0
      ? `The closing date has passed and everything collected was sent to ${recipient}.`
      : 'The closing date has passed and nothing was collected.';
  }
  if (s.payouts > 0 && s.paused)
    return s.heldBase > 0n
      ? `${PAUSED_WORDS}. ${held} arrived after the last payout and can still be sent to ${recipient}.`
      : `${PAUSED_WORDS}. Everything so far was sent to ${recipient}.`;
  if (s.payouts > 0)
    return s.heldBase > 0n
      ? `Still open. ${held} arrived after the last payout and can be sent to ${recipient}.`
      : `Still open. Everything so far was sent to ${recipient}, and people can keep contributing.`;
  return null;
}

/** Where a locked collection is listed and what is said beside its status. */
function place(
  s: Standing,
  setback: RecipientSetback | null,
): Pick<CollectionSummary, 'tags' | 'tab' | 'archived' | 'mayArchive'> {
  const tag =
    setback !== null
      ? SETBACK[setback].tag
      : s.state === 'approval_expired' &&
        ({ label: 'Acceptance expired', tone: 'danger' } as const);
  return {
    tags: [
      ...(tag && !s.closed ? [tag] : []),
      ...moneyTags(s),
      ...(s.archived ? [{ label: 'Archived', tone: 'neutral' } as const] : []),
    ],
    tab: shelfOf(s),
    archived: s.archived,
    mayArchive: !s.archived && canArchive(s),
  };
}

/** The next step when the money decides it: someone can send it, or it is over. */
function moneyNext(s: Standing, href: string, mine: boolean): NextAction | null {
  if (s.state !== 'active')
    return s.closed ? { label: 'View collection', href, attention: false } : null;
  if (s.pending || s.unmatched) return { label: 'See status', href, attention: s.pending };
  if (s.heldBase > 0n && (s.closed || s.payouts > 0))
    return { label: 'Send the money', href, attention: mine };
  return s.closed ? { label: 'See the result', href, attention: false } : null;
}

function nextFor(d: Draft, href: string): NextAction {
  const self = isSelf(d);
  switch (d.state) {
    case 'draft':
      return {
        label: 'Continue draft',
        href: `/create?draft=${d.id}&step=${d.step}`,
        attention: true,
      };
    case 'invitation_pending':
      return d.declinedAt || d.inviteCancelledAt
        ? { label: 'Choose what to do next', href, attention: true }
        : { label: 'Open invitation', href, attention: false };
    case 'acceptance_pending':
      return { label: 'See status', href, attention: false };
    case 'accepted':
      return {
        label: self || d.codeConfirmed ? 'Open the collection' : 'Confirm check code',
        href,
        attention: true,
      };
    case 'approval_expired':
    case 'revoked':
      return { label: 'Choose what to do next', href, attention: true };
    case 'active':
      return { label: 'Share and view', href, attention: false };
    default:
      return { label: 'View', href, attention: false };
  }
}

/** Roles in a locally created collection: always organizer; receiver when self; contributor if they joined. */
export function rolesForDraft(d: Draft, contributing: boolean): MyRole[] {
  return [
    'organizing',
    ...(contributing ? (['contributing'] as const) : []),
    ...(isSelf(d) ? (['receiving'] as const) : []),
  ];
}

/** What ended the recipient's part of a simulated collection before it opened. */
export const draftSetback = (d: Draft): RecipientSetback | null =>
  d.state === 'approval_expired'
    ? 'expired'
    : d.state === 'revoked'
      ? 'withdrawn'
      : d.state !== 'invitation_pending'
        ? null
        : d.declinedAt
          ? 'declined'
          : d.inviteCancelledAt
            ? 'cancelled'
            : null;

/** The money and the clock, for a collection simulated in this browser. */
interface LocalMoney {
  closed: boolean;
  heldBase: bigint;
  payouts: number;
  pending: boolean;
}

export function summaryFromDraft(
  d: Draft,
  contributing = false,
  me: string = ORGANIZER,
  money?: LocalMoney,
): CollectionSummary {
  const href = `/collections/${d.id}`;
  const recipient = recipientLabel(d.input, me);
  const self = isSelf(d);
  const deadlineMs = d.frozen
    ? d.frozen.deadlineUnix * 1000
    : parseLocalDeadline(d.input.deadlineLocal, d.input.timeZone);
  const standing: Standing = {
    state: d.state,
    closed: d.frozen !== undefined && deadlineMs !== null && Date.now() >= deadlineMs,
    heldBase: 0n,
    payouts: 0,
    pending: ['acceptance_pending', 'revocation_pending', 'activation_pending'].includes(d.state),
    unmatched: false,
    archived: d.archivedAt !== undefined,
    ...money,
  };
  const { closed } = standing;
  const status = statusView(d.state, {
    self,
    recipient,
    codeConfirmed: d.codeConfirmed,
    setback: draftSetback(d),
    closed,
  });
  const summary: CollectionSummary = {
    id: d.id,
    cover: chosenCover(d.input),
    title: d.input.title.trim() || 'Untitled collection',
    recipient,
    organizer: me,
    roles: rolesForDraft(d, contributing),
    type: d.input.type,
    typeLabel: TYPE_COPY[d.input.type].name,
    state: d.state,
    status: { ...status, detail: moneyDetail(standing, self ? 'you' : recipient) ?? status.detail },
    ...place(standing, self ? null : draftSetback(d)),
    ...(d.state === 'draft' ? { tab: 'drafts' as const, mayArchive: false } : {}),
    closes: deadlineMs === null ? 'Not set yet' : formatDay(deadlineMs, d.input.timeZone),
    closed,
    next: moneyNext(standing, href, true) ?? nextFor(d, href),
    href: d.state === 'draft' ? `/create?draft=${d.id}&step=${d.step}` : href,
    local: true,
    updatedAt: d.updatedAt,
  };
  if (d.state === 'active') {
    let collected: string | undefined;
    try {
      const eco = computeEconomics(d.input);
      collected =
        d.input.type === 'flexible' || eco.amountBase === null ? '0 test USDC' : settle(0n);
    } catch {
      collected = undefined;
    }
    summary.progress = {
      collected: `${formatMinor(0n, d.input.currency)} · ${collected ?? ''}`.replace(/ · $/, ''),
      people: contributedText(0),
      expected: expectedText(Number(d.input.expectedMembers)),
    };
  }
  return summary;
}

/** Synthetic examples that make the organizer screens useful on first visit. Clearly labelled. */
export function seedSummaries(): CollectionSummary[] {
  const w = weddingDemo();
  const pub = w.roles.organizer;
  const seed = (
    s: Pick<
      CollectionSummary,
      'id' | 'title' | 'recipient' | 'roles' | 'type' | 'state' | 'closes' | 'next' | 'href'
    > &
      Partial<Pick<CollectionSummary, 'organizer' | 'progress' | 'closed' | 'cover'>> & {
        payouts?: number;
      },
  ): CollectionSummary => {
    const { payouts = 0, ...rest } = s;
    const standing: Standing = {
      state: s.state,
      closed: s.closed ?? false,
      heldBase: 0n,
      payouts,
      pending: false,
      unmatched: false,
      archived: false,
    };
    const status = statusView(s.state, {
      self: false,
      recipient: s.recipient,
      closed: standing.closed,
    });
    return {
      organizer: 'Dorcas',
      typeLabel: TYPE_COPY[s.type].name,
      status: { ...status, detail: moneyDetail(standing, s.recipient) ?? status.detail },
      ...place(standing, s.state === 'approval_expired' ? 'expired' : null),
      mayArchive: false, // examples are read-only
      local: false,
      ...rest,
    };
  };
  return [
    seed({
      id: DEMO_LINK_CODE,
      cover: 'wedding',
      title: w.title,
      recipient: w.recipient,
      roles: ['organizing', 'contributing'],
      type: 'minimum',
      state: 'active',
      closes: w.closes,
      progress: {
        collected: `${pub.collectedEstimates.NGN} · ${pub.collected}`,
        ...peopleLine(w.facts, true),
      },
      next: { label: 'View collection', href: `/collections/${DEMO_LINK_CODE}`, attention: false },
      href: `/collections/${DEMO_LINK_CODE}`,
    }),
    seed({
      id: 'seed-church-roof',
      title: 'Church roof fund',
      recipient: 'Pastor Bello',
      roles: ['organizing'],
      type: 'flexible',
      state: 'invitation_pending',
      closes: demoDayText(60),
      next: { label: 'Open invitation', href: '/collections/seed-church-roof', attention: false },
      href: '/collections/seed-church-roof',
    }),
    seed({
      id: 'seed-naming',
      title: "Ada's naming ceremony",
      recipient: 'Ada Obi',
      roles: ['organizing'],
      type: 'fixed',
      state: 'approval_expired',
      closes: demoDayText(20),
      next: { label: 'View collection', href: '/collections/seed-naming', attention: true },
      href: '/collections/seed-naming',
    }),
    seed({
      id: 'seed-farewell',
      title: 'Office farewell gift',
      recipient: 'Mrs Adeyemi',
      organizer: 'Chidi',
      roles: ['contributing'],
      type: 'fixed',
      state: 'active',
      closes: demoDayText(10),
      progress: { people: contributedText(14), expected: expectedText(18) },
      next: { label: 'View collection', href: '/collections/seed-farewell', attention: false },
      href: '/collections/seed-farewell',
    }),
    seed({
      id: 'seed-graduation',
      title: "Ife's graduation fund",
      recipient: 'Dorcas (you)',
      organizer: 'Bisi',
      roles: ['receiving'],
      type: 'flexible',
      state: 'active',
      closes: demoDayText(40),
      progress: { people: contributedText(9), expected: expectedText(12) },
      next: { label: 'View collection', href: '/collections/seed-graduation', attention: false },
      href: '/collections/seed-graduation',
    }),
    seed({
      id: 'seed-retirement',
      title: "Mr Okafor's retirement gift",
      recipient: 'Mr Okafor',
      roles: ['organizing'],
      type: 'fixed',
      state: 'active',
      closes: demoDayText(-12),
      closed: true,
      payouts: 1,
      progress: { people: contributedText(16), expected: expectedText(16) },
      next: { label: 'See the result', href: '/collections/seed-retirement', attention: false },
      href: '/collections/seed-retirement',
    }),
  ];
}

export const SEED_DETAIL_NOTE =
  'This is a made-up example to show how an organizer sees their collections. It is not connected to a real collection.';

export const inTab = (list: CollectionSummary[], tab: CollectionTab): CollectionSummary[] =>
  list.filter((c) => c.tab === tab);

export const parseTab = (v: unknown): CollectionTab =>
  v === 'drafts' || v === 'history' ? v : 'active';

/** Orders by what needs the organizer first, then most recently changed local work, then the rest. */
export function sortForAttention(list: CollectionSummary[]): CollectionSummary[] {
  return [...list].sort((a, b) => {
    const att = Number(b.next.attention) - Number(a.next.attention);
    if (att) return att;
    return (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '');
  });
}

/**
 * Replaces any stored or seeded progress with the shared accounting projection (fixture rows plus
 * this browser's confirmed payments, each counted once). `draft` is the local draft behind a
 * summary, or null for the example wedding.
 */
export function withLiveProgress(
  s: CollectionSummary,
  draft: Draft | null,
  data: ParticipationData,
): CollectionSummary {
  if (s.state !== 'active') return s;
  const ctx = draft ? ctxForDraft(draft) : s.id === DEMO_LINK_CODE ? ctxForWedding() : null;
  if (!ctx) return s;
  const part = partOf(data, ctx.code);
  const progress = liveProgress(ctx, part);
  if (!draft) return { ...s, progress };
  return {
    ...summaryFromDraft(draft, s.roles.includes('contributing'), s.organizer, {
      closed: part.closed === true || Date.now() >= ctx.deadlineMs,
      heldBase: accountingFor(ctx, part).heldBase,
      payouts: part.payouts?.length ?? 0,
      pending: part.attempts.some((a) => a.status === 'pending' || a.status === 'uncertain'),
    }),
    progress,
  };
}

// ------------------------------------------------------------------ account collections (Prompt 14)

/** A real collection RECORD of the signed-in account, as summarised by the server. */
export interface AccountCollectionFacts {
  cover?: string;
  id: string;
  title: string;
  state: CollectionState;
  type: CollectionType;
  deadlineUnix: number;
  roles: { organizer: boolean; recipient: boolean; memberNumber: string | null };
  organizerName: string;
  recipientName: string | null;
  heldBase: bigint;
  payouts: number;
  pending: boolean;
  unmatched: boolean;
  check?: BalanceCheck | null;
  /** The organizer paused new payments through Keo. */
  paused?: boolean;
  /** The amount rule still lets this member pay something. Missing or null: not known. */
  mayPay?: boolean | null;
  archived: boolean;
  /** Organizer only: the latest recipient invitation. */
  invitation: 'open' | 'used' | 'declined' | 'revoked' | 'expired' | null;
}

/** What ended the recipient's part before the collection opened, from the server's facts. */
export const accountSetback = (c: AccountCollectionFacts): RecipientSetback | null => {
  if (c.state === 'approval_expired') return 'expired';
  if (c.state === 'revoked') return 'withdrawn';
  if (c.state !== 'invitation_pending' || c.recipientName !== null) return null;
  switch (c.invitation) {
    case 'declined':
    case 'expired':
      return c.invitation;
    case 'revoked':
      return 'cancelled';
    default:
      return null;
  }
};

/** Status of a real collection record. `closed`: the closing date has passed. */
export function accountStatus(c: AccountCollectionFacts, closed: boolean): StatusView {
  const self = c.roles.organizer && c.roles.recipient;
  const recipient = self || c.roles.recipient ? 'you' : (c.recipientName ?? 'The recipient');
  const setback = accountSetback(c);
  const plain = statusView(c.state, { self, recipient, setback, closed, paused: c.paused });
  const money = moneyDetail(
    { ...c, closed },
    c.roles.recipient ? 'you' : (c.recipientName ?? 'the recipient'),
  );
  if (money) return { ...plain, detail: money };
  if (closed || c.state === 'active' || c.state === 'abandoned') return plain;
  if (self && c.state === 'draft')
    return {
      label: 'Not open yet',
      tone: 'info',
      detail:
        'The terms are saved. Accept as the recipient, then open it as the organizer. Each step uses your passkey.',
    };
  if (c.state === 'invitation_pending' && !setback)
    return {
      ...plain,
      detail: c.roles.recipient
        ? 'Review the terms and accept with your passkey. The organizer can then open it.'
        : c.recipientName
          ? `${c.recipientName} has joined and still needs to accept with a passkey.`
          : c.invitation === 'open'
            ? 'The invitation is ready. Waiting for the person you share it with.'
            : 'The terms are saved. Next, invite the person who will receive the money.',
    };
  if (c.roles.recipient && !self && c.state === 'accepted')
    return {
      ...plain,
      detail:
        'You accepted the terms. The organizer opens the collection after checking your code.',
    };
  if (c.roles.recipient && !self && (c.state === 'revoked' || c.state === 'approval_expired'))
    return {
      ...plain,
      detail:
        c.state === 'revoked'
          ? 'You took back your acceptance. The organizer can send you a new invitation.'
          : 'Your acceptance ran out before it opened. The organizer can send you a new invitation.',
    };
  // This summary has no check-code status. The live panel shows the current step.
  if (c.roles.organizer && !self && c.state === 'accepted')
    return {
      ...plain,
      detail:
        'The recipient accepted the terms. You can open the collection once the code is confirmed.',
    };
  return plain;
}

/** The one step this account can take now. Attention only when others are waiting for it. */
function accountNext(c: AccountCollectionFacts, href: string, closed: boolean): NextAction {
  const { organizer, recipient } = c.roles;
  const self = organizer && recipient;
  const step = (label: string, attention = true): NextAction => ({ label, href, attention });
  const money = moneyNext({ ...c, closed }, href, organizer || recipient);
  if (money) return money;
  if (c.state === 'active') {
    if (organizer) return step('Share and view', false);
    return step(c.mayPay === true && !c.paused ? 'View and contribute' : 'View collection', false);
  }
  switch (c.state) {
    case 'draft':
      return self ? step('Accept and open') : step('View collection', false);
    case 'invitation_pending':
      if (recipient) return step('Review and accept');
      if (!organizer || c.recipientName !== null) return step('View collection', false);
      if (accountSetback(c)) return step('Choose what to do next');
      return c.invitation === 'open'
        ? step('View invitation', false)
        : step('Invite the recipient');
    case 'accepted':
      if (self) return step('Open the collection');
      return organizer ? step('Review next step') : step('View acceptance', false);
    case 'revoked':
    case 'approval_expired':
      return organizer
        ? step(self && c.state === 'approval_expired' ? 'Accept again' : 'Choose what to do next')
        : step('View collection', false);
    case 'abandoned':
      return step('View collection', false);
    default:
      return step('See status', false);
  }
}

/** Summary card for an account-owned collection. Only facts the server authorised are used. */
export function summaryFromAccountCollection(
  c: AccountCollectionFacts,
  closed: boolean,
): CollectionSummary {
  const href = `/collections/${c.id}`;
  const roles: MyRole[] = [];
  if (c.roles.organizer) roles.push('organizing');
  if (c.roles.memberNumber !== null) roles.push('contributing');
  if (c.roles.recipient) roles.push('receiving');
  return {
    id: c.id,
    cover: chosenCover(c),
    title: c.title,
    recipient: c.roles.recipient ? 'you' : (c.recipientName ?? NO_RECIPIENT),
    organizer: c.roles.organizer ? 'you' : c.organizerName,
    roles,
    type: c.type,
    typeLabel: TYPE_COPY[c.type].name,
    state: c.state,
    status: accountStatus(c, closed),
    ...place({ ...c, closed }, c.roles.organizer && c.roles.recipient ? null : accountSetback(c)),
    closes: formatDay(c.deadlineUnix * 1000, 'Africa/Lagos'),
    closed,
    next: accountNext(c, href, closed),
    href,
    local: false,
  };
}
