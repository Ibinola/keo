// The agreed facts of a real collection, in the order a contributor needs them (D59): who asks, who
// receives, how much, how far along it is and when it closes. Server-safe; every figure is the
// server's projection for this viewer, so a visitor sees totals only.
import type { AccountCollectionDetail } from '@keo/db';
import {
  contributedText,
  countOfExpected,
  DEMO_RATE_LABEL,
  formatMinor,
  type FxSnapshot,
} from '@keo/shared';
import { formatDeadline, settle } from '../../lib/draft';
import { estimateOf, rateDay } from '../../lib/estimates';
import { releaseRule } from '../../lib/present';
import { ProgressBar } from '../ui/Display';
import { EstimateLine, RateSource } from '../ui/Estimate';
import { ContributionProgress } from '../ui/Keo';

export function WhoLine({ c }: { c: AccountCollectionDetail }) {
  const { organizer, recipient } = c.view.roles;
  const self = c.recipientName !== null && c.selfCollection;
  if (self)
    return (
      <p className="k-lead">
        {organizer
          ? 'You organize this collection and receive the money.'
          : `${c.organizerName} organizes this collection and receives the money.`}
      </p>
    );
  return (
    <p className="k-lead">
      {organizer ? 'You organize this collection.' : `Organized by ${c.organizerName}.`}{' '}
      {recipient
        ? 'The money goes to you.'
        : c.recipientName
          ? `The money goes to ${c.recipientName}.`
          : c.state === 'abandoned'
            ? 'Nobody was set to receive the money.'
            : 'Nobody has joined as the recipient yet.'}
    </p>
  );
}

/** What is asked of each person, in the words of the collection type. */
export function askFor(c: Pick<AccountCollectionDetail, 'type' | 'amountBase'>): {
  headline: string;
  note: string;
} {
  if (c.type === 'flexible' || c.amountBase === null)
    return { headline: 'Give any amount you choose', note: 'There is no set amount.' };
  return c.type === 'fixed'
    ? {
        headline: `Everyone pays ${settle(c.amountBase)}`,
        note: 'The amount is the same for each person.',
      }
    : {
        headline: `Give at least ${settle(c.amountBase)}`,
        note: 'You can give more, or add to it later.',
      };
}

/** Today's estimate of the agreed amount. The amount itself is fixed in test USDC. */
export function AskedEstimate({
  c,
  fx,
}: {
  c: Pick<AccountCollectionDetail, 'amountBase'>;
  fx: FxSnapshot | null;
}) {
  return c.amountBase === null ? null : <EstimateLine e={estimateOf(fx, c.amountBase, 'NGN')} />;
}

/**
 * What the organizer typed when the terms were locked and the rate used then. It explains why a
 * later estimate can differ, and a collection made at the demo rate keeps saying so.
 */
export function enteredItem(c: Pick<AccountCollectionDetail, 'entered'>) {
  if (!c.entered) return [];
  const { minor, currency, source, ratedAt } = c.entered;
  return [
    {
      term: 'Entered by the organizer',
      detail: (
        <>
          {formatMinor(minor, currency)}
          <span className="k-summary__sub">
            {source === 'demo' ? (
              DEMO_RATE_LABEL
            ) : (
              <RateSource asOf={source === 'live' ? rateDay(ratedAt) : null} />
            )}
          </span>
          <span className="k-summary__sub">
            The test USDC amount was fixed then. Estimates can change; it does not.
          </span>
        </>
      ),
    },
  ];
}

export function CollectionProgress({
  c,
  fx,
}: {
  c: AccountCollectionDetail;
  fx: FxSnapshot | null;
}) {
  const a = c.view.aggregate;
  const bps = (n: number) => Math.min(10_000, Math.trunc((n * 10_000) / c.expectedMembers));
  const percent = (n: number) => `${Math.trunc(bps(n) / 100)}%`;
  return (
    <div className="k-stack">
      <div className="k-total">
        <span className="k-small k-muted">Collected so far</span>
        <span className="k-total__value k-num">{settle(a.collectedBase)}</span>
        <span className="k-small k-muted">
          <EstimateLine e={estimateOf(fx, a.collectedBase, 'NGN')} />
        </span>
        {a.releasedBase > 0n && (
          <span className="k-small k-num">
            {settle(a.releasedBase)} already sent to {c.recipientName ?? 'the recipient'}
          </span>
        )}
      </div>
      {'contributorCount' in a &&
        (a.meetingRuleCount !== null ? (
          <ContributionProgress
            ruleLabel={c.type === 'fixed' ? 'Paid the full amount' : 'Reached the minimum'}
            meeting={a.meetingRuleCount}
            contributors={a.contributorCount}
            expected={c.expectedMembers}
            ruleCompletionBps={bps(a.meetingRuleCount)}
            ruleCompletion={percent(a.meetingRuleCount)}
            participationBps={bps(a.contributorCount)}
            participation={percent(a.contributorCount)}
          />
        ) : (
          <div className="k-progress-summary__item">
            <div className="k-row k-between">
              <span className="k-progress-summary__label">People who contributed</span>
              <span className="k-progress-summary__value k-num">
                {countOfExpected(a.contributorCount, c.expectedMembers)}
              </span>
            </div>
            <ProgressBar
              bps={bps(a.contributorCount)}
              tone="accent"
              label="People who contributed"
              valueText={contributedText(a.contributorCount, c.expectedMembers)}
            />
          </div>
        ))}
    </div>
  );
}

export const dateItems = (c: AccountCollectionDetail, closed: boolean) => [
  {
    term: closed ? 'Closed' : 'Closes',
    detail: formatDeadline(c.deadlineUnix * 1000, 'Africa/Lagos'),
  },
  ...(c.goalBase !== null && c.goalBase > 0n
    ? [{ term: 'Goal (a target, not a requirement)', detail: settle(c.goalBase) }]
    : []),
];

export function ReleaseRuleText({ c }: { c: AccountCollectionDetail }) {
  const { organizer, recipient } = c.view.roles;
  return (
    <p className="k-small">
      {releaseRule({
        organizer: c.organizerName,
        recipient: c.recipientName ?? 'the recipient',
        viewer: organizer ? 'organizer' : recipient ? 'recipient' : 'other',
        self: c.selfCollection,
      })}
    </p>
  );
}
