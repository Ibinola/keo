'use client';

// Recipient journey (Prompt 13D): the private invitation page and, once the collection is open,
// the recipient's overview. Replaces the 13C organizer-side "simulate acceptance" bridge.
//
// What is real here and what is not. Real: the lifecycle rules (@keo/shared transition), the
// terms shown, and the accounting. SIMULATED: the recipient's identity (this browser acts as the
// recipient), the network confirmation, and everything on-chain. Accepting, declining and
// withdrawing are application-level responses: only an acceptance and its revocation are modelled
// on-chain (D34); a decline is a Keo response and creates no transaction.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowRight, CircleCheck, Clock } from 'lucide-react';
import { formatMinor, KeoError } from '@keo/shared';
import {
  apply,
  demoCheckCode,
  formatDeadline,
  isSelf,
  ORGANIZER,
  recipientWho,
  settle,
  type Draft,
} from '../../lib/draft';
import { getDraft, saveDraft, useDraft } from '../../lib/draft-store';
import { ctxForDraft, estimateText, partOf, practiceClosed } from '../../lib/participation';
import { useParticipation, usePracticeDeadline } from '../../lib/participation-store';
import { RELEASE_UNLOCK_NOTE, releaseRule, TYPE_COPY } from '../../lib/present';
import { Button, LinkButton } from '../ui/Button';
import { CoverArt } from '../organizer/CoverArt';
import { RecipientThread } from '../practice/Loom';
import { DemoControls } from '../ui/DemoControls';
import { Card, Notice, StatusBadge, SummaryList } from '../ui/Display';
import { Disclosure } from '../ui/Keo';
import { LoadingCard, StatePanel } from '../ui/States';
import { PracticeGuide } from '../practice/PracticeGuide';
import { PracticeMoney } from '../practice/PracticeMoney';

const CODE = /^demo-([a-z0-9]{6,24})-(\d{1,3})$/;

function Shell({ children }: { children: ReactNode }) {
  return <div className="k-stack k-detail">{children}</div>;
}

export function RecipientInvite({ code }: { code: string }) {
  const m = CODE.exec(code);
  const id = m?.[1] ?? '';
  const round = Number(m?.[2] ?? 0);
  const draft = useDraft(id);
  usePracticeDeadline(draft?.invitation ? Date.parse(draft.invitation.expiresAt) : undefined);
  const [notice, setNotice] = useState<string | null>(null);
  const busy = useRef(false);

  if (draft === undefined) return <LoadingCard label="Opening your invitation" />;
  if (!draft || !draft.frozen)
    return (
      <Shell>
        <StatePanel
          kind="empty"
          title="This invitation only works where it was made"
          headingLevel="h1"
          action={<LinkButton href="/">Back to Keo</LinkButton>}
        >
          In this test version invitations are saved only in the browser that created them. In the
          real version a private invitation opens on your own phone.
        </StatePanel>
      </Shell>
    );
  if (isSelf(draft))
    return (
      <Shell>
        <StatePanel
          kind="empty"
          title="This is your own collection"
          headingLevel="h1"
          action={<LinkButton href={`/collections/${draft.id}`}>Open the collection</LinkButton>}
        >
          You are both the organizer and the recipient, so there is no separate invitation.
        </StatePanel>
      </Shell>
    );
  const current = draft.invitation?.round ?? 1;
  if (draft.inviteCancelledAt && round <= current)
    return (
      <Shell>
        <PracticeGuide id={draft.id} as="recipient" />
        <StatePanel
          kind="empty"
          title="This invitation was cancelled"
          headingLevel="h1"
          action={<LinkButton href="/">Back to Keo</LinkButton>}
        >
          {ORGANIZER} cancelled it before it was accepted. There is nothing for you to do.
        </StatePanel>
      </Shell>
    );
  if (round !== current)
    return (
      <Shell>
        <StatePanel
          kind="empty"
          title={round < current ? 'This invitation was replaced' : 'This invitation is not valid'}
          headingLevel="h1"
          action={<LinkButton href="/">Back to Keo</LinkButton>}
        >
          {round < current
            ? `${ORGANIZER} sent a newer invitation, and this older one no longer works. Ask them for the latest link.`
            : 'Check the link you were sent, or ask the organizer for a new one.'}
        </StatePanel>
      </Shell>
    );

  /** One lifecycle step from the latest stored copy. A repeated tap is a harmless no-op. */
  const act = (events: Parameters<typeof apply>[1][], patch?: (d: Draft) => Partial<Draft>) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const cur = getDraft(draft.id);
      if (
        !cur ||
        cur.inviteCancelledAt ||
        cur.declinedAt ||
        cur.state !== draft.state ||
        cur.revision !== draft.revision
      )
        throw new KeoError('INVALID_TRANSITION', 'gone');
      let working = cur;
      for (const e of events) working = { ...working, state: apply(working, e) };
      saveDraft({ ...working, ...(patch ? patch(working) : {}) }, cur.revision);
      setNotice(
        events.includes('acceptance_failed')
          ? 'Your acceptance did not go through. You can try again.'
          : events.includes('revocation_failed')
            ? 'Your acceptance still stands. You can try taking it back again.'
            : null,
      );
    } catch {
      setNotice('That step is no longer available. The page now shows where things stand.');
    } finally {
      busy.current = false;
    }
  };

  const who = recipientWho(draft.input);

  const props = { draft, who: who.who, act, notice };

  switch (draft.state) {
    case 'invitation_pending':
      return draft.declinedAt ? <Declined {...props} /> : <Review {...props} />;
    case 'revocation_pending':
    case 'acceptance_pending':
      return <Confirming {...props} />;
    case 'accepted':
      return <Accepted {...props} />;
    case 'revoked':
      return (
        <Done
          draft={draft}
          title="You took back your acceptance"
          tone="neutral"
          text={`Nothing will be collected for you unless ${ORGANIZER} sends a new invitation and you accept it.`}
        />
      );
    case 'approval_expired':
      return (
        <Done
          draft={draft}
          title="This invitation has expired"
          tone="danger"
          text={`It ran out before the collection opened. Ask ${ORGANIZER} for a new invitation if you still want to receive the money.`}
        />
      );
    case 'abandoned':
      return (
        <Done
          draft={draft}
          title="This collection was cancelled"
          tone="neutral"
          text={`${ORGANIZER} cancelled it before it opened. Nothing was collected.`}
        />
      );
    case 'activation_pending':
      return (
        <Done
          draft={draft}
          title="Opening the collection"
          tone="info"
          text="You accepted and the organizer is opening it. Your acceptance can no longer be taken back."
        />
      );
    case 'active':
      return <Overview draft={draft} />;
    default:
      return (
        <Done
          draft={draft}
          title="This invitation is not ready"
          tone="neutral"
          text="The organizer has not sent it yet."
        />
      );
  }
}

