import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { RecipientInvite } from '../../../../components/contribute/Recipient';

export const metadata: Metadata = {
  title: 'Recipient invitation (demo)',
  robots: { index: false, follow: false },
};

/**
 * Recipient's private invitation. The demonstration link carries no secret: it only names a
 * collection saved in this browser. A real invitation is a single-use secret token, never stored.
 */
export default async function Invite({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!/^demo-[a-z0-9]{6,24}-\d{1,3}$/.test(code)) notFound();
  return (
    <div className="k-container k-container--narrow" style={{ paddingBlock: 'var(--space-8)' }}>
      <RecipientInvite code={code} />
    </div>
  );
}
