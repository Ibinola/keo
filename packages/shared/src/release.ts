// D04 release authorization, exactly. Mirrors the on-chain rule; the contract is authoritative,
// this lets the app explain and pre-check. Goals never take part.
export type ReleaseCaller = 'organizer' | 'other';

export interface ReleaseState {
  /** Ledger/close time in unix seconds. */
  now: number;
  deadline: number;
  /** Confirmed payouts with an amount above zero. A zero-balance release is not counted. */
  positivePayouts: number;
  balanceBase: bigint;
}

export type ReleaseDecision =
  | { allowed: true; reason: 'organizer-before-deadline' | 'after-deadline' | 'late-funds' }
  | { allowed: false; reason: 'organizer-only-before-deadline' | 'nothing-to-release' };

export function releaseDecision(caller: ReleaseCaller, s: ReleaseState): ReleaseDecision {
  // A zero balance unlocks nothing: the call changes nothing and never counts as a payout.
  if (s.balanceBase <= 0n) return { allowed: false, reason: 'nothing-to-release' };
  if (s.positivePayouts > 0) return { allowed: true, reason: 'late-funds' };
  if (s.now >= s.deadline) return { allowed: true, reason: 'after-deadline' };
  return caller === 'organizer'
    ? { allowed: true, reason: 'organizer-before-deadline' }
    : { allowed: false, reason: 'organizer-only-before-deadline' };
}