type P = {
  draft: Draft;
  who: string;
  act: (events: Parameters<typeof apply>[1][], patch?: (d: Draft) => Partial<Draft>) => void;
  notice: string | null;
};

function Head({ draft, status }: { draft: Draft; status?: ReactNode }) {
  return (
    <>
      <PracticeGuide id={draft.id} as="recipient" />
      <div className="k-row k-between">
        <h1 className="k-detail__title">{draft.input.title.trim()}</h1>
        {status}
      </div>
    </>
  );
}

function Terms({ draft }: { draft: Draft }) {
  const ctx = ctxForDraft(draft);
  if (!ctx) return null;
  const t = ctx.terms;
  const rule =
    t.type === 'flexible'
      ? 'Everyone gives any amount they choose'
      : t.type === 'fixed'
        ? `Everyone pays ${formatMinor(ctx.enteredMinor ?? 0n, ctx.entryCurrency)} (${settle(t.amountBase ?? 0n)})`
        : `At least ${formatMinor(ctx.enteredMinor ?? 0n, ctx.entryCurrency)} each (${settle(t.amountBase ?? 0n)})`;
  return (
    <SummaryList
      items={[
        { term: 'Purpose', detail: ctx.description || ctx.title },
        { term: TYPE_COPY[t.type].name, detail: rule },
        { term: 'Closes', detail: formatDeadline(ctx.deadlineMs, ctx.timeZone) },
        { term: 'Contributors expected', detail: String(t.expectedMembers) },
        ...(t.goalBase !== null
          ? [
              {
                term: 'Goal (optional)',
                detail: `${estimateText(t.goalBase, ctx.entryCurrency)} · ${settle(t.goalBase)}. For information only.`,
              },
            ]
          : []),
      ]}
    />
  );
}

