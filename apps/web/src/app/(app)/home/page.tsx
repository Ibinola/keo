import type { Metadata } from 'next';
import { OrganizerHome } from '../../../components/organizer/Collections';
import { seedSummaries } from '../../../lib/collections';
import { accountListing } from '../../../server/listing';

export const metadata: Metadata = { title: 'Home' };

/**
 * Home. Signed in: the account's own drafts and collections. Signed out: the labelled
 * demonstration user (Dorcas); `?demo=empty` shows the first-time view.
 */
export default async function Page({ searchParams }: { searchParams: Promise<{ demo?: string }> }) {
  const { demo } = await searchParams;
  const account = await accountListing();
  if (account) return <OrganizerHome seeds={[]} hideSeeds account={account} />;
  return <OrganizerHome seeds={seedSummaries()} hideSeeds={demo === 'empty'} />;
}
