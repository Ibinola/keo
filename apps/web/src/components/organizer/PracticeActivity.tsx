'use client';

import Link from 'next/link';
import { useDrafts } from '../../lib/draft-store';
import { useParticipation } from '../../lib/participation-store';
import { practiceActivity } from '../../lib/practice-activity';
import { PageHeader } from '../shell/AppShell';
import { LinkButton } from '../ui/Button';
import { LoadingCard } from '../ui/States';

export function PracticeActivity() {
  const drafts = useDrafts();
  const data = useParticipation();
  if (!drafts || !data) return <LoadingCard label="Opening activity" />;
  const entries = practiceActivity(drafts, data, Date.now());
  return (
    <div className="k-stack k-dashboard">
      <PageHeader
        title="Activity"
        description="Simulated activity from collections you started in this browser. Anyone using this browser can see these names and amounts."
      />
      {entries.length ? (
        <ul className="k-plain-list k-log">
          {entries.map((e) => (
            <li key={e.key}>
              <div className="k-row k-between">
                <strong>{e.label}</strong>
                {e.amount && <span className="k-num">{e.amount}</span>}
              </div>
              <div className="k-row k-between k-small">
                <Link className="k-tap" href={e.href}>
                  {e.title}
                </Link>
                <span className="k-muted">{e.date}</span>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="k-stack">
          <p>Nothing has happened yet.</p>
          <div>
            <LinkButton href="/create">Start a collection</LinkButton>
          </div>
        </div>
      )}
      <p className="k-small k-muted">
        Practice payments never reach Stellar. <Link href="/sign-in?next=/activity">Sign in</Link>{' '}
        to see your account activity or{' '}
        <Link href="/evidence">see transactions recorded on Testnet</Link>.
      </p>
    </div>
  );
}
