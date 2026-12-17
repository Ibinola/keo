import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Landing } from '../../../../components/contribute/Journey';
import { CODE_RE, LinkShell } from '../../../../components/shell/LinkShell';

export const metadata: Metadata = { title: 'Collection (demo)', robots: { index: false } };

/** Contribution link: shows only totals to a visitor; personal details appear after joining. */
export default async function ContributionLink({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!CODE_RE.test(code)) notFound();
  return (
    <LinkShell>
      <Landing code={code} />
    </LinkShell>
  );
}
