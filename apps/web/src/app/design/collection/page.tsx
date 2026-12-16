import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { Role } from '@keo/shared';
import { CollectionOverview } from '../../../components/compositions/CollectionOverview';
import { AppShell } from '../../../components/shell/AppShell';
import { TestnetBanner } from '../../../components/ui/Keo';
import { DEMO_LINK_CODE, weddingDemo } from '../../../lib/demo';
import { designPreviewEnabled } from '../../../lib/flags';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Collection overview (design preview)',
  robots: { index: false, follow: false },
};

const ROLES: readonly Role[] = ['organizer', 'contributor', 'recipient', 'public'];

/**
 * Full-page version of the composition at the real viewport width, for responsive review.
 * /design/collection?role=organizer|contributor|recipient|public. Synthetic data only.
 */
export default async function CollectionPreview({
  searchParams,
}: {
  searchParams: Promise<{ role?: string }>;
}) {
  if (!designPreviewEnabled()) notFound();
  const { role } = await searchParams;
  const r = ROLES.find((x) => x === role) ?? 'organizer';
  return (
    <AppShell pathname="/collections/demo" banner={<TestnetBanner />}>
      <CollectionOverview
        data={weddingDemo()}
        role={r}
        shareUrl={`https://keo.example/c/${DEMO_LINK_CODE}`}
      />
    </AppShell>
  );
}
