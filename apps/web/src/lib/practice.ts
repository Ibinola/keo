// The practice run: one person plays every part of a simulated collection, from creating it to the
// payout. Pure logic. It adds only what the signed-out journey lacked (friends who pay, a payout,
// who acts next); terms, amounts and payout permission still come from @keo/shared, so practice
// follows the same rules as the real app. Everything is kept in this browser (draft-store.ts,
// participation-store.ts). There is no wallet, account, server record or Stellar transaction.
import {
  contributionBaseFromEntered,
  demoRate,
  KeoError,
  parseMinor,
  releaseDecision,
  validateGuidedContribution,
  WEDDING_CAPTURED_AT,
  type ReleaseDecision,
} from '@keo/shared';
import { demoDay } from './demo-dates';
import {
  AMOUNT_SUGGESTIONS,
  emptyInput,
  inviteCode,
  isSelf,
  ORGANIZER,
  recipientWho,
  type Draft,
  type DraftInput,
} from './draft';
import {
  accountingFor,
  ASSET,
  ctxForDraft,
  nextMemberNumber,
  practiceClosed,
  type Attempt,
  type Ctx,
  type Part,
  type Payout,
  type Player,
} from './participation';

// ------------------------------------------------------------------------------------ payout

export const balanceOf = (ctx: Ctx, part: Part): bigint => accountingFor(ctx, part).heldBase;

/** The contract's payout rule (D04), from the shared mirror. `closed` is the simulated deadline. */
export function payoutDecision(ctx: Ctx, part: Part, who: Player, nowMs: number): ReleaseDecision {
  return releaseDecision(who === 'organizer' ? 'organizer' : 'other', {
    now: part.closed ? Math.max(nowMs, ctx.deadlineMs) : nowMs,
    deadline: ctx.deadlineMs,
    positivePayouts: part.payouts?.length ?? 0,
    balanceBase: balanceOf(ctx, part),
  });
}

/** A review is a guard, never an instruction to send a partial amount. */
export type PayoutReview = { balance: bigint; count: number };

export function matchesReview(review: PayoutReview, balance: bigint, part: Part) {
  return review.balance === balance && review.count === (part.payouts?.length ?? 0);
}

/** Sends the whole balance. There is no amount or destination to choose, as in the contract. */
export function payOut(
  ctx: Ctx,
  part: Part,
  who: Player,
  id: string,
  now: Date,
  review?: PayoutReview,
): Part {
  if (review && !matchesReview(review, balanceOf(ctx, part), part))
    throw new KeoError('INVALID_TRANSITION', 'The collection changed. Check the balance again.');
  if (!ctx.active) throw new KeoError('INVALID_TRANSITION', 'This collection is not open.');
  if (!payoutDecision(ctx, part, who, now.getTime()).allowed)
    throw new KeoError('INVALID_TRANSITION', 'This payout is not allowed.');
  const payout: Payout = {
    id,
    base: balanceOf(ctx, part).toString(),
    by: who,
    createdAt: now.toISOString(),
  };
  return { ...part, payouts: [...(part.payouts ?? []), payout] };
}

// ----------------------------------------------------------------------------------- friends

const FRIENDS = ['Tunde', 'Amina', 'Chidi', 'Zainab', 'Emeka', 'Ngozi', 'Bola', 'Sani'] as const;
const TIMES = [1n, 2n, 1n, 3n] as const;

/** The next made-up contributor, or null when everyone expected has contributed. */
export function nextFriend(ctx: Ctx, part: Part): string | null {
  if (accountingFor(ctx, part).contributorCount >= ctx.terms.expectedMembers) return null;
  const taken = new Set(
    [ctx.recipient, ctx.organizer, ...part.members.map((m) => m.name)].map((n) => n.toLowerCase()),
  );
  return FRIENDS.find((f) => !taken.has(f.toLowerCase())) ?? null;
}

