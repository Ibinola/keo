'use client';

// Representative composition (design preview only): how a collection overview will feel. Data is
// the synthetic wedding fixture computed by @keo/shared; the release action is simulated and says
// so. Each role sees exactly its shared projection (projectCollection), nothing more.
import { useState } from 'react';
import { Copy, Send, UserRoundPlus } from 'lucide-react';
import { DISPLAY_CURRENCIES, type DisplayCurrency, type Role } from '@keo/shared';
import type { DemoCollection, MemberRow, RoleView } from '../../lib/demo';
import { Button } from '../ui/Button';
import { Segmented } from '../ui/Choice';
import { Avatar, AvatarGroup, Card, Notice, StatusBadge, SummaryList } from '../ui/Display';
import { Sheet, ShareButton, Tabs, useToast } from '../ui/Interactive';
import { ContributionProgress, DemoLabel, Disclosure, LockedTerms } from '../ui/Keo';

const CURRENCY_OPTIONS = DISPLAY_CURRENCIES.map((c) => ({ value: c, label: c }));

export function CollectionOverview({
  data,
  role,
  shareUrl,
}: {
  data: DemoCollection;
  role: Role;
  shareUrl: string;
}) {
  const [currency, setCurrency] = useState<DisplayCurrency>('NGN');
  const [releaseOpen, setReleaseOpen] = useState(false);
  const view = data.roles[role];
  const toast = useToast();

  return (
    <div className="k-overview">
      <header className="k-overview__head">
        <div className="k-row" style={{ ['--gap' as string]: 'var(--space-2)' }}>
          <StatusBadge tone="brand">{data.type} collection</StatusBadge>
          <DemoLabel>Demo data</DemoLabel>
        </div>
        <h2 className="k-overview__title">{data.title}</h2>
        <p className="k-overview__by">
          Organized by {data.organizer} · Money goes to {data.recipient}
        </p>
      </header>

      <div className="k-overview__grid">
        <div className="k-overview__primary">
          <Card className="k-overview__hero">
            <div className="k-overview__hero-top">
              <div className="k-amount-display k-amount-display--xl">
                <span className="k-amount-display__label">Collected so far</span>
                <span className="k-amount-display__value k-num">
                  <span className="k-sr-only">About </span>
                  {view.collectedEstimates[currency]}
                </span>
                <span className="k-amount-display__settlement k-num">
                  Exact amount: {view.collected}
                </span>
              </div>
              <Segmented
                legend="Show amounts in"
                options={CURRENCY_OPTIONS}
                value={currency}
                onChange={setCurrency}
                size="sm"
              />
            </div>
            <p className="k-overview__estimate-note">
              {currency} figures are estimates at a demo rate. Keo does not convert or pay out local
              currency.
            </p>
            {view.participants ? (
              <ContributionProgress
                meeting={data.meeting}
                contributors={data.contributors}
                expected={data.expected}
                ruleCompletionBps={data.ruleCompletionBps}
                ruleCompletion={data.ruleCompletion}
                participationBps={data.participationBps}
                participation={data.participation}
              />
            ) : null}
            <SummaryList
              items={[
                { term: 'Minimum each', detail: data.minimumEstimates[currency] },
                ...(view.participants
                  ? [
                      {
                        term: 'Expected from minimums',
                        detail: `${data.baselineEstimates[currency]} (${data.expected} × ${data.minimumEstimates[currency]})`,
                      },
                    ]
                  : []),
                { term: 'Payments received', detail: String(view.payments) },
                { term: 'Released', detail: view.released },
                { term: 'Closes', detail: data.closes },
              ]}
            />
          </Card>

          {role === 'organizer' && view.members && (
            <MembersCard members={view.members} currency={currency} data={data} />
          )}
          {role === 'contributor' && <OwnCard own={view.own ?? null} currency={currency} />}
          {role === 'recipient' && (
            <Notice tone="success" title={`This collection is for you, ${data.recipient}`}>
              When {data.organizer} releases it, the money goes straight to the account you accepted
              with. Nobody can send it anywhere else.
            </Notice>
          )}
          {role === 'public' && <PublicCard view={view} data={data} />}
        </div>

        <aside className="k-overview__side" aria-label="Actions and details">
          <Card className="k-overview__actions">
            <h3 className="k-overview__card-title">Invite the group</h3>
            <p className="k-muted k-small">
              Share the link in your WhatsApp group. People can see the collection before they join.
            </p>
            <div className="k-stack" style={{ ['--gap' as string]: 'var(--space-2)' }}>
              <ShareButton
                title={data.title}
                text={`Join ${data.title} on Keo.`}
                url={shareUrl}
                label="Share link"
              />
              <Button
                variant="outline"
                icon={Copy}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(shareUrl);
                    toast('Link copied');
                  } catch {
                    toast('Could not copy the link.', 'warning');
                  }
                }}
              >
                Copy link
              </Button>
              {role === 'organizer' && (
                <Button variant="secondary" icon={Send} onClick={() => setReleaseOpen(true)}>
                  Release to {data.recipient}
                </Button>
              )}
            </div>
          </Card>

          {view.participants && (
            <Card>
              <h3 className="k-overview__card-title">Members</h3>
              <div className="k-row k-between">
                <AvatarGroup names={data.memberNames} max={5} />
                <span className="k-small k-muted k-num">{view.participants.registered} joined</span>
              </div>
            </Card>
          )}

          {role === 'organizer' && (
            <Card>
              <h3 className="k-overview__card-title">Recent payments</h3>
              <ul className="k-list">
                {data.recent.map((p) => (
                  <li key={p.id} className="k-list__item">
                    <Avatar name={p.name} size="sm" decorative />
                    <span className="k-list__main">
                      <span className="k-list__title">{p.name}</span>
                      <span className="k-list__meta">Paid with their member number</span>
                    </span>
                    <span className="k-list__end k-num">
                      <span>{p.estimate}</span>
                      <span className="k-xs k-muted">{p.amount}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card>
            <LockedTerms recipient={data.recipient} />
            <Disclosure summary="Technical details">
              <p>
                Network: Stellar test network. Settlement asset: test USDC (Circle testnet). In this
                preview the collection is synthetic, so there is no contract or transaction to open.
              </p>
              <p>A member number shows which account paid. It does not prove who the person is.</p>
            </Disclosure>
          </Card>
        </aside>
      </div>

      <Sheet
        open={releaseOpen}
        onClose={() => setReleaseOpen(false)}
        title={`Release to ${data.recipient}?`}
        description="Money can only go to the recipient who accepted this collection."
        footer={
          <>
            <Button variant="ghost" onClick={() => setReleaseOpen(false)}>
              Not now
            </Button>
            <Button
              onClick={() => {
                setReleaseOpen(false);
                toast(
                  'Simulated only. Nothing was sent. Release arrives in a later build.',
                  'info',
                );
              }}
            >
              Release (simulated)
            </Button>
          </>
        }
      >
        <SummaryList
          items={[
            { term: 'To', detail: `${data.recipient} (accepted recipient)` },
            {
              term: 'Amount',
              detail: (
                <>
                  {view.held}
                  <br />
                  <span className="k-muted k-small">about {view.heldEstimates[currency]}</span>
                </>
              ),
              emphasis: true,
            },
            { term: 'Remaining after release', detail: 'Nothing' },
          ]}
        />
        <Notice tone="neutral">
          Late payments after a release stay in the collection and can be released to{' '}
          {data.recipient} later.
        </Notice>
      </Sheet>
    </div>
  );
}

type Filter = 'all' | 'met' | 'below' | 'none';

function MembersCard({
  members,
  currency,
  data,
}: {
  members: MemberRow[];
  currency: DisplayCurrency;
  data: DemoCollection;
}) {
  const pick = (f: Filter) =>
    members.filter((m) =>
      f === 'all'
        ? true
        : f === 'met'
          ? m.statusKey === 'complete'
          : f === 'below'
            ? m.statusKey === 'below-minimum'
            : m.statusKey === 'awaiting',
    );
  const list = (f: Filter) => (
    <ul className="k-list k-members">
      {pick(f).map((m) => (
        <li key={m.number} className="k-list__item">
          <Avatar name={m.name} decorative />
          <span className="k-list__main">
            <span className="k-list__title">{m.name}</span>
            <span className="k-list__meta">
              {m.payments === 0
                ? 'No payments yet'
                : `${m.payments} ${m.payments === 1 ? 'payment' : 'payments'}`}
            </span>
          </span>
          <span className="k-list__end">
            <span className="k-num k-members__amount">
              {m.payments === 0 ? '–' : m.paidEstimates[currency]}
            </span>
            <StatusBadge tone={m.tone}>{m.status}</StatusBadge>
          </span>
        </li>
      ))}
    </ul>
  );
  return (
    <Card>
      <div className="k-row k-between">
        <h3 className="k-overview__card-title">Who has paid</h3>
        <span className="k-xs k-muted">Only you, the organizer, see amounts</span>
      </div>
      <Tabs
        label="Filter members"
        tabs={[
          { id: 'all', label: `All ${data.registered}`, content: list('all') },
          { id: 'met', label: `Met minimum ${data.meeting}`, content: list('met') },
          { id: 'below', label: `Below ${data.belowMinimum}`, content: list('below') },
          { id: 'none', label: `Not yet ${data.awaiting}`, content: list('none') },
        ]}
      />
    </Card>
  );
}

function OwnCard({ own, currency }: { own: MemberRow | null; currency: DisplayCurrency }) {
  if (!own) return null;
  return (
    <Card>
      <h3 className="k-overview__card-title">Your contributions</h3>
      <div className="k-row k-between">
        <div className="k-amount-display k-amount-display--md">
          <span className="k-amount-display__label">
            {own.payments} {own.payments === 1 ? 'payment' : 'payments'}
          </span>
          <span className="k-amount-display__value k-num">{own.paidEstimates[currency]}</span>
          <span className="k-amount-display__settlement k-num">{own.paid}</span>
        </div>
        <StatusBadge tone={own.tone}>{own.status}</StatusBadge>
      </div>
      <p className="k-small k-muted">
        Other members&apos; amounts are private. You can add more at any time before the collection
        closes.
      </p>
    </Card>
  );
}

function PublicCard({ view, data }: { view: RoleView; data: DemoCollection }) {
  return (
    <Card>
      <h3 className="k-overview__card-title">Join this collection</h3>
      <p className="k-muted k-small">
        You are viewing totals only. Join to contribute and get your own receipt. Joining arrives in
        a later build.
      </p>
      <div className="k-row">
        <Button icon={UserRoundPlus} disabled>
          Join (not available yet)
        </Button>
        <span className="k-xs k-muted k-num">
          {view.payments} payments to {data.recipient} so far
        </span>
      </div>
    </Card>
  );
}
