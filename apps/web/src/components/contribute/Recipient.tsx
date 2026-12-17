'use client';

// Recipient journey (Prompt 13D): the private invitation page and, once the collection is open,
// the recipient's overview. Replaces the 13C organizer-side "simulate acceptance" bridge.
//
// What is real here and what is not. Real: the lifecycle rules (@keo/shared transition), the
// terms shown, and the accounting. SIMULATED: the recipient's identity (this browser acts as the
// recipient), the network confirmation, and everything on-chain. Accepting, declining and
// withdrawing are application-level responses: only an acceptance and its revocation are modelled
// on-chain (D34); a decline is a Keo response and creates no transaction.
import { useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowRight, CircleCheck, Clock, ShieldCheck } from 'lucide-react';
import { formatMinor, KeoError, payoutStatus, projectCollection } from '@keo/shared';
import {
  apply,
  demoCheckCode,
  formatDeadline,
  INVITATION_DAYS,
  isSelf,
  ORGANIZER,
  recipientWho,
  settle,
  type Draft,
} from '../../lib/draft';
import { getDraft, saveDraft, useDraft } from '../../lib/draft-store';
import { accountingFor, ctxForDraft, estimateText, partOf } from '../../lib/participation';
import { useParticipation } from '../../lib/participation-store';
import { TYPE_COPY } from '../../lib/present';
import { Button, LinkButton } from '../ui/Button';
import { Checkbox } from '../ui/Field';
import { DemoControls } from '../ui/DemoControls';
import { Card, Notice, StatusBadge, SummaryList } from '../ui/Display';
import { Disclosure, LockedTerms } from '../ui/Keo';
import { EstimatedAmount } from '../ui/Money';
import { LoadingCard, StatePanel } from '../ui/States';

const CODE = /^demo-([a-z0-9]{6,24})-(\d{1,3})$/;

function Shell({ children }: { children: ReactNode }) {
  return <div className="k-stack k-detail">{children}</div>;
}

