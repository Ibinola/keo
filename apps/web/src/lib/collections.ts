// Collection summaries for the organizer screens: one shape for the synthetic examples and for
// locally created drafts. Status words come from the shared lifecycle states; nothing here moves
// money or invents balances. Seeds are labelled demonstration examples, not Dorcas's real data.
import type { CollectionState, CollectionType } from '@keo/shared';
import { formatMinor } from '@keo/shared';
import { DEMO_LINK_CODE, weddingDemo } from './demo';
import {
  computeEconomics,
  formatDay,
  isSelf,
  ORGANIZER,
  parseLocalDeadline,
  recipientLabel,
  settle,
  type Draft,
} from './draft';
import {
  ctxForDraft,
  ctxForWedding,
  liveProgress,
  partOf,
  type ParticipationData,
} from './participation';
import { TYPE_COPY, type Tone } from './present';

export type MyRole = 'organizing' | 'contributing' | 'receiving';

export interface StatusView {
  label: string;
  tone: Tone;
  /** One plain sentence on what is happening. */
  detail: string;
}

export interface NextAction {
  label: string;
  href: string;
  /** Needs the organizer's attention now. */
  attention: boolean;
}

export interface CollectionSummary {
  id: string;
  title: string;
  recipient: string;
  organizer: string;
  /** Every role the viewer holds in this collection. One collection can be all three. */
  roles: MyRole[];
  type: CollectionType;
  typeLabel: string;
  state: CollectionState;
  status: StatusView;
  closes: string;
  /** Active collections only. */
  progress?: { collected?: string; people: string };
  next: NextAction;
  href: string;
  /** A locally saved draft (can be resumed or discarded). Seeds are read-only examples. */
  local: boolean;
  updatedAt?: string;
}

export function statusView(
  state: CollectionState,
  opts: { self: boolean; recipient: string; codeConfirmed?: boolean; declined?: boolean },
): StatusView {
  const r = opts.recipient;
  switch (state) {
    case 'draft':
      return {
        label: 'Draft',
        tone: 'neutral',
        detail: 'Not sent yet. You can still change anything.',
      };
    case 'invitation_pending':
      if (opts.declined)
        return {
          label: 'Declined',
          tone: 'danger',
          detail: `${r} declined. Send a new invitation or cancel the collection.`,
        };
      return {
        label: 'Waiting for recipient',
        tone: 'warning',
        detail: `${r} has not accepted yet.`,
      };
    case 'acceptance_pending':
      return {
        label: 'Confirming acceptance',
        tone: 'warning',
        detail: 'Waiting for the acceptance to be confirmed.',
      };
    case 'accepted':
      return opts.self || opts.codeConfirmed
        ? {
            label: 'Ready to activate',
            tone: 'info',
            detail: 'Everything is agreed. Activate to open it.',
          }
        : {
            label: 'Recipient accepted',
            tone: 'info',
            detail: `${r} accepted. Confirm the check code to continue.`,
          };
    case 'approval_expired':
      return {
        label: 'Approval expired',
        tone: 'danger',
        detail: 'The invitation ran out before the collection opened. Send a new one.',
      };
    case 'revocation_pending':
      return {
        label: 'Taking back approval',
        tone: 'warning',
        detail: 'The approval stays valid until this is confirmed.',
      };
    case 'revoked':
      return {
        label: 'Approval withdrawn',
        tone: 'danger',
        detail: `${r} withdrew. Send a new invitation.`,
      };
    case 'activation_pending':
      return { label: 'Opening', tone: 'warning', detail: 'Waiting for the collection to open.' };
    case 'active':
      return { label: 'Active', tone: 'success', detail: 'Open for contributions.' };
    case 'abandoned':
      return { label: 'Abandoned', tone: 'neutral', detail: 'This collection was cancelled.' };
  }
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
      return d.declinedAt
        ? { label: 'Send a new invitation', href, attention: true }
        : { label: 'Open invitation', href, attention: false };
    case 'acceptance_pending':
      return { label: 'See status', href, attention: false };
    case 'accepted':
      return {
        label: self || d.codeConfirmed ? 'Activate' : 'Confirm check code',
        href,
        attention: true,
      };
    case 'approval_expired':
    case 'revoked':
      return { label: 'Send a new invitation', href, attention: true };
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

export function summaryFromDraft(
  d: Draft,
  contributing = false,
  me: string = ORGANIZER,
): CollectionSummary {
  const href = `/collections/${d.id}`;
  const recipient = recipientLabel(d.input, me);
  const self = isSelf(d);
  const deadlineMs = d.frozen
    ? d.frozen.deadlineUnix * 1000
    : parseLocalDeadline(d.input.deadlineLocal, d.input.timeZone);
  const summary: CollectionSummary = {
    id: d.id,
    title: d.input.title.trim() || 'Untitled collection',
    recipient,
    organizer: me,
    roles: rolesForDraft(d, contributing),
    type: d.input.type,
    typeLabel: TYPE_COPY[d.input.type].name,
    state: d.state,
    status: statusView(d.state, {
      self,
      recipient,
      codeConfirmed: d.codeConfirmed,
      declined: Boolean(d.declinedAt),
    }),
    closes: deadlineMs === null ? 'Not set yet' : formatDay(deadlineMs, d.input.timeZone),
    next: nextFor(d, href),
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
      people: `0 of ${d.input.expectedMembers} contributed`,
    };
  }
  return summary;
}

