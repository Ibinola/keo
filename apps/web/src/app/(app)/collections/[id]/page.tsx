import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { accountCollectionSummary, getAccountCollection } from '@keo/db';
import { isKeoError } from '@keo/shared';
import { AccountCollection } from '../../../../components/organizer/AccountCollection';
import { getCurrentSession } from '../../../../server/auth/http';
import { chainConfigured } from '../../../../server/chain/deps';
import { getDb } from '../../../../server/db';
import { pageFx } from '../../../../server/estimates';
import { WeddingOrganizer } from '../../../../components/contribute/Organizer';
import { CollectionDetail } from '../../../../components/organizer/CollectionDetail';
import { Card, Notice, StatusBadge, SummaryList } from '../../../../components/ui/Display';
import { LinkButton } from '../../../../components/ui/Button';
import { DemoLabel } from '../../../../components/ui/Keo';
import { SEED_DETAIL_NOTE, seedSummaries } from '../../../../lib/collections';

export const metadata: Metadata = { title: 'Collection' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Account-owned collection records (UUID): signed-in, role-checked on the server.
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) {
    const s = await getCurrentSession();
    if (!s) redirect(`/sign-in?next=${encodeURIComponent(`/collections/${id}`)}`);
    try {
      const db = await getDb();
      const [c, facts] = await Promise.all([
        getAccountCollection(db, id, s.accountId),
        accountCollectionSummary(db, id, s.accountId),
      ]);
      const fx = await pageFx();
      return (
        <AccountCollection
          c={c}
          facts={facts}
          live={chainConfigured()}
          origin={process.env.NEXT_PUBLIC_APP_ORIGIN || null}
          closed={Date.now() >= c.deadlineUnix * 1000}
          fx={fx}
        />
      );
    } catch (e) {
      if (isKeoError(e) && e.code === 'NOT_FOUND') notFound(); // unknown and not-yours look the same
      throw e;
    }
  }
  if (!/^[a-z0-9-]{3,40}$/.test(id)) notFound();
  const seed = id.startsWith('seed-') ? seedSummaries().find((s) => s.id === id) : undefined;
  if (id.startsWith('seed-') && !seed) notFound();
  if (id === 'demo-wedding') return <WeddingOrganizer />;
  if (!seed) return <CollectionDetail id={id} />;
  return (
    <div className="k-stack k-detail">
      <DemoLabel>Simulated · made-up data</DemoLabel>
      <div className="k-row k-between">
        <h1 className="k-detail__title">{seed.title}</h1>
        <StatusBadge tone={seed.status.tone}>{seed.status.label}</StatusBadge>
      </div>
      <p className="k-muted">{seed.status.detail}</p>
      <Card className="k-stack">
        <SummaryList
          items={[
            { term: 'Organizer', detail: seed.organizer },
            { term: 'Recipient', detail: seed.recipient },
            { term: 'Type', detail: seed.typeLabel },
            { term: 'Closes', detail: seed.closes },
            ...(seed.progress
              ? [
                  { term: 'So far', detail: seed.progress.people },
                  { term: 'Planned for', detail: seed.progress.expected },
                ]
              : []),
          ]}
        />
      </Card>
      <Notice tone="neutral">
        {SEED_DETAIL_NOTE} Create your own collection to try the full journey.
      </Notice>
      <div className="k-row">
        <LinkButton href="/create">Create a collection</LinkButton>
        <LinkButton href="/collections" variant="ghost">
          Back to collections
        </LinkButton>
      </div>
    </div>
  );
}
