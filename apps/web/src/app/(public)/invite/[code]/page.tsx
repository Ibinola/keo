import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { LinkButton } from '../../../../components/ui/Button';
import { Notice } from '../../../../components/ui/Display';

export const metadata: Metadata = {
  title: 'Recipient invitation (demo)',
  robots: { index: false },
};

/**
 * Placeholder target of the demonstration invitation link. The recipient's own review and
 * acceptance screens belong to a later build (Prompt 13D); nothing here reads or accepts anything.
 */
export default async function Invite({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!/^demo-[a-z0-9]{6,24}-\d{1,3}$/.test(code)) notFound();
  return (
    <div
      className="k-container k-container--narrow k-stack"
      style={{ paddingBlock: 'var(--space-10)' }}
    >
      <h1>Recipient invitation</h1>
      <Notice tone="info" title="Demonstration link">
        This is where the person receiving the money would review the collection and accept. That
        screen is not built yet, and this link carries no secret and accepts nothing. The organizer
        can simulate acceptance from their own screen.
      </Notice>
      <div>
        <LinkButton href="/">Back to Keo</LinkButton>
      </div>
    </div>
  );
}
