// A real collection RECORD as the signed-in account is allowed to see it (Prompt 14). Server
// component: the data is already the server's role projection (projectForRoles). Network steps
// live in CollectionSteps, payments and sending in LivePayments.
import { CoverArt } from '../organizer/CoverArt';
import type { AccountCollectionDetail, AccountCollectionSummary } from '@keo/db';
import type { FxSnapshot } from '@keo/shared';
import { ContributorList, paymentCount } from './ContributorList';
import { DetailsLink } from './DetailsLink';
import { summaryFromAccountCollection, accountSetback } from '../../lib/collections';
import { AccountManage } from './AccountManage';
import { TYPE_COPY } from '../../lib/present';
import { LinkButton } from '../ui/Button';
import { Card, Notice, StatusBadge, SummaryList } from '../ui/Display';
import { Disclosure } from '../ui/Keo';
import { CollectionSteps } from '../chain/ChainSteps';
import {
  askFor,
  AskedEstimate,
  dateItems,
  enteredItem,
  CollectionProgress,
  ReleaseRuleText,
  WhoLine,
} from '../contribute/CollectionTerms';
import { ClosingNote } from '../contribute/ClosingNote';
import { ContributionLink } from '../contribute/ContributionLink';
import { canShowContributionLink } from '../../lib/share';
import { progressShare } from '../../lib/progress';
import { ShareProgress } from './ShareProgress';
import { LivePayments } from '../contribute/LivePayments';
import { PausedNotice } from '../contribute/PausedNotice';

export function rolesLabel(r: AccountCollectionDetail['view']['roles']): string {
  const out: string[] = [];
  if (r.organizer) out.push('Organizer');
  if (r.recipient) out.push('Recipient');
  if (r.memberNumber !== null) out.push(`Contributor (member ${r.memberNumber})`);
  return out.join(' · ') || 'Visitor';
}

/** Organizer only: each member's credited total, from the same accounting as the totals above. */
function Contributors({ c, closed }: { c: AccountCollectionDetail; closed: boolean }) {
  const acc = c.view.accounting;
  if (!acc) return null;
  return (
    <Card className="k-stack">
      <div className="k-row k-between">
        <h2>Contributors</h2>
        <span className="k-small k-muted">{acc.registeredMembers} joined</span>
      </div>
      {acc.memberPaymentCount > 0 && (
        <p className="k-small k-num">
          {paymentCount(acc.memberPaymentCount, 'confirmed ')} from {acc.contributorCount}{' '}
          {acc.contributorCount === 1 ? 'person' : 'people'}
        </p>
      )}
      {acc.members.length === 0 ? (
        <p className="k-muted">
          {closed
            ? 'Nobody joined before this collection closed.'
            : 'Nobody has joined yet. Share the contribution link to start.'}
        </p>
      ) : (
        <ContributorList type={c.type} acc={acc} />
      )}
      <p className="k-small k-muted">
        Only you see individual amounts and payment counts. Names are what people chose; Keo does
        not verify identity.
      </p>
    </Card>
  );
}

