import type { Metadata } from 'next';
import { PageHeader } from '../../../components/shell/AppShell';
import { PlaceholderBlock, PreviewNotice } from '../../../components/shell/PreviewPage';

export const metadata: Metadata = { title: 'Collections' };

export default function Page() {
  return (
    <>
      <PageHeader
        title="Collections"
        description="Every collection you organize, contribute to or receive."
      />
      <div className="k-stack">
        <PreviewNotice />
        <PlaceholderBlock title="No collections yet">
          Collections appear here once creating and joining are available.
        </PlaceholderBlock>
      </div>
    </>
  );
}
