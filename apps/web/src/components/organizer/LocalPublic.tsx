'use client';

// Public contribution page for a collection created in this browser (Prompt 13C). It shows only
// what a visitor may see: title, organizer, recipient, the contribution rule, totals (zero at
// first) and the closing date. No individual amounts exist or are shown. The data lives in this
// browser's local draft store, so the link works only on the device that created it.
import { formatMinor } from '@keo/shared';
import {
  computeEconomics,
  formatDeadline,
  ORGANIZER,
  recipientLabel,
  settle,
} from '../../lib/draft';
import { useDrafts } from '../../lib/draft-store';
import { Card, Notice } from '../ui/Display';
import { LockedTerms } from '../ui/Keo';
import { LoadingCard, StatePanel } from '../ui/States';
import { LinkButton } from '../ui/Button';

export function LocalPublic({ code }: { code: string }) {
  const drafts = useDrafts();
  if (drafts === undefined) return <LoadingCard label="Opening the collection" />;
  const id = code.replace(/^new-/, '');
  const d = drafts.find((x) => x.id === id);
  if (!d || d.state !== 'active' || !d.frozen)
    return (
      <StatePanel
        kind="empty"
        title={d ? 'This collection has not opened yet' : 'This link only works where it was made'}
        headingLevel="h2"
        action={<LinkButton href="/">Back to Keo</LinkButton>}
      >
        {d
          ? 'Nobody can contribute until the recipient has accepted and the organizer has opened it.'
          : 'Collections created in this test version are saved only in the browser that created them, so this link cannot be opened here.'}
      </StatePanel>
    );
  const eco = (() => {
    try {
      return computeEconomics(d.input);
    } catch {
      return null;
    }
  })();
  const recipient = recipientLabel(d.input).replace(' (you)', '');
  const ask =
    d.input.type === 'flexible' || !eco || eco.enteredMinor === null
      ? 'Contribute any amount'
      : d.input.type === 'fixed'
        ? `Contribute ${formatMinor(eco.enteredMinor, d.input.currency)}`
        : `Contribute ${formatMinor(eco.enteredMinor, d.input.currency)} or more`;
  return (
    <>
      <div className="k-stack" style={{ ['--gap' as string]: 'var(--space-2)' }}>
        <p className="k-eyebrow">You have been invited to contribute</p>
        <h1>{d.input.title.trim()}</h1>
        <p className="k-muted">
          Organized by {ORGANIZER}. The money goes to {recipient}.
        </p>
        {d.input.description.trim() && <p>{d.input.description.trim()}</p>}
      </div>
      <Card className="k-stack">
        <div className="k-stack" style={{ ['--gap' as string]: 'var(--space-1)' }}>
          <h2 className="k-invite__ask">{ask}</h2>
          {eco?.amountBase != null && (
            <p className="k-muted">
              {d.input.type === 'minimum' ? 'You can give more if you’d like. ' : ''}Exact amount:{' '}
              {settle(eco.amountBase)}.
            </p>
          )}
        </div>
        <p className="k-num">
          <strong>{formatMinor(0n, d.input.currency)}</strong> collected so far (0 test USDC)
        </p>
        <p className="k-small k-muted k-num">
          0 payments so far · closes{' '}
          {formatDeadline(d.frozen.deadlineUnix * 1000, d.input.timeZone)}
        </p>
        <LockedTerms recipient={recipient} />
      </Card>
      <Notice tone="neutral" title="Demonstration page">
        This page was made from a collection created in this browser. It starts at zero, and joining
        and paying arrive in a later build.
      </Notice>
    </>
  );
}
