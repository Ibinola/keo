import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PayFlow } from '../../../../../components/contribute/Journey';
import { PracticeGuideFor } from '../../../../../components/practice/PracticeGuide';
import { CODE_RE, LinkShell } from '../../../../../components/shell/LinkShell';

export const metadata: Metadata = { title: 'Contribute (demo)', robots: { index: false } };

export default async function Pay({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!CODE_RE.test(code)) notFound();
  return (
    <LinkShell>
      <PracticeGuideFor code={code} />
      <PayFlow code={code} home={`/c/${code}`} />
    </LinkShell>
  );
}
