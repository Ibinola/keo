import type { Metadata } from 'next';
import { connection } from 'next/server';
import { CreateFlow } from '../../../components/organizer/CreateFlow';

export const metadata: Metadata = { title: 'Create a collection' };

export default async function Page() {
  // Resolve the URL before rendering. A streamed fallback can remain visible
  // while Safari defers animation frames. CreateFlow already handles loading drafts.
  await connection();
  return <CreateFlow />;
}
