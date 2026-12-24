// The organizer's progress message (K16, D70), built on the server from the very projection the
// collection page shows. The browser receives only the finished text, never the figures behind it.
import type { AccountCollectionDetail, AccountCollectionSummary } from '@keo/db';
import {
  CIRCLE_TESTNET_USDC,
  dailyRate,
  totalNamesOnePayer,
  whatsappSummary,
  type FxObservation,
} from '@keo/shared';
import { lagosTime } from './collections';
import { rateDay } from './estimates';

export type ProgressShare =
  | { ready: true; text: string; notes: string[] }
  /** Nothing is offered: the figures cannot be stood behind right now. */
  | { ready: false; reason: string };

/** Null when there is nothing to share: not the organizer, or the collection is not open. */
export function progressShare(
  c: AccountCollectionDetail,
  facts: Pick<AccountCollectionSummary, 'check' | 'unmatched' | 'heldBase'>,
  closed: boolean,
  /** Without a recent rate the message gives test USDC only. */
  fx: FxObservation | null,
): ProgressShare | null {
  const { accounting } = c.view;
  if (!c.view.roles.organizer || c.state !== 'active' || !accounting) return null;
  if (facts.unmatched || accounting.inconsistent)
    return {
      ready: false,
      reason:
        'Keo’s records and the network balance do not agree yet, so an update could be wrong. Check the collection again first.',
    };
  if (!facts.check?.at)
    return {
      ready: false,
      reason:
        'Keo has not confirmed the balance with the network yet. Check the collection first, then share.',
    };
  // The figures and the check are two reads. If a payment was counted in between, they differ.
  if (facts.heldBase !== accounting.heldBase)
    return { ready: false, reason: 'A payment is being counted. Reload the page in a moment.' };
  const { at, state } = facts.check;
  const stale = state !== 'current';
  const notes: string[] = [];
  if (stale)
    notes.push(
      `The balance was last confirmed on ${lagosTime(at)}. Newer payments may be missing, and the message says so.`,
    );
  if (totalNamesOnePayer(accounting))
    notes.push(
      'Only one person has contributed, so the total would show what they gave. The message leaves it out.',
    );
  return {
    ready: true,
    notes,
    text: whatsappSummary({
      title: c.title,
      accounting,
      asset: CIRCLE_TESTNET_USDC,
      rate: fx && dailyRate(fx, 'NGN'),
      rateDay: fx && rateDay(fx.updatedAt),
      recipientName: c.recipientName,
      closes: lagosTime(new Date(c.deadlineUnix * 1000).toISOString()),
      closed,
      checked: lagosTime(at),
      stale,
    }),
  };
}
