import { formatDeadline } from '../../lib/draft';
import { Notice } from '../ui/Display';

/** Why nobody can pay through Keo right now (F15). Said where the payment action would be. */
export function PausedNotice({
  deadlineUnix,
  youOrganize = false,
  mayJoin = false,
  refused = false,
}: {
  deadlineUnix: number;
  youOrganize?: boolean;
  /** Shown before joining: a pause does not stop people from joining. */
  mayJoin?: boolean;
  /** A payment was just refused because of the pause: say so here, once, and announce it. */
  refused?: boolean;
}) {
  return (
    <Notice tone="warning" title="Contributions paused" live={refused}>
      {refused && 'Your payment was not started, and nothing was sent. '}
      {youOrganize ? 'You have' : 'The organizer has'} paused new payments through Keo.{' '}
      {youOrganize ? 'You' : 'They'} can resume them before the collection closes on{' '}
      {formatDeadline(deadlineUnix * 1000, 'Africa/Lagos')}. Payments already submitted can still
      arrive and count.
      {mayJoin && ' You can already join, and pay once contributions resume.'}
    </Notice>
  );
}