export function RecipientInvite({ code }: { code: string }) {
  const m = CODE.exec(code);
  const id = m?.[1] ?? '';
  const round = Number(m?.[2] ?? 0);
  const draft = useDraft(id);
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
      if (!cur) throw new KeoError('INVALID_TRANSITION', 'gone');
      let working = cur;
      for (const e of events) working = { ...working, state: apply(working, e) };
      saveDraft({ ...working, ...(patch ? patch(working) : {}) }, cur.revision);
      setNotice(null);
    } catch {
      setNotice('That step is no longer available. The page now shows where things stand.');
    } finally {
      busy.current = false;
    }
  };

  const who = recipientWho(draft.input);
  const name = draft.input.recipientName.trim();
  const props = { draft, name, who: who.who, act, notice };

  switch (draft.state) {
    case 'invitation_pending':
      return draft.declinedAt ? <Declined {...props} /> : <Review {...props} />;
    case 'acceptance_pending':
      return <Confirming {...props} />;
    case 'accepted':
      return <Accepted {...props} />;
    case 'revocation_pending':
      return <Revoking {...props} />;
    case 'revoked':
      return (
        <Done
          draft={draft}
          title="You took back your approval"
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
          text="You accepted and the organizer is opening it. Your approval can no longer be taken back."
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
  name: string;
  who: string;
  act: (events: Parameters<typeof apply>[1][], patch?: (d: Draft) => Partial<Draft>) => void;
  notice: string | null;
};

function Head({ draft, status }: { draft: Draft; status?: ReactNode }) {
  return (
    <div className="k-stack" style={{ ['--gap' as string]: 'var(--space-2)' }}>
      <p className="k-eyebrow">Private invitation for {draft.input.recipientName.trim()}</p>
      <div className="k-row k-between">
        <h1 className="k-detail__title">{draft.input.title.trim()}</h1>
        {status}
      </div>
      <p className="k-xs k-muted">
        Demonstration: this browser is acting as {draft.input.recipientName.trim()}. Nothing is sent
        to anyone and no Stellar transaction is made.
      </p>
    </div>
  );
}

function Terms({ draft }: { draft: Draft }) {
  const ctx = ctxForDraft(draft);
  if (!ctx) return null;
  const t = ctx.terms;
  const rule =
    t.type === 'flexible'
      ? 'Everyone gives any amount they choose.'
      : t.type === 'fixed'
        ? `Everyone pays ${formatMinor(ctx.enteredMinor ?? 0n, ctx.entryCurrency)} (${settle(t.amountBase ?? 0n)}).`
        : `Everyone gives at least ${formatMinor(ctx.enteredMinor ?? 0n, ctx.entryCurrency)} (${settle(t.amountBase ?? 0n)}). More is welcome.`;
  return (
    <SummaryList
      items={[
        { term: 'Organizer', detail: ctx.organizer },
        { term: 'Purpose', detail: ctx.description || ctx.title },
        { term: 'Recipient', detail: `${ctx.recipient} (you)` },
        { term: 'Contribution type', detail: `${TYPE_COPY[t.type].name}: ${rule}` },
        { term: 'Closes', detail: formatDeadline(ctx.deadlineMs, ctx.timeZone) },
        { term: 'Expected contributors', detail: String(t.expectedMembers) },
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

function Review({ draft, name, who, act, notice }: P) {
  const [agree, setAgree] = useState(false);
  const [askDecline, setAskDecline] = useState(false);
  const [showErr, setShowErr] = useState(false);
  const exp = draft.invitation ? new Date(draft.invitation.expiresAt) : null;
  return (
    <Shell>
      <Head draft={draft} status={<StatusBadge tone="warning">Waiting for you</StatusBadge>} />
      {notice && (
        <Notice tone="warning" live>
          {notice}
        </Notice>
      )}
      <Notice tone="info" title="Only for you">
        {ORGANIZER} would like you to receive the money collected for this. Read it through before
        you accept. Do not forward this link.
      </Notice>
      <Card className="k-stack">
        <h2 className="k-card-title">The collection</h2>
        <Terms draft={draft} />
        {exp && (
          <p className="k-small k-muted">
            This invitation is open for {INVITATION_DAYS} days, until{' '}
            {formatDeadline(exp.getTime(), draft.input.timeZone)}.
          </p>
        )}
      </Card>
      <Card className="k-stack">
        <h2 className="k-card-title">What you are agreeing to</h2>
        <ul className="k-ul">
          <li>
            You are the only person the money can be sent to. Nobody can choose another place to
            send it.
          </li>
          <li>
            Once you accept and {ORGANIZER} opens the collection, the terms and the recipient cannot
            change. That includes you.
          </li>
          <li>You pay nothing, and you do not have to do anything until money is ready to send.</li>
          <li>You can take back your approval until the collection opens.</li>
        </ul>
        <h3 className="k-card-title">Who decides when it is sent</h3>
        <ul className="k-ul">
          <li>
            Before the closing date, and before any money has been sent, only {ORGANIZER} can send
            it.
          </li>
          <li>After the closing date, anyone can start the payout. It always goes to you.</li>
          <li>If more arrives after the first payout, anyone can send that on to you too.</li>
          <li>A goal, if there is one, never holds the money back.</li>
        </ul>
        <Disclosure summary="What is checked where">
          <p>
            In the full version a Stellar smart contract enforces who the money goes to, that the
            terms cannot change and who can release it. Keo’s app checks the contribution amounts,
            because the contract does not enforce Fixed, Minimum or Flexible rules.
          </p>
          <p>
            This demonstration creates no contract and no transaction. Your acceptance, check code
            and the network’s confirmation are all simulated in this browser.
          </p>
        </Disclosure>
        <Notice tone="neutral">
          Accepting confirms that this account will receive the money. It does not prove your real
          identity, and Keo does not move real money or pay out naira, pounds, dollars or euros.
        </Notice>
      </Card>
      <Card className="k-stack">
        <h2 className="k-card-title">Your answer</h2>
        <Checkbox
          label={`I am ${name || 'the recipient'} and I agree to receive the money collected for this.`}
          checked={agree}
          onChange={(e) => {
            setAgree(e.target.checked);
            setShowErr(false);
          }}
          aria-invalid={showErr && !agree ? true : undefined}
        />
        {showErr && !agree && (
          <p className="k-field__error" role="alert">
            Tick the box to confirm before you accept.
          </p>
        )}
        <div className="k-row">
          <Button
            iconEnd={ArrowRight}
            onClick={() => {
              if (!agree) {
                setShowErr(true);
                return;
              }
              act(['submit_acceptance'], () => ({ acceptedAt: new Date().toISOString() }));
            }}
          >
            Accept and receive
          </Button>
          <Button variant="outline" onClick={() => setAskDecline(true)}>
            Decline
          </Button>
        </div>
        {askDecline && (
          <Notice
            tone="warning"
            live
            title={`Decline this invitation?`}
            action={
              <div className="k-row">
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => act([], () => ({ declinedAt: new Date().toISOString() }))}
                >
                  Decline
                </Button>
                <Button variant="outline" size="sm" onClick={() => setAskDecline(false)}>
                  Keep reading
                </Button>
              </div>
            }
          >
            {ORGANIZER} will see that {who} declined, and the collection will not open unless they
            send a new invitation. Declining is a Keo response, not a Stellar transaction.
          </Notice>
        )}
      </Card>
    </Shell>
  );
}

function Declined({ draft, who }: P) {
  return (
    <Shell>
      <Head draft={draft} status={<StatusBadge tone="danger">Declined</StatusBadge>} />
      <Notice tone="neutral" title="You declined this invitation">
        {ORGANIZER} can see your answer. If you change your mind, ask them for a new invitation:
        this one cannot be reopened.
      </Notice>
      <p className="k-small k-muted">Nothing was collected for {who}.</p>
    </Shell>
  );
}

function Confirming({ draft, act }: P) {
  return (
    <Shell>
      <Head draft={draft} status={<StatusBadge tone="warning">Confirming</StatusBadge>} />
      <Card className="k-stack">
        <h2 className="k-card-title">Confirming your acceptance</h2>
        <p>
          You accepted. Keo waits for the confirmation before anyone can be asked to contribute.
          This normally takes a few seconds. Nothing is counted as accepted until it is confirmed.
        </p>
        <DemoControls>
          <Button
            variant="secondary"
            icon={CircleCheck}
            onClick={() => act(['acceptance_confirmed'])}
          >
            Simulate the network confirming
          </Button>
          <Button
            variant="outline"
            icon={Clock}
            onClick={() => act(['acceptance_failed'], () => ({ acceptedAt: undefined }))}
          >
            Simulate it not going through
          </Button>
        </DemoControls>
      </Card>
    </Shell>
  );
}

function CheckCode({ draft }: { draft: Draft }) {
  const code = demoCheckCode(draft);
  return (
    <div className="k-stack" style={{ ['--gap' as string]: 'var(--space-2)' }}>
      <p className="k-eyebrow">Your check code</p>
      <p className="k-j-code k-num" aria-label={`Check code ${code.split('').join(' ')}`}>
        {code.slice(0, 3)} {code.slice(3)}
      </p>
      <p className="k-small">
        Tell {ORGANIZER} this code by phone or message. It lets them check that the account that
        accepted is yours. It does not prove who you are.
      </p>
    </div>
  );
}

function Accepted({ draft, act, notice }: P) {
  const [ask, setAsk] = useState(false);
  return (
    <Shell>
      <Head draft={draft} status={<StatusBadge tone="info">Accepted</StatusBadge>} />
      {notice && (
        <Notice tone="warning" live>
          {notice}
        </Notice>
      )}
      <Card className="k-stack k-success">
        <h2 className="k-card-title">You accepted. You are the recipient.</h2>
        <p className="k-small k-muted">
          You have already used this invitation. It cannot be used again.
        </p>
        <CheckCode draft={draft} />
        <div className="k-stack k-small">
          <strong>What happens next</strong>
          <ol className="k-ol">
            <li>Read your check code to {ORGANIZER}.</li>
            <li>{ORGANIZER} confirms it and opens the collection for contributions.</li>
            <li>You can follow the total here. There is nothing else you need to do.</li>
          </ol>
        </div>
      </Card>
      <Card className="k-stack">
        <h2 className="k-card-title">The terms you accepted</h2>
        <Terms draft={draft} />
        <LockedTerms recipient={draft.input.recipientName.trim()} />
      </Card>
      <Card className="k-stack">
        <h2 className="k-card-title">Changed your mind?</h2>
        <p className="k-small">
          You can take back your approval until the collection opens. After that the recipient
          cannot change.
        </p>
        {!ask ? (
          <div>
            <Button variant="outline" onClick={() => setAsk(true)}>
              Take back my approval
            </Button>
          </div>
        ) : (
          <Notice
            tone="warning"
            live
            title="Take back your approval?"
            action={
              <div className="k-row">
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() =>
                    act(['submit_revocation'], () => ({ revokedAt: new Date().toISOString() }))
                  }
                >
                  Take back approval
                </Button>
                <Button variant="outline" size="sm" onClick={() => setAsk(false)}>
                  Keep it
                </Button>
              </div>
            }
          >
            Your approval stays valid until this is confirmed. If {ORGANIZER} opens the collection
            first, it opens with you as the recipient.
          </Notice>
        )}
      </Card>
    </Shell>
  );
}

function Revoking({ draft, act }: P) {
  return (
    <Shell>
      <Head draft={draft} status={<StatusBadge tone="warning">Taking back</StatusBadge>} />
      <Card className="k-stack">
        <h2 className="k-card-title">Taking back your approval</h2>
        <p>
          Your approval stays valid until this is confirmed. If the collection opens in the
          meantime, it opens with you as the recipient.
        </p>
        <DemoControls>
          <Button
            variant="secondary"
            icon={CircleCheck}
            onClick={() => act(['revocation_confirmed'])}
          >
            Simulate the network confirming
          </Button>
          <Button variant="outline" onClick={() => act(['revocation_failed'])}>
            Simulate it not going through
          </Button>
        </DemoControls>
      </Card>
    </Shell>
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
    <Shell>
      <Head draft={draft} />
      <Notice tone={tone} title={title}>
        {text}
      </Notice>
      <div>
        <LinkButton href="/" variant="outline">
          Back to Keo
        </LinkButton>
      </div>
    </Shell>
  );
}

/** Recipient's view once the collection is open: totals only, payout status and receipts. */
function Overview({ draft }: { draft: Draft }) {
  const ctx = ctxForDraft(draft);
  const data = useParticipation();
  if (!ctx || data === undefined) return <LoadingCard label="Opening the collection" />;
  const acc = accountingFor(ctx, partOf(data, ctx.code));
  const v = projectCollection('recipient', acc, null);
  if (v.role !== 'recipient') return null;
  const a = v.aggregate;
  const cur = ctx.entryCurrency;
  const payout = payoutStatus([]);
  return (
    <Shell>
      <Head draft={draft} status={<StatusBadge tone="success">Open</StatusBadge>} />
      <Card className="k-stack">
        <EstimatedAmount
          caption="Collected for you so far"
          estimate={estimateText(a.collectedBase, cur)}
          settlement={settle(a.collectedBase)}
          currency={cur}
          size="lg"
        />
        <p className="k-small k-num">
          {a.contributorCount} of {ctx.terms.expectedMembers} people have contributed ·{' '}
          {a.transactionCount} {a.transactionCount === 1 ? 'payment' : 'payments'}
        </p>
        <p className="k-xs k-muted">
          You see totals, not who gave what. Estimates use a fixed example rate.
        </p>
      </Card>
      <Card className="k-stack">
        <h2 className="k-card-title">Payout</h2>
        <SummaryList
          items={[
            {
              term: 'Status',
              detail: payout === 'none' ? 'No payout yet' : payout,
            },
            { term: 'Held for you', detail: settle(a.heldBase) },
            { term: 'Already sent to you', detail: settle(a.releasedBase) },
            { term: 'Closes', detail: formatDeadline(ctx.deadlineMs, ctx.timeZone) },
          ]}
        />
        <p className="k-small">
          Until the closing date only {ORGANIZER} can start the payout. After it, anyone can. The
          money always goes to you.
        </p>
        <Notice tone="neutral">
          Sending a payout is not part of this demonstration yet, so nothing can be released here.
        </Notice>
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
            { term: 'Payout receipt', detail: 'None yet. It appears after the first payout.' },
          ]}
        />
        <p className="k-xs k-muted">
          Demonstration receipts. No Stellar transaction exists, so there is no transaction hash.
        </p>
      </Card>
      <p className="k-small k-muted">
        <ShieldCheck aria-hidden size={14} style={{ verticalAlign: '-2px' }} />{' '}
        <Link href="/how-it-works">How Keo protects the recipient</Link>
      </p>
    </Shell>
  );
}
