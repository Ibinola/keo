'use client';

// The simulated balance and payout, for whoever is looking. The rule that decides who may send is
// the shared mirror of the contract's; the payout itself is a change in this browser only.
import { useState } from 'react';
import { CalendarClock, HandCoins, Send } from 'lucide-react';
import { newAttemptId, updatePart, usePracticeDeadline } from '../../lib/participation-store';
import {
  accountingFor,
  practiceClosed,
  estimateText,
  type Ctx,
  type Part,
  type Player,
} from '../../lib/participation';
import { friendPays, nextFriend, payOut, payoutDecision } from '../../lib/practice';
import { formatDeadline, settle } from '../../lib/draft';
import { ContributorList } from '../organizer/ContributorList';
import { Button } from '../ui/Button';
import { DemoControls } from '../ui/DemoControls';
import { Card, Notice, SummaryList } from '../ui/Display';
import { EstimatedAmount } from '../ui/Money';
import { Loom } from './Loom';

const BY: Record<Player, (ctx: Ctx) => string> = {
  organizer: (ctx) => ctx.organizer,
  recipient: (ctx) => ctx.recipient,
  contributor: () => 'a contributor',
};

export function PracticeMoney({ ctx, part, as }: { ctx: Ctx; part: Part; as: Player }) {
  const [review, setReview] = useState(false);
  const [sent, setSent] = useState<bigint | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  usePracticeDeadline(ctx.deadlineMs);
  const closed = practiceClosed(ctx, part, Date.now());
  const acc = accountingFor(ctx, part);
  const decision = payoutDecision(ctx, part, as, Date.now());
  const payouts = part.payouts ?? [];
  const cur = ctx.entryCurrency;
  const friend = as === 'organizer' ? nextFriend(ctx, part) : null;
  const to =
    as === 'recipient' || (ctx.recipientIsOrganizer && as === 'organizer') ? 'you' : ctx.recipient;

  const change = (fn: (p: Part) => Part) => {
    try {
      updatePart(ctx.code, (p) => ({ part: fn(p), result: null }));
      setNotice(null);
      return true;
    } catch {
      setNotice('That step is no longer available. The figures here are up to date.');
      return false;
    }
  };
  const send = () => {
    const amount = acc.heldBase;
    setReview(false);
    if (change((p) => payOut(ctx, p, as, newAttemptId(), new Date()))) setSent(amount);
  };

  return (
    <Card className="k-stack">
      <EstimatedAmount
        caption="In the collection now"
        estimate={estimateText(acc.heldBase, cur)}
        settlement={settle(acc.heldBase)}
        currency={cur}
        size="lg"
        explain={as !== 'contributor'}
      />
      {notice && (
        <Notice tone="warning" live>
          {notice}
        </Notice>
      )}
      {sent !== null && acc.heldBase === 0n && (
        <Notice tone="success" live title={`${settle(sent)} sent to ${to}`}>
          The collection is empty again. This payout was simulated, so it has no transaction hash.
        </Notice>
      )}
      {review && decision.allowed ? (
        <Notice
          tone="info"
          live
          title={`Send ${settle(acc.heldBase)} to ${to}?`}
          action={
            <div className="k-row">
              <Button size="sm" onClick={send}>
                Send now
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setReview(false)}>
                Not yet
              </Button>
            </div>
          }
        >
          The whole balance goes out. The amount and the recipient cannot be changed here, just as
          the real contract offers no way to change them.
        </Notice>
      ) : decision.allowed ? (
        <div className="k-row">
          <Button icon={Send} onClick={() => setReview(true)}>
            Send {estimateText(acc.heldBase, cur)} to {to}
          </Button>
        </div>
      ) : (
        decision.reason === 'organizer-only-before-deadline' && (
          <Notice tone="neutral" title={`Only ${ctx.organizer} can send the first payout for now`}>
            After the closing date, or once {ctx.organizer} has sent one, anyone can send what is
            left. It still only goes to {to}.
          </Notice>
        )
      )}
      <SummaryList
        items={[
          { term: 'Paid in so far', detail: settle(acc.collectedBase) },
          { term: `Sent to ${to}`, detail: settle(acc.releasedBase) },
          { term: 'People who contributed', detail: String(acc.contributorCount) },
          { term: 'Contributors expected', detail: String(ctx.terms.expectedMembers) },
        ]}
      />
      {ctx.kind === 'local' && (
        <Loom
          people={acc.contributorCount}
          closed={closed}
          sent={acc.releasedBase > 0n}
          own={false}
        />
      )}
      {payouts.length > 0 && (
        <div className="k-stack k-tight">
          <h3 className="k-card-title">Payouts</h3>
          <ul className="k-plain-list k-divided">
            {payouts.map((p) => (
              <li key={p.id} className="k-row k-between">
                <span className="k-num">{settle(BigInt(p.base))}</span>
                <span className="k-small k-muted">
                  Sent by {BY[p.by](ctx)}, {formatDeadline(Date.parse(p.createdAt), ctx.timeZone)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {as === 'organizer' && acc.members.length > 0 && ctx.kind === 'local' && (
        <div className="k-stack k-tight">
          <h3 className="k-card-title">Contributors</h3>
          <ContributorList type={ctx.terms.type} acc={acc} />
        </div>
      )}
      {(friend || !closed) && (
        <DemoControls>
          {friend && (
            <Button
              variant="secondary"
              icon={HandCoins}
              onClick={() =>
                change((p) => friendPays(ctx, p, newAttemptId(), new Date().toISOString()))
              }
            >
              Let {friend} {closed ? 'send money late' : 'pay'}
            </Button>
          )}
          {!closed && (
            <Button
              variant="secondary"
              icon={CalendarClock}
              onClick={() => change((p) => ({ ...p, closed: true }))}
            >
              Skip to after the closing date
            </Button>
          )}
        </DemoControls>
      )}
    </Card>
  );
}
