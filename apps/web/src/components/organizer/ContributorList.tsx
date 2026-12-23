// Organizer only: each member's credited total, from the same accounting as the collection totals.
import type { Accounting, CollectionType } from '@keo/shared';
import { settle } from '../../lib/draft';
import { memberStatusView } from '../../lib/present';
import { StatusBadge } from '../ui/Display';

export function ContributorList({ type, acc }: { type: CollectionType; acc: Accounting }) {
  return (
    <ul className="k-plain-list k-divided">
      {acc.members.map((m) => {
        const status = memberStatusView(type, m.status);
        return (
          <li key={m.memberNumber} className="k-person">
            <span className="k-person__who">
              <strong>{m.name}</strong>
              <span className="k-small k-muted">Member {m.memberNumber}</span>
            </span>
            <span className="k-person__money k-num">
              <strong>{settle(m.paidBase)}</strong>
              {m.outstandingBase !== null && m.outstandingBase > 0n && (
                <span className="k-small k-muted">{settle(m.outstandingBase)} left</span>
              )}
              {m.overpaidBase > 0n && (
                <span className="k-small k-muted">{settle(m.overpaidBase)} extra</span>
              )}
            </span>
            <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
          </li>
        );
      })}
    </ul>
  );
}
