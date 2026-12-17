import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { WeddingOrganizer } from '../../../../components/contribute/Organizer';
import { CollectionDetail } from '../../../../components/organizer/CollectionDetail';
import { Card, Notice, StatusBadge, SummaryList } from '../../../../components/ui/Display';
import { LinkButton } from '../../../../components/ui/Button';
import { DemoLabel } from '../../../../components/ui/Keo';
import { SEED_DETAIL_NOTE, seedSummaries } from '../../../../lib/collections';

export const metadata: Metadata = { title: 'Collection' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-z0-9-]{3,40}$/.test(id)) notFound();
  const seed = id.startsWith('seed-') ? seedSummaries().find((s) => s.id === id) : undefined;
  if (id.startsWith('seed-') && !seed) notFound();
  if (id === 'demo-wedding') return <WeddingOrganizer />;
  if (!seed) return <CollectionDetail id={id} />;
  return (
    <div className="k-stack k-detail">
      <DemoLabel>Example · made-up data</DemoLabel>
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
            ...(seed.progress ? [{ term: 'Participation', detail: seed.progress.people }] : []),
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
