// Where a collection stands for one person (D67). Three separate questions, never one state:
// the lifecycle (lifecycle.ts), the money (held, paid out, unfinished) and that person's own
// shelf (archived). Money always wins: nothing unfinished can be put out of sight.
import type { CollectionState } from './lifecycle';

/** Whether an organizer may cancel a collection that has not opened, and why not. */
export type CancelCheck =
  | 'ok'
  | 'already' // cancelled before: repeating it changes nothing
  | 'pending' // a step was sent and may still complete on the network
  | 'accepted' // the recipient's approval is live on the network and could still be used
  | 'open'; // it opened: people may have paid, and the terms are final

export function cancelCheck(s: CollectionState): CancelCheck {
  switch (s) {
    case 'draft':
    case 'invitation_pending':
    case 'revoked':
    case 'approval_expired':
      return 'ok';
    case 'acceptance_pending':
    case 'revocation_pending':
    case 'activation_pending':
      return 'pending';
    case 'accepted':
      return 'accepted';
    case 'active':
      return 'open';
    case 'abandoned':
      return 'already';
  }
}

/** How long a confirmed balance counts as current, in seconds. */
export const BALANCE_CURRENT_SECONDS = 600;

/**
 * How far the recorded balance of an opened collection can be relied on. Money can be sent to it
 * directly at any time, and Keo only knows once it has read the network.
 */
export interface BalanceCheck {
  /**
   * current: the network agreed with the records in the last few minutes.
   * old: it agreed, but longer ago. Money may have arrived since.
   * unconfirmed: never checked, or the latest check could not finish.
   */
  state: 'current' | 'old' | 'unconfirmed';
  /** When the network last agreed with the records. */
  at: string | null;
}

export interface Standing {
  state: CollectionState;
  /** The closing date has passed. */
  closed: boolean;
  /** Settlement money received and not yet sent to the recipient, whoever paid it and however. */
  heldBase: bigint;
  /** Successful payouts of more than zero. */
  payouts: number;
  /** A step or payment was sent and its result is not known yet. */
  pending: boolean;
  /** The records and the network balance do not agree yet, or it holds money not counted so far. */
  unmatched: boolean;
  /** Absent when there is no network balance: a collection that never opened, or a simulated one. */
  check?: BalanceCheck | null;
  /** The organizer paused new payments through Keo. Never decides where the collection is listed. */
  paused?: boolean;
  /** This person's own preference. It changes nothing for anyone else. */
  archived: boolean;
}

/** Nothing more can happen here except late money: cancelled, or past its closing date. */
export const isInactive = (s: Pick<Standing, 'state' | 'closed'>): boolean =>
  s.state === 'abandoned' || s.closed;

/** Something about money or a sent step is not finished, whatever the lifecycle says. */
export const isUnfinished = (s: Pick<Standing, 'heldBase' | 'pending' | 'unmatched'>): boolean =>
  s.heldBase > 0n || s.pending || s.unmatched;

export const canArchive = (s: Standing): boolean => isInactive(s) && !isUnfinished(s);

/**
 * The tab a locked collection belongs in. Unfinished money keeps it in Active even when it is
 * closed, cancelled or archived. Late money moves it back only once Keo has found it, which can
 * take a while, so an old or failed check is shown beside it (`check`).
 */
export const shelfOf = (s: Standing): 'active' | 'history' =>
  isUnfinished(s) ? 'active' : s.archived || isInactive(s) ? 'history' : 'active';
