import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { OrganizerContribute } from '../../../../../components/contribute/Organizer';

export const metadata: Metadata = { title: 'Make my contribution' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-z0-9]{6,24}$/.test(id) && id !== 'demo-wedding') notFound();
  return <OrganizerContribute id={id} />;
}
