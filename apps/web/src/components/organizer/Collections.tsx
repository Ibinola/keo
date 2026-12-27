'use client';

// Organizer home and collection list. Seeds are synthetic examples passed from the server; local
// drafts come from the browser store. Both use the same summary shape (lib/collections.ts).
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, CirclePlus, Plus } from 'lucide-react';
import { NO_RECIPIENT, ORGANIZER } from '../../lib/draft';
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
import { GatheringArt } from '../brand/GatheringArt';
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

export function CollectionCard({ c }: { c: CollectionSummary }) {
  return (
    <li className="k-ccard" data-role={c.roles[0]}>
      <Link
        href={c.href}
        className="k-ccard__main"
        aria-label={[c.title, c.status.label, ...c.tags.map((t) => t.label)].join(', ')}
      >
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

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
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
  const [hello, setHello] = useState('Hello');
  useEffect(() => setHello(greeting()), []);
  if (all === undefined) return <LoadingCard label="Opening your home" />;
  const attention = sortForAttention(all).filter((c) => c.next.attention);
  const attentionIds = new Set(attention.map((c) => c.id));
  const recent = all.filter((c) => c.tab !== 'history' && !attentionIds.has(c.id)).slice(0, 4);
  return (
    <div className="k-stack k-home-org" style={{ ['--gap' as string]: 'var(--space-6)' }}>
      <header className="k-home-hero">
        <div className="k-home-hero__copy">
          {!account && <DemoLabel>Simulated · made-up examples</DemoLabel>}
          <h1>
            {hello}, {account ? account.name : ORGANIZER}
          </h1>
          <p className="k-home-hero__lead">
            {all.length === 0
              ? 'Start a collection and invite the person who will receive the money.'
              : attention.length > 0
                ? `${attention.length === 1 ? 'One collection needs' : `${attention.length} collections need`} your attention.`
                : 'Everything is up to date.'}
          </p>
          {all.length > 0 && (
            <LinkButton href="/create" icon={CirclePlus} className="k-home-org__create">
              Create a collection
            </LinkButton>
          )}
        </div>
        <GatheringArt className="k-home-hero__art" />
      </header>

      {all.length === 0 ? (
        <StatePanel
          kind="empty"
          title="Your first collection starts here"
          headingLevel="h2"
          action={
            <LinkButton href="/create" icon={Plus}>
              Create a collection
            </LinkButton>
          }
        >
          Choose how people contribute, name who receives the money, and share one link. You will
          see everything in one place.
        </StatePanel>
      ) : (
        <>
          {attention.length > 0 && (
            <section aria-labelledby="attn-title" className="k-stack">
              <h2 id="attn-title" className="k-section-title">
                Needs your attention
              </h2>
              <ul className="k-clist">
                {attention.map((c) => (
                  <CollectionCard key={c.id} c={c} />
                ))}
              </ul>
            </section>
          )}
          <section aria-labelledby="recent-title" className="k-stack">
            <div className="k-row k-between">
              <h2 id="recent-title" className="k-section-title">
                Recent collections
              </h2>
              <Link href="/collections" className="k-small k-tap">
                View all collections
              </Link>
            </div>
            {recent.length > 0 ? (
              <ul className="k-clist">
                {recent.map((c) => (
                  <CollectionCard key={c.id} c={c} />
                ))}
              </ul>
            ) : (
              <p className="k-muted">Nothing else yet.</p>
            )}
          </section>
        </>
      )}
      {account ? (
        <p className="k-xs k-muted">
          Your drafts and collections are saved to your Keo account.{' '}
          <Link href="/demo">Explore the example wedding</Link> (made-up data, kept separate from
          your account).
        </p>
      ) : (
        !hideSeeds && (
          <p className="k-xs k-muted">
            The collections marked with other organizers and recipients are made-up examples. Ones
            you create here are saved only in this browser.{' '}
            <Link href="/sign-in?mode=create">Create an account</Link> to keep your own.{' '}
            <Link href="/home?demo=empty">See the first-time view</Link>
          </p>
        )
      )}
    </div>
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

function Shelf({ tab, list }: { tab: CollectionTab; list: CollectionSummary[] }) {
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
  const archived = list.filter((c) => c.archived);
  const rest = tab === 'history' ? list.filter((c) => !c.archived) : sortForAttention(list);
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
          return { ...t, count: list.length, content: <Shelf tab={t.id} list={list} /> };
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
