'use client';

import { useEffect, useRef, useState } from 'react';
import { formatDeadline, settle } from '../../lib/draft';
import {
  estimateText,
  type Ctx,
  type Part,
  type Payout,
  type Player,
} from '../../lib/participation';
import { newAttemptId, updatePart } from '../../lib/participation-store';
import { matchesReview, payOut, type PayoutReview } from '../../lib/practice';
import { Button } from '../ui/Button';
import { SummaryList } from '../ui/Display';
import { Loom } from './Loom';

export function PracticePayout({
  ctx,
  part,
  as,
  to,
  review,
  closed,
  held,
  people,
  onClose,
}: {
  ctx: Ctx;
  part: Part;
  as: Player;
  to: string;
  review: PayoutReview;
  closed: boolean;
  held: bigint;
  people: number;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [sent, setSent] = useState<Payout | null>(null);
  const [failed, setFailed] = useState(false);
  const changed = !matchesReview(review, held, part);
  const stopped = failed || changed;
  const amount = sent ? BigInt(sent.base) : review.balance;
  const estimate = estimateText(amount, ctx.entryCurrency);
  const self = as === 'recipient' || (as === 'organizer' && ctx.recipientIsOrganizer);
  useEffect(() => {
    const d = dialog.current!;
    d.showModal();
    return () => d.close();
  }, []);
  useEffect(() => {
    heading.current?.focus();
    if (dialog.current) dialog.current.scrollTop = 0;
  }, [sent, stopped]);

  function dismiss() {
    dialog.current?.close();
    onClose();
  }

  function send() {
    try {
      const payout = updatePart(ctx.code, (latest) => {
        const next = payOut(ctx, latest, as, newAttemptId(), new Date(), review);
        return { part: next, result: next.payouts!.at(-1)! };
      });
      setSent(payout);
    } catch {
      setFailed(true);
    }
  }

  return (
    <dialog
      className="k-payout-page"
      ref={dialog}
      aria-labelledby="payout-heading"
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
    >
      <div className="k-payout-content k-stack">
        <p className="k-small k-muted">{ctx.title}</p>
        {sent && (
          <Loom people={people} closed={closed} sent own={false} recipient={ctx.recipient} />
        )}
        <h2 id="payout-heading" tabIndex={-1} ref={heading}>
          {sent
            ? `About ${estimate} was sent to ${to}.`
            : stopped
              ? changed
                ? 'The balance changed'
                : 'The payout did not go through'
              : self
                ? 'Send this to your account?'
                : `Send this to ${to}?`}
        </h2>
        {sent ? (
          <>
            <p>
              {held > 0n
                ? `About ${estimateText(held, ctx.entryCurrency)} has come in since and is waiting.`
                : 'Nothing is waiting.'}
            </p>
            <SummaryList
              items={[
                { term: 'Exact amount', detail: settle(amount) },
                {
                  term: 'Sent by',
                  detail: `You, ${formatDeadline(Date.parse(sent.createdAt), ctx.timeZone)}`,
                },
              ]}
            />
            <Button onClick={dismiss}>Done</Button>
          </>
        ) : stopped ? (
          <>
            <p>
              Nothing was sent by this attempt. Return to the collection to check what is waiting.
            </p>
            <Button onClick={dismiss}>Back to the collection</Button>
          </>
        ) : (
          <>
            <p className="k-payout-amount k-num">
              <span className="k-sr-only">About </span>
              {estimate}
            </p>
            <SummaryList
              items={[
                {
                  term: 'Goes to',
                  detail: (
                    <>
                      {self ? 'You' : ctx.recipient}
                      <small className="k-muted">
                        {ctx.recipientIsOrganizer
                          ? 'Organizer and recipient'
                          : ctx.acceptedAt && Number.isFinite(Date.parse(ctx.acceptedAt))
                            ? `Accepted ${formatDeadline(Date.parse(ctx.acceptedAt), ctx.timeZone)}`
                            : 'Accepted recipient'}
                      </small>
                    </>
                  ),
                },
                { term: 'What is sent', detail: 'Everything that is waiting' },
                {
                  term: 'Exact amount',
                  detail: (
                    <>
                      {settle(amount)}
                      <small className="k-muted">
                        The {ctx.entryCurrency} amount is an estimate.
                      </small>
                    </>
                  ),
                },
              ]}
            />
            {as === 'contributor' && (
              <p>You pay nothing. This sends what the group has already contributed.</p>
            )}
            {!closed && review.count === 0 && (
              <p className="k-setup-note">
                After this first payout, anyone can send money that comes in later. It still goes
                only to {to}.
              </p>
            )}
            <Button onClick={send}>Send {estimate}</Button>
            <Button variant="ghost" onClick={dismiss}>
              Not now
            </Button>
          </>
        )}
        <p className="k-small k-muted">Practice only. No real money moves.</p>
      </div>
    </dialog>
  );
}