function InvitationStep({
  draft,
  title,
  children,
  notice,
}: {
  draft: Draft;
  title: string;
  children: ReactNode;
  notice?: string | null;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [title]);
  const loose = ['accepted', 'revocation_pending', 'activation_pending'].includes(draft.state);
  return (
    <div className="k-stack k-invite">
      <PracticeGuide id={draft.id} as="recipient" />
      {loose ? (
        <RecipientThread recipient={draft.input.recipientName.trim() || 'Recipient'} />
      ) : draft.state === 'invitation_pending' && !draft.declinedAt ? (
        <CoverArt data={draft.input} />
      ) : null}
      <h1 ref={heading} tabIndex={-1}>
        {title}
      </h1>
      <p className="k-muted">
        For <strong>{draft.input.title.trim()}</strong>
      </p>
      {notice && (
        <Notice tone="warning" live>
          {notice}
        </Notice>
      )}
      {children}
    </div>
  );
}

function Review({ draft, who, act, notice }: P) {
  const [askDecline, setAskDecline] = useState(false);
  return (
    <InvitationStep
      draft={draft}
      title={ORGANIZER + ' would like you to receive this money'}
      notice={notice}
    >
      <ul className="k-ul">
        <li>Only you can receive the money. You pay nothing.</li>
        <li>
          You can take back your acceptance until {ORGANIZER} opens the collection. Then the
          recipient and terms are fixed.
        </li>
        <li>You’ll see the total without individual names or amounts.</li>
      </ul>
      <Terms draft={draft} />
      <Disclosure summary="Who can send the money?">
        <p>{releaseRule({ organizer: ORGANIZER, recipient: who, viewer: 'recipient' })}</p>
        <p>{RELEASE_UNLOCK_NOTE}</p>
        <p>
          Keo checks contribution amounts in the app. In this practice run, acceptance and payments
          are simulated. No contract or transaction is created.
        </p>
      </Disclosure>
      <p className="k-small k-muted">
        Keep this invitation private.{' '}
        {draft.invitation && (
          <>
            Respond by{' '}
            {formatDeadline(Date.parse(draft.invitation.expiresAt), draft.input.timeZone)}.
          </>
        )}
      </p>
      {askDecline ? (
        <Notice
          tone="warning"
          live
          title="Decline this invitation?"
          action={
            <div className="k-row">
              <Button
                variant="destructive"
                onClick={() => act([], () => ({ declinedAt: new Date().toISOString() }))}
              >
                Yes, decline
              </Button>
              <Button variant="ghost" onClick={() => setAskDecline(false)}>
                Go back
              </Button>
            </div>
          }
        >
          {ORGANIZER} will see your answer and must send a new invitation if you change your mind.
        </Notice>
      ) : (
        <div className="k-row">
          <Button
            iconEnd={ArrowRight}
            onClick={() =>
              act(['submit_acceptance'], () => ({ acceptedAt: new Date().toISOString() }))
            }
          >
            I am {who}, and I accept
          </Button>
          <Button variant="ghost" onClick={() => setAskDecline(true)}>
            Decline
          </Button>
        </div>
      )}
    </InvitationStep>
  );
}

function Declined({ draft, who }: P) {
  return (
    <Done
      draft={draft}
      tone="neutral"
      title="You declined this invitation"
      text={
        ORGANIZER +
        ' can see your answer. Nothing was collected for ' +
        who +
        '. Ask for a new invitation if you change your mind.'
      }
    />
  );
}

function Confirming({ draft, act, notice }: P) {
  const revoking = draft.state === 'revocation_pending';
  return (
    <InvitationStep
      draft={draft}
      notice={notice}
      title={revoking ? 'Taking back your acceptance' : 'Your acceptance is being confirmed'}
    >
      <p role="status">
        {revoking
          ? 'Your acceptance still counts until this is confirmed. If the collection opens first, you remain the recipient.'
          : 'Nobody can contribute yet. You can leave this page and come back.'}
      </p>
      <DemoControls>
        <Button
          variant="secondary"
          icon={CircleCheck}
          onClick={() => act([revoking ? 'revocation_confirmed' : 'acceptance_confirmed'])}
        >
          Simulate the network confirming
        </Button>
        <Button
          variant="secondary"
          icon={Clock}
          onClick={() =>
            revoking
              ? act(['revocation_failed'], () => ({ revokedAt: undefined }))
              : act(['acceptance_failed'], () => ({ acceptedAt: undefined }))
          }
        >
          Simulate it not going through
        </Button>
      </DemoControls>
    </InvitationStep>
  );
}