/** Synthetic examples that make the organizer screens useful on first visit. Clearly labelled. */
export function seedSummaries(): CollectionSummary[] {
  const w = weddingDemo();
  const pub = w.roles.organizer;
  const seed = (
    s: Omit<CollectionSummary, 'local' | 'next' | 'status' | 'typeLabel' | 'organizer'> & {
      organizer?: string;
      next: NextAction;
    },
  ): CollectionSummary => ({
    organizer: 'Dorcas',
    typeLabel: TYPE_COPY[s.type].name,
    status: statusView(s.state, { self: false, recipient: s.recipient }),
    local: false,
    ...s,
  });
  return [
    seed({
      id: DEMO_LINK_CODE,
      title: w.title,
      recipient: w.recipient,
      roles: ['organizing', 'contributing'],
      type: 'minimum',
      state: 'active',
      closes: w.closes,
      progress: {
        collected: `${pub.collectedEstimates.NGN} · ${pub.collected}`,
        people: `${w.contributors} of ${w.expected} contributed`,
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
      closes: '28 Feb 2027',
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
      closes: '10 Jan 2027',
      next: { label: 'Send a new invitation', href: '/collections/seed-naming', attention: true },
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
      closes: '20 Dec 2026',
      progress: { people: '14 of 18 contributed' },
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
      closes: '31 Jan 2027',
      progress: { people: '9 people contributed' },
      next: { label: 'View collection', href: '/collections/seed-graduation', attention: false },
      href: '/collections/seed-graduation',
    }),
  ];
}

export const SEED_DETAIL_NOTE =
  'This is a made-up example to show how an organizer sees their collections. It is not connected to a real collection.';

export type CollectionFilter = 'all' | 'organizing' | 'contributing' | 'receiving' | 'drafts';

export function filterCollections(
  list: CollectionSummary[],
  f: CollectionFilter,
): CollectionSummary[] {
  switch (f) {
    case 'all':
      return list;
    case 'drafts':
      return list.filter((c) => c.state === 'draft');
    default:
      return list.filter((c) => c.roles.includes(f));
  }
}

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
  return { ...s, progress: liveProgress(ctx, partOf(data, ctx.code)) };
}

// ------------------------------------------------------------------ account collections (Prompt 14)

/** A real collection RECORD of the signed-in account, as summarised by the server. */
export interface AccountCollectionFacts {
  id: string;
  title: string;
  state: CollectionState;
  type: CollectionType;
  deadlineUnix: number;
  roles: { organizer: boolean; recipient: boolean; memberNumber: string | null };
}

/**
 * Summary card for an account-owned collection. Only facts the server authorised are used; live
 * steps that do not exist yet (invitation delivery, acceptance, activation) are stated as such.
 */
export function summaryFromAccountCollection(c: AccountCollectionFacts): CollectionSummary {
  const href = `/collections/${c.id}`;
  const roles: MyRole[] = [];
  if (c.roles.organizer) roles.push('organizing');
  if (c.roles.memberNumber !== null) roles.push('contributing');
  if (c.roles.recipient) roles.push('receiving');
  const status: StatusView =
    c.state === 'invitation_pending'
      ? {
          label: 'Terms locked',
          tone: 'info',
          detail:
            'Saved to your account. Inviting the recipient needs the live test-network step, which is not available yet.',
        }
      : statusView(c.state, { self: false, recipient: 'the recipient' });
  return {
    id: c.id,
    title: c.title,
    recipient: 'the recipient',
    organizer: c.roles.organizer ? 'you' : 'the organizer',
    roles,
    type: c.type,
    typeLabel: TYPE_COPY[c.type].name,
    state: c.state,
    status,
    closes: formatDay(c.deadlineUnix * 1000, 'Africa/Lagos'),
    next: { label: 'Open', href, attention: false },
    href,
    local: false,
  };
}
