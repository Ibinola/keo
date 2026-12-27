import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ReceiptView } from '../../../../../../components/contribute/Journey';
import { PracticeGuideFor } from '../../../../../../components/practice/PracticeGuide';
import { CODE_RE, LinkShell } from '../../../../../../components/shell/LinkShell';

export const metadata: Metadata = { title: 'Receipt (demo)', robots: { index: false } };

export default async function Receipt({
  params,
  searchParams,
}: {
  params: Promise<{ code: string; rid: string }>;
  searchParams: Promise<{ as?: string }>;
}) {
  const { code, rid } = await params;
  const { as } = await searchParams;
  if (!CODE_RE.test(code) || !/^r[a-z0-9]{6,12}$/.test(rid)) notFound();
  const who = as === 'organizer' ? 'organizer' : 'contributor';
  return (
    <LinkShell>
      <PracticeGuideFor code={code} as={who} />
      <ReceiptView code={code} id={rid} as={who} />
    </LinkShell>
  );
}