/** One friend joins and pays an amount the collection's own rule accepts. */
export function friendPays(ctx: Ctx, part: Part, id: string, nowIso: string): Part {
  const name = nextFriend(ctx, part);
  if (!ctx.active || !name) throw new KeoError('INVALID_TRANSITION', 'Nobody else to add.');
  const turn = FRIENDS.indexOf(name as (typeof FRIENDS)[number]);
  const { type, amountBase } = ctx.terms;
  const suggested = AMOUNT_SUGGESTIONS[ctx.entryCurrency];
  const base =
    amountBase === null
      ? contributionBaseFromEntered(
          parseMinor(suggested[turn % suggested.length]!),
          demoRate(ctx.entryCurrency, WEDDING_CAPTURED_AT),
          ASSET.decimals,
        )
      : type === 'fixed'
        ? amountBase
        : amountBase * TIMES[turn % TIMES.length]!;
  validateGuidedContribution(ctx.terms, 0n, base);
  const number = nextMemberNumber(ctx, part);
  const attempt: Attempt = {
    id,
    key: `friend-${id}`,
    memberNumber: number,
    base: base.toString(),
    enteredMinor: null,
    currency: ctx.entryCurrency,
    status: 'confirmed',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  return {
    ...part,
    members: [...part.members, { number, name, kind: 'contributor', joinedAt: nowIso }],
    attempts: [...part.attempts, attempt],
  };
}

// ------------------------------------------------------------------------------------- guide

export const STAGES = ['Create', 'Accept', 'Open', 'Pay in', 'Pay out'] as const;

export interface Guide {
  /** How many of STAGES are finished. */
  done: number;
  /** Whose turn it is. */
  who: Player;
  /** What that person does next. */
  text: string;
  /** The same step, as everyone else reads it. */
  next: string;
}

/** Whether the run waits for someone else, so switching to them is the one next step (D83). */
export const othersTurn = (guide: Guide, as: Player): boolean =>
  guide.done < STAGES.length && guide.who !== as;

/** Where a player looks at this collection. Null when that player has no screen of their own. */
export function screenFor(draft: Draft, who: Player): string | null {
  if (who === 'organizer')
    return draft.state === 'draft'
      ? `/create?draft=${draft.id}&step=${draft.step}`
      : `/collections/${draft.id}`;
  if (draft.state === 'draft' || (who === 'recipient' && isSelf(draft))) return null;
  return who === 'recipient' ? `/invite/${inviteCode(draft)}` : `/c/new-${draft.id}`;
}

export function guideFor(draft: Draft | null, part: Part, nowMs = Date.now()): Guide {
  const turn = (done: number, who: Player, text: string, next = text): Guide => ({
    done,
    who,
    text,
    next,
  });
  if (!draft) return turn(0, 'organizer', 'Set up the collection in four short steps.');
  const { who: name, Who: Name } = recipientWho(draft.input);
  const self = isSelf(draft);
  const chooses = `${ORGANIZER} chooses what to do now.`;
  switch (draft.state) {
    case 'draft':
      return turn(
        0,
        'organizer',
        draft.step < 4
          ? 'Set up the collection in four short steps.'
          : self
            ? 'Check the details, then accept as the recipient.'
            : `Check the details, then invite ${name}. You can change anything.`,
      );
    case 'invitation_pending':
      if (draft.declinedAt)
        return turn(
          1,
          'organizer',
          `${Name} declined. Choose what to do next.`,
          `${Name} declined. ${chooses}`,
        );
      if (draft.inviteCancelledAt)
        return turn(
          1,
          'organizer',
          'You cancelled the invitation. Invite again, copy the collection or cancel it.',
          `${ORGANIZER} cancelled the invitation. ${chooses}`,
        );
      return turn(
        1,
        'recipient',
        'Read the terms and accept.',
        `Next, ${name} reads the terms and accepts.`,
      );
    case 'acceptance_pending':
      return turn(
        1,
        self ? 'organizer' : 'recipient',
        'Press “Simulate the network confirming” to finish accepting.',
        `Next, ${name} finishes accepting.`,
      );
    case 'accepted':
      return turn(
        2,
        'organizer',
        self || draft.codeConfirmed
          ? 'Open the collection so people can pay.'
          : `Enter the check code from ${name}’s screen, then open the collection.`,
        `Next, ${ORGANIZER} opens the collection so people can pay.`,
      );
    case 'active':
      break;
    case 'abandoned':
      return turn(1, 'organizer', 'This collection was cancelled. Duplicate it to go on.', chooses);
    default:
      return turn(1, 'organizer', 'Check the collection page for the next step.', chooses);
  }
  const ctx = ctxForDraft(draft);
  const paid = part.payouts?.length ?? 0;
  const held = ctx ? balanceOf(ctx, part) : 0n;
  if (ctx && practiceClosed(ctx, part, nowMs)) {
    if (held > 0n)
      return turn(
        paid ? 5 : 4,
        'organizer',
        'The collection is closed. Anyone can send the balance to the agreed recipient.',
      );
    return turn(5, 'organizer', 'The collection is closed. There is no money left to send.');
  }
  if (paid === 0 && held === 0n)
    return turn(
      3,
      'contributor',
      'Pay into the collection.',
      'Next, a contributor pays into the collection.',
    );
  if (paid === 0)
    return turn(
      4,
      'organizer',
      self ? 'Send the money to yourself.' : `Send the money to ${name}.`,
      `Next, ${ORGANIZER} sends the money to ${self ? 'their own account' : name}.`,
    );
  if (held === 0n)
    return turn(
      5,
      'contributor',
      'You finished. To go further, pay in late and see who can send that money.',
    );
  return turn(
    5,
    'contributor',
    `Late money arrived. Any contributor can send it now, but still only to ${self ? 'the same person' : name}.`,
  );
}

// ----------------------------------------------------------------------------------- example

/** A filled-in collection for people who would rather change an example than type one. */
export function exampleInput(timeZone: string, nowMs: number): DraftInput {
  return {
    ...emptyInput(timeZone),
    title: 'Amaka’s 60th birthday',
    description: 'A party and one gift from all of us.',
    occasion: 'Birthday',
    expectedMembers: '8',
    deadlineLocal: `${new Date(demoDay(14, nowMs)).toISOString().slice(0, 10)}T18:00`,
    type: 'minimum',
    amount: '2000',
    recipientName: 'Amaka',
  };
}
