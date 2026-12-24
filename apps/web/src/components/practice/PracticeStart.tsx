'use client';

// The start page's main choice: begin a simulated collection, or go on with one.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight } from 'lucide-react';
import { useAccount } from '../../lib/account';
import { createDraft, useDrafts } from '../../lib/draft-store';
import { partOf } from '../../lib/participation';
import { useParticipation } from '../../lib/participation-store';
import { exampleInput, guideFor, screenFor } from '../../lib/practice';
import { Button, LinkButton } from '../ui/Button';
import { StartOver } from './PracticeGuide';

export function PracticeStart() {
  const account = useAccount();
  const router = useRouter();
  const drafts = useDrafts();
  const data = useParticipation();
  if (account)
    return (
      <p>
        You are signed in as {account.displayName}. Practice runs only work signed out, so they can
        never mix with your account. <Link href="/profile">Sign out from your profile</Link> to
        start one.
      </p>
    );
  // A cancelled or archived collection is finished with: there is nothing to continue.
  const latest = (drafts ?? [])
    .filter((d) => d.state !== 'abandoned' && !d.archivedAt)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  const example = () => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Lagos';
    const d = createDraft(exampleInput(zone, Date.now()), 4);
    router.push(`/create?draft=${d.id}&step=4`);
  };
  const resume = latest
    ? screenFor(latest, guideFor(latest, partOf(data, `new-${latest.id}`)).who)
    : null;
  return (
    <div className="k-start__actions">
      {latest && resume && (
        <LinkButton href={resume} iconEnd={ArrowRight} className="k-btn--on-brand">
          Continue “{latest.input.title.trim() || 'Untitled collection'}”
        </LinkButton>
      )}
      <LinkButton
        href="/create"
        iconEnd={latest ? undefined : ArrowRight}
        className={latest ? 'k-btn--quiet-on-brand' : 'k-btn--on-brand'}
      >
        Create a collection
      </LinkButton>
      <Button variant="ghost" className="k-btn--quiet-on-brand" onClick={example}>
        Start from a filled-in example
      </Button>
      {(drafts ?? []).length > 0 && (
        <div className="k-start__reset">
          <StartOver />
        </div>
      )}
    </div>
  );
}
