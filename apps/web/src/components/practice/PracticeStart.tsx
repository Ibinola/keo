'use client';

// The start page's main choice: run the filled-in birthday, or go on with a run already begun.
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight } from 'lucide-react';
import { KeoError } from '@keo/shared';
import { useAccount } from '../../lib/account';
import { createDraft, useDrafts } from '../../lib/draft-store';
import { partOf } from '../../lib/participation';
import { useParticipation } from '../../lib/participation-store';
import { exampleInput, guideFor, screenFor } from '../../lib/practice';
import { Button, LinkButton } from '../ui/Button';
import { Notice } from '../ui/Display';
import { StartOver } from './PracticeGuide';

export function PracticeStart() {
  const account = useAccount();
  const router = useRouter();
  const drafts = useDrafts();
  const data = useParticipation();
  const [problem, setProblem] = useState<string | null>(null);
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
    try {
      const d = createDraft(exampleInput(zone, Date.now()), 4);
      router.push(`/create?draft=${d.id}&step=4`);
    } catch (e) {
      setProblem(e instanceof KeoError ? e.message : 'The demo could not start. Try again.');
    }
  };
  const resume = latest
    ? screenFor(latest, guideFor(latest, partOf(data, `new-${latest.id}`)).who)
    : null;
  return (
    <div className="k-start__actions">
      {latest && resume && (
        <LinkButton href={resume} iconEnd={ArrowRight}>
          Continue “{latest.input.title.trim() || 'Untitled collection'}”
        </LinkButton>
      )}
      <Button
        variant={resume ? 'secondary' : 'primary'}
        iconEnd={resume ? undefined : ArrowRight}
        onClick={example}
      >
        Start the birthday collection
      </Button>
      <Link href="/create" className="k-tap">
        Start from a blank collection
      </Link>
      {(drafts ?? []).length > 0 && (
        <div className="k-start__reset">
          <StartOver onReset={() => setProblem(null)} />
        </div>
      )}
      {problem && (
        <Notice tone="warning" live>
          {problem}
        </Notice>
      )}
    </div>
  );
}
