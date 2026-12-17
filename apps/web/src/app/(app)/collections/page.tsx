import type { Metadata } from 'next';
import { PageHeader } from '../../../components/shell/AppShell';
import { CollectionsList } from '../../../components/organizer/Collections';
import { LinkButton } from '../../../components/ui/Button';
import { seedSummaries } from '../../../lib/collections';

export const metadata: Metadata = { title: 'Collections' };

export default async function Page({ searchParams }: { searchParams: Promise<{ demo?: string }> }) {
  const { demo } = await searchParams;
  return (
    <>
      <PageHeader
        title="Collections"
        description="Every collection you organize, contribute to or receive."
        actions={<LinkButton href="/create">Create a collection</LinkButton>}
      />
      <CollectionsList seeds={seedSummaries()} hideSeeds={demo === 'empty'} />
    </>
  );
}
