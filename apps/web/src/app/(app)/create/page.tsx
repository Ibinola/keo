import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PageHeader } from '../../../components/shell/AppShell';
import { CreateFlow } from '../../../components/organizer/CreateFlow';
import { LoadingCard } from '../../../components/ui/States';

export const metadata: Metadata = { title: 'Create a collection' };

export default function Page() {
  return (
    <>
      <PageHeader
        title="Create a collection"
        description="Four short steps. You can save a draft and come back."
      />
      <Suspense fallback={<LoadingCard label="Opening the form" />}>
        <CreateFlow />
      </Suspense>
    </>
  );
}
