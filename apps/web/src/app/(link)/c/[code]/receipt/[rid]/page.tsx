import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ReceiptView } from '../../../../../../components/contribute/Journey';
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
  return (
    <LinkShell>
      <ReceiptView code={code} id={rid} as={as === 'organizer' ? 'organizer' : 'contributor'} />
    </LinkShell>
  );
}
