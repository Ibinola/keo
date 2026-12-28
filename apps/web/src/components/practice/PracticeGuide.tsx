'use client';

// Shown on every screen of a simulated collection: who you are playing, whose turn is next, how far
// the run has got, and a switch between the people involved. Never shown to a signed-in account.
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { RotateCcw } from 'lucide-react';
import { useAccount } from '../../lib/account';
import { isSelf, ORGANIZER, recipientWho } from '../../lib/draft';
import { clearAllDrafts, useDraft } from '../../lib/draft-store';
import { partOf, type Player } from '../../lib/participation';
import {
  clearParticipation,
  useParticipation,
  usePracticeDeadline,
} from '../../lib/participation-store';
import { guideFor, othersTurn, screenFor, STAGES } from '../../lib/practice';
import { Button } from '../ui/Button';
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
          <Button variant="secondary" size="sm" onClick={() => setAsk(false)}>
            Keep it
          </Button>
        </div>
      }
    >
      This removes every simulated collection and payment saved in this browser.
    </Notice>
  );
}

/** True while this screen's guide points to someone else: the page's own button then steps back. */
export function useOthersTurn(code: string, as: Player): boolean {
  const account = useAccount();
  const draft = useDraft(code.startsWith('new-') ? code.slice('new-'.length) : '');
  const data = useParticipation();
  if (account || !draft || data === undefined) return false;
  return othersTurn(guideFor(draft, partOf(data, code)), as);
}

export function PracticeGuide({ id, as }: { id: string | null; as: Player }) {
  const account = useAccount();
  const router = useRouter();
  const draft = useDraft(id ?? '');
  usePracticeDeadline(draft?.frozen ? draft.frozen.deadlineUnix * 1000 : undefined);
  const data = useParticipation();
  if (account || (id && (!draft || data === undefined))) return null;
  const guide = guideFor(draft ?? null, partOf(data, `new-${id}`));
  const self = draft ? isSelf(draft) : false;
  const { who: recipient, Who: Recipient, name } = draft ? recipientWho(draft.input) : NOBODY;
  const names: Record<Player, string> = {
    organizer: ORGANIZER,
    recipient: Recipient,
    contributor: 'Contributor',
  };
  const roles: Record<Player, string> = {
    organizer: self ? 'Organizer and recipient' : 'Organizer',
    recipient: 'Recipient',
    contributor: 'With the link',
  };
  const you: Record<Player, string> = {
    organizer: self ? `${ORGANIZER}, organizer and recipient` : `${ORGANIZER}, the organizer`,
    recipient: name ? `${recipient}, the recipient` : recipient,
    contributor: 'a contributor with the link',
  };
  // While the form is being filled in, its own four steps are the only progress shown.
  const running = draft && draft.state !== 'draft' ? draft : null;
  const finished = guide.done === STAGES.length;
  const players = (['organizer', 'recipient', 'contributor'] as const).filter(
    (p) => running && screenFor(running, p),
  );
  return (
    <aside className="k-practice" aria-label="Practice run">
      <div className="k-row k-between">
        <SourceLabel source="simulated" />
        {draft && <StartOver onReset={() => router.push('/start')} />}
      </div>
      {running && (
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
      )}
      <p className="k-practice__text" aria-live="polite">
        <strong>You are {you[as]}.</strong> {guide.who === as || finished ? guide.text : guide.next}
      </p>
      {players.length > 1 && (
        <nav aria-label="Switch person">
          <ul className="k-practice__people">
            {players.map((p) => (
              <li key={p}>
                <Link
                  href={screenFor(running!, p)!}
                  className="k-practice__person"
                  aria-current={p === as ? 'page' : undefined}
                  data-next={p === guide.who && othersTurn(guide, as) ? '' : undefined}
                >
                  <span className="k-practice__name">
                    {p !== as && <span className="k-practice__switch">Switch to </span>}
                    <strong>{names[p]}</strong>
                  </span>
                  <span className="k-practice__role">{roles[p]}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
      {finished && (
        <ul className="k-practice__more">
          <li>
            <Link href="/demo">See one collection as four different people</Link>
          </li>
          <li>
            <Link href="/evidence">See the transactions recorded on Testnet</Link>
          </li>
        </ul>
      )}
    </aside>
  );
}

/** Before a draft exists there is no recipient yet. */
const NOBODY = { name: null, who: 'the recipient', Who: 'The recipient' };

/** The same guide for a contributor's link. The built-in example wedding has no practice run. */
export function PracticeGuideFor({
  code,
  as = 'contributor',
}: {
  code: string;
  as?: 'contributor' | 'organizer';
}) {
  return code.startsWith('new-') ? <PracticeGuide id={code.slice('new-'.length)} as={as} /> : null;
}