function Accepted({ draft, act, notice }: P) {
  const [ask, setAsk] = useState(false);
  const code = demoCheckCode(draft);
  return (
    <InvitationStep draft={draft} title="You have accepted" notice={notice}>
      {draft.codeConfirmed ? (
        <Notice tone="success" live>
          {ORGANIZER} checked your code. People can contribute once the collection opens.
        </Notice>
      ) : (
        <div className="k-stack k-tight">
          <p>Tell {ORGANIZER} this code on a call or face to face.</p>
          <p
            className="k-j-code k-num"
            role="img"
            aria-label={'Check code ' + code.split('').join(' ')}
          >
            {code.slice(0, 3)} {code.slice(3)}
          </p>
          <p className="k-small k-muted">
            Keep it out of the group chat. It confirms which account accepted. It does not prove
            anyone’s identity.
          </p>
        </div>
      )}
      <div>
        <LinkButton variant="secondary" href={'/collections/' + draft.id}>
          Continue as {ORGANIZER}
        </LinkButton>
      </div>
      <Disclosure summary="The terms you accepted">
        <Terms draft={draft} />
      </Disclosure>
      <p className="k-small">
        You can take back your acceptance until {ORGANIZER} opens the collection.
      </p>
      {!ask ? (
        <div>
          <Button variant="ghost" onClick={() => setAsk(true)}>
            Take back my acceptance
          </Button>
        </div>
      ) : (
        <Notice
          tone="warning"
          live
          title="Take back your acceptance?"
          action={
            <div className="k-row">
              <Button
                variant="destructive"
                onClick={() =>
                  act(['submit_revocation'], () => ({ revokedAt: new Date().toISOString() }))
                }
              >
                Take it back
              </Button>
              <Button variant="secondary" onClick={() => setAsk(false)}>
                Keep it
              </Button>
            </div>
          }
        >
          If confirmed, you’ll need a new invitation from {ORGANIZER} to accept again. If the
          collection opens first, you remain the recipient.
        </Notice>
      )}
    </InvitationStep>
  );
}

function Done({
  draft,
  title,
  text,
  tone,
}: {
  draft: Draft;
  title: string;
  text: string;
  tone: 'neutral' | 'danger' | 'info';
}) {
  return (
    <InvitationStep draft={draft} title={title}>
      <Notice tone={tone}>{text}</Notice>
      <div>
        <LinkButton href="/" variant="secondary">
          Back to Keo
        </LinkButton>
      </div>
    </InvitationStep>
  );
}

/** Recipient's view once the collection is open: totals only, payout status and receipts. */
function Overview({ draft }: { draft: Draft }) {
  const ctx = ctxForDraft(draft);
  const data = useParticipation();
  usePracticeDeadline(ctx?.deadlineMs);
  if (!ctx || data === undefined) return <LoadingCard label="Opening the collection" />;
  const part = partOf(data, ctx.code);
  const closed = practiceClosed(ctx, part, Date.now());
  const sent = part.payouts?.length ?? 0;
  return (
    <Shell>
      <PracticeMoney
        ctx={ctx}
        part={part}
        as="recipient"
        heading={
          <Head
            draft={draft}
            status={
              <StatusBadge tone={closed ? 'neutral' : 'success'}>
                {closed ? 'Closed' : 'Open'}
              </StatusBadge>
            }
          />
        }
      />
      <Card className="k-stack">
        <h2 className="k-card-title">Who can send it</h2>
        <p>
          {releaseRule({ organizer: ORGANIZER, recipient: ctx.recipient, viewer: 'recipient' })}
        </p>
        <p className="k-small k-muted">{RELEASE_UNLOCK_NOTE}</p>
        <p className="k-small k-muted">You see totals, not who gave what.</p>
      </Card>
      <Card className="k-stack">
        <h2 className="k-card-title">Receipts</h2>
        <SummaryList
          items={[
            {
              term: 'Acceptance',
              detail: draft.acceptedAt
                ? `You accepted on ${formatDeadline(Date.parse(draft.acceptedAt), draft.input.timeZone)} (simulated)`
                : 'Accepted (simulated)',
            },
            {
              term: 'Payouts received',
              detail: sent === 0 ? 'None yet' : `${sent} (simulated)`,
            },
          ]}
        />
        <p className="k-xs k-muted">
          Demonstration receipts. No Stellar transaction exists, so there is no transaction hash.
        </p>
      </Card>
      <p className="k-small">
        <Link href="/how-it-works" className="k-tap">
          How Keo protects the recipient
        </Link>
      </p>
    </Shell>
  );
}
