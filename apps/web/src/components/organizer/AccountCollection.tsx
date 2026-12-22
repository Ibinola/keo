// A real collection RECORD as the signed-in account is allowed to see it (Prompt 14). Server
// component: the data is already the server's role projection (projectForRoles). Network steps
// live in CollectionSteps, payments and sending in LivePayments.
import { CoverArt } from '../organizer/CoverArt';
import type { AccountCollectionDetail } from '@keo/db';
import { DetailsLink } from './DetailsLink';
import { settle } from '../../lib/draft';
import { accountStatus } from '../../lib/collections';
import { memberStatusView, TYPE_COPY } from '../../lib/present';
import { LinkButton } from '../ui/Button';
import { Card, Notice, StatusBadge, SummaryList } from '../ui/Display';
import { Disclosure } from '../ui/Keo';
import { CollectionSteps } from '../chain/ChainSteps';
import {
  askFor,
  dateItems,
  CollectionProgress,
  ReleaseRuleText,
  WhoLine,
} from '../contribute/CollectionTerms';
import { ContributionLink } from '../contribute/ContributionLink';
import { canShowContributionLink } from '../../lib/share';
import { LivePayments } from '../contribute/LivePayments';

export function rolesLabel(r: AccountCollectionDetail['view']['roles']): string {
  const out: string[] = [];
  if (r.organizer) out.push('Organizer');
  if (r.recipient) out.push('Recipient');
  if (r.memberNumber !== null) out.push(`Contributor (member ${r.memberNumber})`);
  return out.join(' · ') || 'Visitor';
}

/** Organizer only: each member's credited total, from the same accounting as the totals above. */
function Contributors({ c }: { c: AccountCollectionDetail }) {
  const acc = c.view.accounting;
  if (!acc) return null;
  return (
    <Card className="k-stack">
      <div className="k-row k-between">
        <h2>Contributors</h2>
        <span className="k-small k-muted">
          {acc.registeredMembers} joined, {c.expectedMembers} expected
        </span>
      </div>
      {acc.members.length === 0 ? (
        <p className="k-muted">Nobody has joined yet. Share the contribution link to start.</p>
      ) : (
        <ul className="k-plain-list k-divided">
          {acc.members.map((m) => {
            const status = memberStatusView(c.type, m.status);
            return (
              <li key={m.memberNumber} className="k-person">
                <span className="k-person__who">
                  <strong>{m.name}</strong>
                  <span className="k-small k-muted">Member {m.memberNumber}</span>
                </span>
                <span className="k-person__money k-num">
                  <strong>{settle(m.paidBase)}</strong>
                  {m.outstandingBase !== null && m.outstandingBase > 0n && (
                    <span className="k-small k-muted">{settle(m.outstandingBase)} left</span>
                  )}
                  {m.overpaidBase > 0n && (
                    <span className="k-small k-muted">{settle(m.overpaidBase)} extra</span>
                  )}
                </span>
                <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
              </li>
            );
          })}
        </ul>
      )}
      <p className="k-small k-muted">
        Only you see individual amounts. Names are what people chose; Keo does not verify identity.
      </p>
    </Card>
  );
}

export function AccountCollection({
  c,
  origin,
  closed,
}: {
  c: AccountCollectionDetail;
  origin: string | null;
  /** The closing date has passed (server clock). */
  closed: boolean;
}) {
  const v = c.view;
  const active = c.state === 'active';
  const status = accountStatus({ ...c, roles: v.roles }, closed);
  const steps = (v.roles.organizer || v.roles.recipient) && (
    <CollectionSteps
      names={{ organizer: c.organizerName, recipient: c.recipientName }}
      collectionId={c.id}
      origin={origin}
      roles={{ organizer: v.roles.organizer, recipient: v.roles.recipient }}
    />
  );
  return (
    <div className={`k-stack ${active ? 'k-detail-wide k-gather' : 'k-detail'}`}>
      <header className="k-stack k-tight">
        <CoverArt data={c} />
        <div className="k-stack k-tight">
          <div className="k-row k-between">
            <h1 className="k-detail__title">{c.title}</h1>
            <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
          </div>
          <WhoLine c={c} />
          <p className="k-muted">{status.detail}</p>
        </div>
        {active && (
          <nav className="k-jumps" aria-label="Collection sections">
            <a href="#overview">Overview</a>
            <a className="k-tap" href="#collection-actions">
              {v.roles.memberNumber !== null ? 'Payments & payout' : 'View payout'}
            </a>
            <DetailsLink />
          </nav>
        )}
      </header>

      <div className={active ? 'k-split' : 'k-stack'}>
        {!active && steps}
        <div className="k-stack k-facts" id="overview">
          <Card className="k-stack">
            {active && <CollectionProgress c={c} />}
            <details id="terms" className="k-terms" open={!active}>
              <summary>Collection details</summary>
              <SummaryList
                items={[
                  { term: 'You are', detail: rolesLabel(v.roles) },
                  { term: 'Type', detail: TYPE_COPY[c.type].name },
                  { term: 'Asked of each person', detail: askFor(c).headline },
                  ...dateItems(c, closed),
                ]}
              />
              <ReleaseRuleText c={c} />
            </details>
          </Card>
          {!closed &&
            canShowContributionLink({
              state: c.state,
              publicCode: c.publicCode,
              organizer: v.roles.organizer,
            }) && <ContributionLink code={c.publicCode as string} title={c.title} />}
        </div>
        {active && (
          <div className="k-stack" id="collection-actions" tabIndex={-1}>
            {!closed && v.roles.organizer && v.roles.memberNumber === null && c.publicCode && (
              <LinkButton href={`/c/${c.publicCode}`} variant="secondary" block>
                Contribute to this collection
              </LinkButton>
            )}
            <LivePayments
              key={c.id}
              collectionId={c.id}
              type={c.type}
              title={c.title}
              recipientName={c.recipientName}
            />
            <Contributors c={c} />
            {steps}
          </div>
        )}
      </div>
      {!active && closed && (
        <Notice tone="warning">
          The closing date has passed, so this collection can no longer be opened. Create a new one
          with a later date.
        </Notice>
      )}

      <Disclosure summary="Proof of the locked terms">
        <SummaryList
          items={[
            { term: 'Terms fingerprint (Terms V2, SHA-256)', detail: c.termsHash ?? 'Not locked' },
            {
              term: 'Network',
              detail: active ? 'Stellar test network' : 'Stellar test network (not opened yet)',
            },
          ]}
        />
      </Disclosure>

      <div className="k-row">
        <LinkButton href="/collections" variant="ghost">
          Back to collections
        </LinkButton>
      </div>
    </div>
  );
}
