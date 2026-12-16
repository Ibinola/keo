import type { Metadata } from 'next';
import { PageHeader } from '../../../components/shell/AppShell';
import { PlaceholderBlock, PreviewNotice } from '../../../components/shell/PreviewPage';

export const metadata: Metadata = { title: 'Profile' };

export default function Page() {
  return (
    <>
      <PageHeader title="Profile" description="Your name, display currency and passkeys." />
      <div className="k-stack">
        <PreviewNotice />
        <PlaceholderBlock title="Not signed in">
          Profile settings arrive with sign-in in a later build.
        </PlaceholderBlock>
      </div>
    </>
  );
}