export function AccountCollection({
  c,
  facts,
  origin,
  closed,
  live,
  fx,
}: {
  c: AccountCollectionDetail;
  /** The money, the invitation and this account's own archive, for the status and actions. */
  facts: AccountCollectionSummary;
  origin: string | null;
  /** The closing date has passed (server clock). */
  closed: boolean;
  /** This server is connected to the test network, so the network steps are shown. */
  live: boolean;
  /** Today's rate, for estimates only. It stays on the server. */
  fx: FxSnapshot | null;
}) {
  const v = c.view;
  const active = c.state === 'active';
  const summary = summaryFromAccountCollection(facts, closed);
  const { status } = summary;
  const progress = progressShare(c, facts, closed);
  const setback = v.roles.organizer && !c.selfCollection && accountSetback(facts) !== null;
  const steps = (v.roles.organizer || v.roles.recipient) && (
    <CollectionSteps
      names={{ organizer: c.organizerName, recipient: c.recipientName }}
      collectionId={c.id}
      state={c.state}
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
          {summary.tags.length > 0 && (
            <div className="k-ccard__tags">
              {summary.tags.map((t) => (
                <StatusBadge key={t.label} tone={t.tone}>
                  {t.label}
                </StatusBadge>
              ))}
            </div>
          )}
          {(c.state !== 'abandoned' || !v.roles.organizer) && <WhoLine c={c} />}
          <p className="k-muted">{status.detail}</p>
        </div>
        {active && (
          <nav className="k-jumps" aria-label="Collection sections">
            <a href="#overview">Overview</a>
            <a className="k-tap" href="#collection-actions">
              {v.roles.memberNumber !== null ? 'Payments and payout' : 'Payout'}
            </a>
            <DetailsLink />
          </nav>
        )}
      </header>

      <div className={active ? 'k-split' : 'k-stack'}>
        {!active && steps}
        <div className="k-stack k-facts" id="overview">
          <Card className="k-stack">
            {active && <CollectionProgress c={c} fx={fx} />}
            <Disclosure id="terms" summary="Collection details" defaultOpen={!active}>
              <SummaryList
                items={[
                  { term: 'You are', detail: rolesLabel(v.roles) },
                  { term: 'Type', detail: TYPE_COPY[c.type].name },
                  {
                    term: 'Asked of each person',
                    detail: (
                      <>
                        {askFor(c).headline}
                        {c.amountBase !== null && (
                          <span className="k-summary__sub">
                            <AskedEstimate c={c} fx={fx} />
                          </span>
                        )}
                      </>
                    ),
                  },
                  ...enteredItem(c),
                  ...dateItems(c, closed),
                ]}
              />
              {c.state !== 'abandoned' && <ReleaseRuleText c={c} />}
            </Disclosure>
            {c.state !== 'abandoned' && (active || !closed) && (
              <ClosingNote
                recipient={v.roles.recipient ? 'you' : (c.recipientName ?? 'the recipient')}
                closed={closed}
              />
            )}
          </Card>
          {!closed &&
            canShowContributionLink({
              state: c.state,
              publicCode: c.publicCode,
              organizer: v.roles.organizer,
            }) && (
              <ContributionLink
                code={c.publicCode as string}
                title={c.title}
                paused={c.paused}
                toSend={facts.heldBase > 0n}
              />
            )}
          {progress && <ShareProgress progress={progress} />}
        </div>
        {active && (
          <div className="k-stack" id="collection-actions" tabIndex={-1}>
            {!closed &&
              v.roles.memberNumber === null &&
              (c.paused ? (
                <PausedNotice deadlineUnix={c.deadlineUnix} youOrganize={v.roles.organizer} />
              ) : (
                c.publicCode && (
                  <LinkButton href={`/c/${c.publicCode}`} variant="secondary" block>
                    Contribute to this collection
                  </LinkButton>
                )
              ))}
            <LivePayments
              key={c.id}
              collectionId={c.id}
              type={c.type}
              title={c.title}
              recipientName={c.recipientName}
              youReceive={v.roles.recipient}
              youOrganize={v.roles.organizer}
              checked={`${facts.check?.state} ${facts.check?.at} ${c.paused}`}
              pageClosed={closed}
            />
            <Contributors c={c} closed={closed} />
            {steps}
          </div>
        )}
      </div>
      {!active && closed && c.state !== 'abandoned' && (
        <Notice tone="warning">
          The closing date has passed, so this collection can no longer be opened.
          {v.roles.organizer && ' Duplicate it to use the same details with a later date.'}
        </Notice>
      )}
      <AccountManage
        collectionId={c.id}
        state={c.state}
        self={c.selfCollection}
        recipient={c.recipientName ?? 'The recipient'}
        organizer={v.roles.organizer}
        archived={summary.archived}
        mayArchive={summary.mayArchive}
        choicesShown={live && setback}
        contributions={
          active && !closed && v.roles.organizer
            ? { paused: c.paused, deadlineUnix: c.deadlineUnix }
            : null
        }
      />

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
        <LinkButton href={`/collections?tab=${summary.tab}`} variant="ghost">
          Back to collections
        </LinkButton>
      </div>
    </div>
  );
}
