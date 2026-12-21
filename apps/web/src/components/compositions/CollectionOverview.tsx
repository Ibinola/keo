'use client';

// Collection overview used by the customer demo (/demo) and the design preview. Data is the
// synthetic wedding fixture computed by @keo/shared; sending funds is simulated and says so. Each
// role sees exactly its shared projection (projectCollection), nothing more. A real, signed-in
// page must receive only the server-authorized projection for its viewer.
import { useState } from 'react';
import { Copy, Send, UserRoundPlus } from 'lucide-react';
import { DISPLAY_CURRENCIES, type DisplayCurrency, type Role } from '@keo/shared';
import type { DemoCollection, MemberRow, RoleView } from '../../lib/demo';
import { Button, LinkButton } from '../ui/Button';
import { Segmented } from '../ui/Choice';
import { Avatar, AvatarGroup, Card, Notice, StatusBadge, SummaryList } from '../ui/Display';
import { Sheet, ShareButton, Tabs, useToast, writeClipboard } from '../ui/Interactive';
import { EstimatedAmount } from '../ui/Money';
import { useShareUrl } from '../ui/useShareUrl';
import { ContributionProgress, DemoLabel, Disclosure, LockedTerms } from '../ui/Keo';

const CURRENCY_OPTIONS = DISPLAY_CURRENCIES.map((c) => ({ value: c, label: c }));

export function CollectionOverview({
  data,
  role,
  linkCode,
}: {
  data: DemoCollection;
  role: Role;
  /** Contribution link code; the full URL is built from the configured or current origin. */
  linkCode: string;
}) {
  const share = useShareUrl(linkCode);
  const shareUrl = share.url;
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
              <EstimatedAmount
                caption="Collected so far"
                estimate={view.collectedEstimates[currency]}
                settlement={view.collected}
                currency={currency}
                size="xl"
              />
              <Segmented
                legend="Show amounts in"
                options={CURRENCY_OPTIONS}
                value={currency}
                onChange={setCurrency}
                size="sm"
              />
            </div>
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
                {
                  term: 'Minimum contribution',
                  detail: `${data.minimumEstimates[currency]} (${data.minimum})`,
                },
                ...(view.participants
                  ? [
                      {
                        term: 'Expected if everyone gives the minimum',
                        detail: `${data.baselineEstimates[currency]} (${data.expected} × ${data.minimumEstimates[currency]})`,
                      },
                    ]
                  : []),
                { term: 'Payments received', detail: String(view.payments) },
                { term: 'Sent to ' + data.recipient, detail: view.released },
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
              When the funds are sent, they go straight to the account you accepted with. Nobody can
              send them anywhere else.
            </Notice>
          )}
          {role === 'public' && <PublicCard view={view} data={data} />}
        </div>

        <aside className="k-overview__side" aria-label="Actions and details">
          <Card className="k-overview__actions">
            <h3 className="k-overview__card-title">Invite the group</h3>
            <p className="k-muted k-small">
              Share the link in your group chat. People can see the collection before they join.
            </p>
            {share.deviceOnly && (
              <p className="k-xs k-muted">
                This preview runs on this computer, so the link only opens here. Other phones and
                computers cannot reach it until Keo is hosted.
              </p>
            )}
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
                  const ok = await writeClipboard(shareUrl);
                  toast(
                    ok ? 'Link copied' : `Could not copy. The link is ${shareUrl}`,
                    ok ? 'success' : 'warning',
                  );
                }}
              >
                Copy link
              </Button>
              {role === 'organizer' && (
                <Button variant="secondary" icon={Send} onClick={() => setReleaseOpen(true)}>
                  Send funds to {data.recipient}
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
                      <span className="k-list__meta">
                        Received at {p.name}&apos;s member address
                      </span>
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
              <p>
                Each member has their own payment address. A payment to it shows which member
                address received the money; it does not prove who sent it.
              </p>
            </Disclosure>
          </Card>
        </aside>
      </div>

      <Sheet
        open={releaseOpen}
        onClose={() => setReleaseOpen(false)}
        title={`Send funds to ${data.recipient}?`}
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
                  'Simulated only. Nothing was sent. Sending funds arrives in a later build.',
                  'info',
                );
              }}
            >
              Send funds (simulated)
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
                  <span className="k-muted k-small">
                    Estimated value {view.heldEstimates[currency]}
                  </span>
                </>
              ),
              emphasis: true,
            },
            { term: 'Asset', detail: 'Test USDC on the Stellar test network (no real value)' },
            { term: 'Remaining afterwards', detail: 'Nothing' },
          ]}
        />
        <Notice tone="neutral">
          Payments that arrive later stay in the collection and can be sent to {data.recipient}{' '}
          afterwards.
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
        <h3 className="k-overview__card-title">Contribution status</h3>
        <span className="k-xs k-muted">Only you, the organizer, see amounts</span>
      </div>
      <Tabs
        label="Filter members"
        tabs={[
          { id: 'all', label: `All ${data.registered}`, content: list('all') },
          { id: 'met', label: `Reached the minimum ${data.meeting}`, content: list('met') },
          { id: 'below', label: `Below minimum ${data.belowMinimum}`, content: list('below') },
          { id: 'none', label: `Awaiting contribution ${data.awaiting}`, content: list('none') },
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
        <EstimatedAmount
          caption={`${own.payments} ${own.payments === 1 ? 'payment' : 'payments'}`}
          estimate={own.paidEstimates[currency]}
          settlement={own.paid}
          currency={currency}
          size="md"
        />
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
        You are viewing totals only. To try joining and contributing with made-up money, open the
        interactive example.
      </p>
      <div className="k-row">
        <LinkButton href="/c/demo-wedding" icon={UserRoundPlus}>
          Open the interactive example
        </LinkButton>
        <span className="k-xs k-muted k-num">
          {view.payments} payments for {data.recipient} so far
        </span>
      </div>
    </Card>
  );
}
