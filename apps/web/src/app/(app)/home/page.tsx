import type { Metadata } from 'next';
import { OrganizerHome } from '../../../components/organizer/Collections';
import { seedSummaries } from '../../../lib/collections';

export const metadata: Metadata = { title: 'Home' };

/** Organizer home for the labelled demonstration user (Dorcas). `?demo=empty` shows the first-time view. */
export default async function Page({ searchParams }: { searchParams: Promise<{ demo?: string }> }) {
  const { demo } = await searchParams;
  return <OrganizerHome seeds={seedSummaries()} hideSeeds={demo === 'empty'} />;
}
