// What to tell a person when an approval request does not come back cleanly. The distinction that
// matters for money: Keo's server said no (nothing further happens), or nobody knows yet (the
// connection dropped after the approval left the browser). The second must never read as "try again".
import { ApiError } from './api';

export type FailureKind = 'cancelled' | 'refused' | 'throttled' | 'unknown';

/** True when a request may have been processed although no usable answer came back. */
export function outcomeUnknown(e: unknown): boolean {
  if (!(e instanceof ApiError)) return false;
  // A refusal from Keo carries its own code; INTERNAL and gateway pages say nothing about the result.
  return e.code === 'NETWORK' || (e.status >= 500 && e.code === 'INTERNAL');
}

export function approvalFailure(
  e: unknown,
  copy: { refused: string; unknown: string },
): { kind: FailureKind; text: string } {
  if (e instanceof Error && e.name === 'NotAllowedError')
    return {
      kind: 'cancelled',
      text: 'The passkey approval was cancelled. Nothing was signed or sent.',
    };
  if (outcomeUnknown(e)) return { kind: 'unknown', text: copy.unknown };
  // Only the short limit is worth keeping the review open for: a 24-hour one outlasts any approval.
  if (e instanceof ApiError)
    return {
      kind:
        e.code === 'RATE_LIMITED' && (e.limit === null || e.limit === 'short')
          ? 'throttled'
          : 'refused',
      text: e.message,
    };
  return { kind: 'refused', text: copy.refused };
}
