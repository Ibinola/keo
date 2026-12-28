'use client';

// Organizer as contributor (Prompt 13D). Optional, uses the same rules and the same member-number
// system as everyone else, counts the organizer once and never changes the expected headcount or
// the recipient. Organizer permissions do not depend on whether they have contributed.
import Link from 'next/link';
import { ArrowRight, HandCoins } from 'lucide-react';
import { DEMO_LINK_CODE } from '../../lib/demo';
import {
  accountingFor,
  attemptsOf,
  paidBy,
  practiceClosed,
  openAttempt,
  partOf,
  resolveIdentity,
} from '../../lib/participation';
import { useParticipation } from '../../lib/participation-store';
import { settle } from '../../lib/draft';
import { LinkButton } from '../ui/Button';
import { Card } from '../ui/Display';
import { PracticeGuideFor } from '../practice/PracticeGuide';
import { LoadingCard } from '../ui/States';
import { History, PayFlow, Progress, startAnother, useCtx } from './Journey';
import { DemoLabel } from '../ui/Keo';
import { Notice, StatusBadge } from '../ui/Display';

export const codeOf = (id: string): string => (id === DEMO_LINK_CODE ? id : `new-${id}`);

/** Card on the organizer's collection page. Shown only once the collection is open. */
export function OrganizerContributeCard({ id }: { id: string }) {
  const code = codeOf(id);
  const ctx = useCtx(code);
  const data = useParticipation();
  if (!ctx || data === undefined || !ctx.active) return null;
  const part = partOf(data, code);
  const number = resolveIdentity(ctx, part, 'organizer');
  const paid = number ? paidBy(accountingFor(ctx, part), number) : 0n;
  const count = number ? attemptsOf(part, number).length : 0;
  if (practiceClosed(ctx, part, Date.now())) {
    if (!number || !count) return null;
    return (
      <Card className="k-stack">
        {openAttempt(part, number) && (
          <LinkButton href={`/collections/${id}/contribute`} variant="secondary">
            Check my payment
          </LinkButton>
        )}
        <History
          ctx={ctx}
          part={part}
          number={number}
          receiptBase={`/c/${code}/receipt`}
          suffix="?as=organizer"
        />
      </Card>
    );
  }
  return (
    <Card className="k-stack">
      <h2 className="k-card-title">Your own contribution</h2>
      <p>
        {paid > 0n
          ? `You have contributed ${settle(paid)}${ctx.kind === 'demo' ? ' (including the example data)' : ''}. You are counted once, however many payments you make.`
          : 'You can contribute to your own collection too. It is optional, follows the same rules as everyone else, and does not change who receives the money.'}
      </p>
      <div className="k-row">
        <LinkButton
          href={`/collections/${id}/contribute`}
          onNavigate={() => startAnother(code, 'organizer', number)}
          variant="secondary"
          icon={HandCoins}
          iconEnd={ArrowRight}
        >
          {paid > 0n || count > 0 ? 'Contribute again' : 'Make my contribution'}
        </LinkButton>
      </div>
    </Card>
  );
}

export function OrganizerContribute({ id }: { id: string }) {
  const code = codeOf(id);
  const ctx = useCtx(code);
  if (ctx === undefined) return <LoadingCard label="Opening your collection" />;
  return (
    <div className="k-stack k-detail">
      <PracticeGuideFor code={code} as="organizer" />
      <PayFlow
        code={code}
        as="organizer"
        home={`/collections/${id}`}
        receiptSuffix="?as=organizer"
      />
    </div>
  );
}

/** Organizer's page for the example wedding collection (Dorcas, member 1, already gave ₦3,000). */
export function WeddingOrganizer() {
  const ctx = useCtx(DEMO_LINK_CODE);
  const data = useParticipation();
  if (!ctx || data === undefined) return <LoadingCard label="Opening your collection" />;
  const part = partOf(data, DEMO_LINK_CODE);
  const number = resolveIdentity(ctx, part, 'organizer') ?? '1';
  return (
    <div className="k-stack k-detail">
      <DemoLabel>Simulated · made-up data</DemoLabel>
      <div className="k-row k-between">
        <h1 className="k-detail__title">{ctx.title}</h1>
        <StatusBadge tone="success">Open</StatusBadge>
      </div>
      <p className="k-muted">You organize this and have also contributed.</p>
      <Card className="k-stack">
        <Progress ctx={ctx} part={part} number={number} organizer />
        <div className="k-row">
          <LinkButton href={`/c/${DEMO_LINK_CODE}`} variant="secondary">
            Open the contribution page
          </LinkButton>
        </div>
      </Card>
      <OrganizerContributeCard id={DEMO_LINK_CODE} />
      <History
        ctx={ctx}
        part={part}
        number={number}
        receiptBase={`/c/${DEMO_LINK_CODE}/receipt`}
        suffix="?as=organizer"
      />
      <Notice tone="neutral">
        Example data. Dorcas is member {number}, had already given ₦3,000 and is counted once.
        Payments you add are simulated and kept in this browser.{' '}
        <Link href="/demo">See this collection as four different people</Link>.
      </Notice>
    </div>
  );
}
