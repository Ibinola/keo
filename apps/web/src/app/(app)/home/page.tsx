import type { Metadata } from 'next';
import { PageHeader } from '../../../components/shell/AppShell';
import { PlaceholderBlock, PreviewNotice } from '../../../components/shell/PreviewPage';

export const metadata: Metadata = { title: 'Home' };

export default function Page() {
  return (
    <>
      <PageHeader
        title="Home"
        description="Your collections and anything that needs you, in one place."
      />
      <div className="k-stack">
        <PreviewNotice />
        <PlaceholderBlock title="Coming in a later build">
          Collections you organize, contribute to or receive will appear here.
        </PlaceholderBlock>
      </div>
    </>
  );
}
