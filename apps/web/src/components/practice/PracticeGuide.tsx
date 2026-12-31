'use client';

// Shown on every screen of a simulated collection: who you are playing, whose turn is next, how far
// the run has got, and a switch between the people involved. Never shown to a signed-in account.
import { useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronDown, RotateCcw } from 'lucide-react';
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
  const [open, setOpen] = useState(false);
  const panel = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  // The store has no server snapshot. Only mounted, signed-out practice pages supply a bar.
  if (account || data === undefined || (id && !draft)) return null;
  const host = document.getElementById('practice-bar');
  if (!host) return null;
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
  const players = (['organizer', 'recipient', 'contributor'] as const).flatMap((player) => {
    const href = running && screenFor(running, player);
    return href ? [{ player, href }] : [];
  });
  const next = running && othersTurn(guide, as) && screenFor(running, guide.who);
  return createPortal(
    <aside
      className="k-practice k-on-brand"
      aria-label="Practice run"
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') {
          setOpen(false);
          toggle.current?.focus();
        }
      }}
    >
      <div className="k-container k-practice__bar">
        <div className="k-practice__top">
          <button
            type="button"
            className="k-practice__toggle"
            ref={toggle}
            aria-expanded={open}
            aria-controls={panel}
            onClick={() => setOpen(!open)}
          >
            <span>You are {you[as]}.</span>
            <ChevronDown aria-hidden size={20} />
            <span className="k-sr-only">Practice options</span>
          </button>
          <span className="k-practice__step">
            Practice
            {finished
              ? ' complete'
              : running && (
                  <>
                    {' '}
                    <span className="k-sr-only">step </span>
                    {guide.done + 1} of {STAGES.length}
                    <span className="k-sr-only">, {STAGES[guide.done]}</span>
                  </>
                )}
          </span>
        </div>
        <div className="k-practice__next">
          <p aria-live="polite">{guide.who === as || finished ? guide.text : guide.next}</p>
          {next && (
            <Link className="k-practice__action" href={next} onClick={() => setOpen(false)}>
              Switch to {names[guide.who]}
            </Link>
          )}
        </div>
        {finished && (
          <div className="k-practice__more">
            <Link href="/demo">See one collection as four different people</Link>
            <Link href="/evidence">See the transactions recorded on Testnet</Link>
          </div>
        )}
      </div>
      <div className="k-practice__panel" id={panel} hidden={!open}>
        {open && (
          <div className="k-container k-practice__options">
            {players.length > 1 && (
              <nav aria-label="Switch person">
                <strong>Who you are</strong>
                {players.map(({ player, href }) => (
                  <Link
                    key={player}
                    href={href}
                    aria-current={player === as ? 'page' : undefined}
                    onClick={() => setOpen(false)}
                  >
                    <strong>{names[player]}</strong> {roles[player]}
                  </Link>
                ))}
              </nav>
            )}
            <div>
              <strong>This practice</strong>
              <p>
                Everything is simulated in this browser. No real money moves and nobody receives a
                message.
              </p>
              {draft && <StartOver onReset={() => router.push('/start')} />}
            </div>
          </div>
        )}
      </div>
    </aside>,
    host,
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
