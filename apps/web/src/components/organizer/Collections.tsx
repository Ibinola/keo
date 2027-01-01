'use client';

// Organizer home and collection list. Seeds are synthetic examples passed from the server; local
// drafts come from the browser store. Both use the same summary shape (lib/collections.ts).
import { useMemo } from 'react';
import Link from 'next/link';
import { ArrowRight, Plus } from 'lucide-react';
import { NO_RECIPIENT } from '../../lib/draft';
import { hasJoined } from '../../lib/participation';
import { useParticipation } from '../../lib/participation-store';
import { useDrafts } from '../../lib/draft-store';
import {
  inTab,
  sortForAttention,
  summaryFromDraft,
  withLiveProgress,
  type CollectionSummary,
  type CollectionTab,
} from '../../lib/collections';
import { CoverArt } from './CoverArt';
import { LinkButton } from '../ui/Button';
import { StatusBadge } from '../ui/Display';
import { Tabs } from '../ui/Interactive';
import { DemoLabel } from '../ui/Keo';
import { LoadingCard, StatePanel } from '../ui/States';

const ROLE_WORD = { organizing: 'Organizer', contributing: 'Contributor', receiving: 'Recipient' };

/** Signed in: the account's unsent drafts (store) and its collection records (server). */
export interface AccountListing {
  name: string;
  collections: CollectionSummary[];
}

function useAll(
  seeds: CollectionSummary[],
  hideSeeds: boolean,
  account?: AccountListing,
): CollectionSummary[] | undefined {
  const drafts = useDrafts();
  const part = useParticipation();
  return useMemo(() => {
    if (account) {
      // Account data only: never the demonstration seeds or this browser's demo payments.
      if (drafts === undefined) return undefined;
      const mine = [...drafts]
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map((d) => summaryFromDraft(d, false, account.name));
      return [...mine, ...account.collections];
    }
    if (drafts === undefined || part === undefined) return undefined;
    const local = [...drafts]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((d) => withLiveProgress(summaryFromDraft(d, hasJoined(part, `new-${d.id}`)), d, part));
    const live = (hideSeeds ? [] : seeds).map((s) => withLiveProgress(s, null, part));
    return [...local, ...live];
  }, [drafts, part, seeds, hideSeeds, account]);
}

export function CollectionCard({
  c,
  featured = false,
}: {
  c: CollectionSummary;
  featured?: boolean;
}) {
  return (
    <li className={featured ? 'k-ccard k-ccard--feature' : 'k-ccard'}>
      <Link
        href={c.href}
        className="k-ccard__main"
        aria-label={[c.title, c.status.label, ...c.tags.map((t) => t.label)].join(', ')}
      >
        <CoverArt data={c} />
        <span className="k-ccard__body">
          <span className="k-ccard__top">
            <span className="k-ccard__title">{c.title}</span>
            <StatusBadge tone={c.status.tone}>{c.status.label}</StatusBadge>
          </span>
          {c.tags.length > 0 && (
            <span className="k-ccard__tags">
              {c.tags.map((t) => (
                <StatusBadge key={t.label} tone={t.tone}>
                  {t.label}
                </StatusBadge>
              ))}
            </span>
          )}
          <span className="k-ccard__meta k-small k-muted">
            {c.roles.includes('organizing')
              ? c.recipient === NO_RECIPIENT
                ? NO_RECIPIENT
                : `For ${c.recipient}`
              : `From ${c.organizer}`}{' '}
            · {c.typeLabel} · {c.closed ? 'Closed' : 'Closes'} {c.closes}
          </span>
          <span className="k-ccard__roles k-xs">
            You: {c.roles.map((r) => ROLE_WORD[r]).join(' · ')}
          </span>
          {c.progress && (
            <span className="k-ccard__progress k-small k-num">
              {c.progress.collected && <strong>{c.progress.collected}</strong>}
              <span>{c.progress.people}</span>
              {c.progress.expected && <span className="k-muted">{c.progress.expected}</span>}
              {c.progress.left && <span>{c.progress.left}</span>}
            </span>
          )}
        </span>
      </Link>
      <Link
        href={c.next.href}
        className={`k-ccard__next${c.next.attention ? ' k-ccard__next--attn' : ''}`}
      >
        {c.next.label}
        <ArrowRight aria-hidden size={16} />
      </Link>
    </li>
  );
}

export function OrganizerHome({
  seeds,
  hideSeeds,
  account,
}: {
  seeds: CollectionSummary[];
  hideSeeds: boolean;
  account?: AccountListing;
}) {
  const all = useAll(seeds, hideSeeds, account);
  if (!all) return <LoadingCard label="Opening your home" />;
  const mine = sortForAttention(account ? all : all.filter((c) => c.local));
  const examples = account ? [] : all.filter((c) => !c.local);
  const current = mine.filter((c) => c.tab !== 'history');
  const [first, ...others] = current;
  const attention = others.filter((c) => c.next.attention);
  const recent = others.filter((c) => !c.next.attention).slice(0, 3);
  return (
    <div className="k-stack k-dashboard">
      <header className="k-stack k-tight k-page-header">
        {!account && <DemoLabel>Simulated · only in this browser</DemoLabel>}
        <h1>Your collections</h1>
        {account && <p className="k-muted">Saved to your Keo account, {account.name}.</p>}
      </header>
      {first ? (
        <ul className="k-clist">
          <CollectionCard c={first} featured />
        </ul>
      ) : (
        <p className="k-muted">
          {mine.length ? 'No active collections.' : 'You have not started one yet.'}
        </p>
      )}
      <div className="k-row k-between">
        {!account && first ? (
          <LinkButton href="/start" variant="secondary">
            Practise again from the start
          </LinkButton>
        ) : (
          <LinkButton href="/create" icon={Plus}>
            Create a collection
          </LinkButton>
        )}
        <Link
          className="k-tap"
          href={mine.length && !first ? '/collections?tab=history' : '/collections'}
        >
          View all collections
        </Link>
      </div>
      {attention.length > 0 && (
        <section className="k-stack" aria-labelledby="attn-title">
          <h2 className="k-section-title" id="attn-title">
            Needs your attention
          </h2>
          <Cards list={attention} />
        </section>
      )}
      {recent.length > 0 && (
        <section className="k-stack" aria-labelledby="recent-title">
          <h2 className="k-section-title" id="recent-title">
            Recent collections
          </h2>
          <Cards list={recent} />
        </section>
      )}
      {examples.length > 0 && <Examples list={examples} />}
      {account ? (
        <Link href="/demo" className="k-tap">
          Explore the example wedding
        </Link>
      ) : (
        <p className="k-small k-muted">
          <Link href="/sign-in?mode=create">Create an account</Link> to keep collections across
          devices. Practice stays in this browser.{' '}
          {!hideSeeds && <Link href="/home?demo=empty">See the first-time view</Link>}
        </p>
      )}
    </div>
  );
}

