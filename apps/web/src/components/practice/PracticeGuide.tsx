'use client';

// Shown on every screen of a simulated collection: what stage it is at, whose turn is next, and a
// switch between the people involved. Never shown to a signed-in account.
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { RotateCcw } from 'lucide-react';
import { useAccount } from '../../lib/account';
import { isSelf, ORGANIZER, recipientWho } from '../../lib/draft';
import { clearAllDrafts, useDraft } from '../../lib/draft-store';
import { partOf, type Player } from '../../lib/participation';
import { clearParticipation, useParticipation } from '../../lib/participation-store';
import { guideFor, screenFor, STAGES } from '../../lib/practice';
import { Button, LinkButton } from '../ui/Button';
import { Notice } from '../ui/Display';
import { SourceLabel } from '../ui/SourceLabel';

/** Removes every simulated collection and payment from this browser. Never touches an account. */
export function resetPractice(): void {
  clearAllDrafts();
  clearParticipation();
  try {
    for (const key of Object.keys(window.sessionStorage))
      if (key.startsWith('keo.pay.')) window.sessionStorage.removeItem(key);
  } catch {
    // Nothing was stored.
  }
}

export function StartOver({ onReset }: { onReset?: () => void }) {
  const [ask, setAsk] = useState(false);
  if (!ask)
    return (
      <Button variant="ghost" size="sm" icon={RotateCcw} onClick={() => setAsk(true)}>
        Start over
      </Button>
    );
  return (
    <Notice
      tone="warning"
      live
      title="Clear your practice run?"
      action={
        <div className="k-row">
          <Button
            variant="destructive"
            size="sm"
            onClick={() => {
              resetPractice();
              setAsk(false);
              onReset?.();
            }}
          >
            Clear and start over
          </Button>
          <Button variant="outline" size="sm" onClick={() => setAsk(false)}>
            Keep it
          </Button>
        </div>
      }
    >
      This removes every simulated collection and payment saved in this browser.
    </Notice>
  );
}

export function PracticeGuide({ id, as }: { id: string | null; as: Player }) {
  const account = useAccount();
  const router = useRouter();
  const draft = useDraft(id ?? '');
  const data = useParticipation();
  if (account || (id && (!draft || data === undefined))) return null;
  const guide = guideFor(draft ?? null, partOf(data, `new-${id}`));
  const self = draft ? isSelf(draft) : false;
  const names: Record<Player, string> = {
    organizer: ORGANIZER,
    recipient: draft ? recipientWho(draft.input).Who : 'The recipient',
    contributor: 'Contributor',
  };
  const roles: Record<Player, string> = {
    organizer: self ? 'Organizer and recipient' : 'Organizer',
    recipient: 'Recipient',
    contributor: 'With the link',
  };
  const players = (['organizer', 'recipient', 'contributor'] as const).filter(
    (p) => draft && screenFor(draft, p),
  );
  const next = draft && guide.who !== as ? screenFor(draft, guide.who) : null;
  return (
    <aside className="k-practice" aria-label="Practice run">
      <div className="k-row k-between">
        <SourceLabel source="simulated" />
        {draft && <StartOver onReset={() => router.push('/start')} />}
      </div>
      <ol className="k-practice__stages">
        {STAGES.map((s, i) => (
          <li
            key={s}
            data-state={i < guide.done ? 'done' : i === guide.done ? 'now' : 'later'}
            aria-current={i === guide.done ? 'step' : undefined}
          >
            {s}
            {i < guide.done && <span className="k-sr-only"> (done)</span>}
          </li>
        ))}
      </ol>
      {players.length > 1 && (
        <nav aria-label="Switch person">
          <ul className="k-practice__people">
            {players.map((p) => (
              <li key={p}>
                <Link
                  href={screenFor(draft!, p)!}
                  className="k-practice__person"
                  aria-current={p === as ? 'page' : undefined}
                >
                  <strong>{names[p]}</strong>
                  <span>{roles[p]}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
      <div className="k-practice__next">
        <p aria-live="polite">
          {!draft && `You are ${ORGANIZER}, the organizer. `}
          {guide.text}
        </p>
        {next && (
          <LinkButton href={next} size="sm">
            Switch to {guide.who === 'contributor' ? 'a contributor' : names[guide.who]}
          </LinkButton>
        )}
      </div>
    </aside>
  );
}

/** The same guide for a contributor's link. The built-in example wedding has no practice run. */
export function PracticeGuideFor({ code }: { code: string }) {
  return code.startsWith('new-') ? (
    <PracticeGuide id={code.slice('new-'.length)} as="contributor" />
  ) : null;
}
