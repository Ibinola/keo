'use client';

// The simulated balance and payout, for whoever is looking. The rule that decides who may send is
// the shared mirror of the contract's; the payout itself is a change in this browser only.
import { useState, type ReactNode } from 'react';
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
import { Notice, SummaryList } from '../ui/Display';
import { Disclosure } from '../ui/Keo';
import { EstimatedAmount } from '../ui/Money';
import { Loom } from './Loom';

const BY: Record<Player, (ctx: Ctx) => string> = {
  organizer: (ctx) => ctx.organizer,
  recipient: (ctx) => ctx.recipient,
  contributor: () => 'a contributor',
};

export function PracticeMoney({
  ctx,
  part,
  as,
  heading,
  actions,
  terms,
}: {
  ctx: Ctx;
  part: Part;
  as: Player;
  heading?: ReactNode;
  actions?: ReactNode;
  terms?: ReactNode;
}) {
  const [review, setReview] = useState(false);
  const [sent, setSent] = useState<bigint | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  usePracticeDeadline(ctx.deadlineMs);
  const closed = practiceClosed(ctx, part, Date.now());
  const acc = accountingFor(ctx, part);
  const decision = payoutDecision(ctx, part, as, Date.now());
  const payouts = part.payouts ?? [];
  const cur = ctx.entryCurrency;
  const total = estimateText(acc.collectedBase, cur);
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
    <div className="k-practice-collection k-stack">
      {ctx.kind === 'local' && (
        <Loom
          people={acc.contributorCount}
          closed={closed}
          sent={acc.releasedBase > 0n}
          own={false}
          recipient={ctx.recipient}
        />
      )}
      <div className="k-practice-columns">
        <div className="k-stack">
          {heading}
          <section
            className="k-practice-total k-stack"
            aria-label="Collection balance"
            data-long={total.length > 11}
          >
            {acc.collectedBase === 0n ? (
              <p>{closed ? 'It closed without a contribution.' : 'No contributions yet.'}</p>
            ) : (
              <>
                <EstimatedAmount
                  caption="Collected so far"
                  estimate={total}
                  settlement={settle(acc.collectedBase)}
                  currency={cur}
                  size="xl"
                />
                {acc.releasedBase === 0n ? (
                  <p>All of it is waiting for {to}. Nothing has been sent yet.</p>
                ) : acc.heldBase === 0n ? (
                  <p>All of it has been sent to {to}. Nothing is waiting.</p>
                ) : (
                  <>
                    <div className="k-practice-split" aria-hidden="true">
                      <span
                        style={{
                          width: `${Number((10000n * acc.releasedBase) / acc.collectedBase) / 100}%`,
                        }}
                      />
                    </div>
                    <dl className="k-practice-balances">
                      {(
                        [
                          ['Sent to', acc.releasedBase],
                          ['Waiting for', acc.heldBase],
                        ] as const
                      ).map(([label, amount]) => (
                        <div key={label}>
                          <dt>
                            {label} {to}
                          </dt>
                          <dd className="k-num">
                            <strong>
                              <span className="k-sr-only">About </span>
                              {estimateText(amount, cur)}
                            </strong>
                            <small className="k-muted">{settle(amount)}</small>
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </>
                )}
              </>
            )}
          </section>
          {notice && (
            <Notice tone="warning" live>
              {notice}
            </Notice>
          )}
          {sent !== null && acc.heldBase === 0n && (
            <Notice tone="success" live title={`${settle(sent)} sent to ${to}`}>
              The collection is empty again. This payout was simulated, so it has no transaction
              hash.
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
              The whole balance goes out. The amount and the recipient cannot be changed here, just
              as the real contract offers no way to change them.
            </Notice>
          ) : decision.allowed ? (
            <div className="k-row">
              <Button icon={Send} onClick={() => setReview(true)}>
                Send {estimateText(acc.heldBase, cur)} to {to}
              </Button>
            </div>
          ) : (
            decision.reason === 'organizer-only-before-deadline' && (
              <Notice
                tone="neutral"
                title={`Only ${ctx.organizer} can send the first payout for now`}
              >
                After the closing date, or once {ctx.organizer} has sent one, anyone can send what
                is left. It still only goes to {to}.
              </Notice>
            )
          )}
          {actions}
        </div>
        <div className="k-stack">
          <SummaryList
            items={[
              { term: 'People who contributed', detail: String(acc.contributorCount) },
              { term: 'Contributors expected', detail: String(ctx.terms.expectedMembers) },
            ]}
          />
          {payouts.length > 0 && (
            <Disclosure summary={`Payouts (${payouts.length})`}>
              <ul className="k-plain-list k-divided">
                {payouts.map((p) => (
                  <li key={p.id} className="k-row k-between">
                    <span className="k-num">{settle(BigInt(p.base))}</span>
                    <span className="k-small k-muted">
                      Sent by {BY[p.by](ctx)},{' '}
                      {formatDeadline(Date.parse(p.createdAt), ctx.timeZone)}
                    </span>
                  </li>
                ))}
              </ul>
            </Disclosure>
          )}
          {as === 'organizer' && acc.members.length > 0 && ctx.kind === 'local' && (
            <div className="k-stack k-tight">
              <h3 className="k-card-title">Contributors</h3>
              <ContributorList type={ctx.terms.type} acc={acc} />
            </div>
          )}
          {terms && <Disclosure summary="What was agreed">{terms}</Disclosure>}
        </div>
      </div>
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
    </div>
  );
}