function Examples({ list }: { list: CollectionSummary[] }) {
  return (
    <section className="k-stack k-tight" aria-label="Examples to look at">
      <h2 className="k-section-title">Examples to look at</h2>
      <p className="k-muted k-small">Made up for practice. No real money moves.</p>
      <ul className="k-clist">
        {list.map((c) => (
          <li key={c.id}>
            <Link href={c.href} className="k-case">
              <CoverArt data={c} />
              <span className="k-case__copy">
                <strong>{c.title}</strong>
                <span className="k-muted k-small">
                  {c.roles.map((r) => ROLE_WORD[r]).join(' · ')} · {c.status.label}
                </span>
              </span>
              {c.progress?.collected && (
                <strong className="k-num k-small">{c.progress.collected}</strong>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

const EMPTY: Record<CollectionTab, { title: string; body: string }> = {
  active: {
    title: 'Nothing active right now',
    body: 'Collections that are open, or waiting for someone, appear here. Create one, or open a link someone shared with you.',
  },
  drafts: {
    title: 'No drafts',
    body: 'A collection you start but do not finish is saved here, so you can come back to it.',
  },
  history: {
    title: 'No history yet',
    body: 'Collections that closed, were cancelled or that you archived are kept here.',
  },
};

const NOTE: Record<CollectionTab, string> = {
  active: 'Open collections, and any that still need something from you or have money to send.',
  drafts: 'Not finished. You can change anything.',
  history: 'Closed, cancelled and archived. Money that arrives late can take a while to show.',
};

function Cards({ list }: { list: CollectionSummary[] }) {
  return (
    <ul className="k-clist">
      {list.map((c) => (
        <CollectionCard key={c.id} c={c} />
      ))}
    </ul>
  );
}

function Shelf({
  tab,
  list,
  practice,
}: {
  tab: CollectionTab;
  list: CollectionSummary[];
  practice: boolean;
}) {
  if (list.length === 0)
    return (
      <StatePanel
        kind="empty"
        title={EMPTY[tab].title}
        headingLevel="h2"
        action={
          tab === 'history' ? undefined : (
            <LinkButton href="/create" icon={Plus}>
              Create a collection
            </LinkButton>
          )
        }
      >
        {EMPTY[tab].body}
      </StatePanel>
    );
  const examples = practice ? list.filter((c) => !c.local) : [];
  const personal = practice ? list.filter((c) => c.local) : list;
  const archived = personal.filter((c) => c.archived);
  const rest = tab === 'history' ? personal.filter((c) => !c.archived) : sortForAttention(personal);
  return (
    <div className="k-stack">
      <p className="k-small k-muted">{NOTE[tab]}</p>
      {rest.length > 0 && <Cards list={rest} />}
      {tab === 'history' && archived.length > 0 && (
        <section className="k-stack" aria-labelledby="archived-title">
          <h2 id="archived-title" className="k-section-title">
            Archived
          </h2>
          <Cards list={archived} />
        </section>
      )}
      {examples.length > 0 && <Examples list={examples} />}
    </div>
  );
}

const TABS: { id: CollectionTab; label: string }[] = [
  { id: 'active', label: 'Active' },
  { id: 'drafts', label: 'Drafts' },
  { id: 'history', label: 'History' },
];

export function CollectionsList({
  seeds,
  hideSeeds,
  account,
  tab = 'active',
}: {
  seeds: CollectionSummary[];
  hideSeeds: boolean;
  account?: AccountListing;
  tab?: CollectionTab;
}) {
  const all = useAll(seeds, hideSeeds, account);
  if (all === undefined) return <LoadingCard label="Opening your collections" />;
  return (
    <div className="k-stack k-shelves">
      {!account && !hideSeeds && (
        <div>
          <DemoLabel>Simulated · made-up examples</DemoLabel>
        </div>
      )}
      <Tabs
        label="Your collections"
        initial={tab}
        // The address follows the tab, so a reload, a shared link or Back returns to it.
        onSelect={(id) => {
          const url = new URL(window.location.href);
          url.searchParams.set('tab', id);
          window.history.replaceState(null, '', url);
        }}
        tabs={TABS.map((t) => {
          const list = inTab(all, t.id);
          return {
            ...t,
            count: list.length,
            content: <Shelf practice={!account} tab={t.id} list={list} />,
          };
        })}
      />
      {account ? (
        <p className="k-xs k-muted">Saved to your Keo account.</p>
      ) : (
        !hideSeeds && (
          <p className="k-xs k-muted">
            Examples with other names are made up. Collections you create are kept only in this
            browser.
          </p>
        )
      )}
    </div>
  );
}
