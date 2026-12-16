import type { Metadata } from 'next';
import { PageHeader } from '../../../components/shell/AppShell';
import { PlaceholderBlock, PreviewNotice } from '../../../components/shell/PreviewPage';

export const metadata: Metadata = { title: 'Activity' };

export default function Page() {
  return (
    <>
      <PageHeader
        title="Activity"
        description="Payments, releases and receipts across your collections."
      />
      <div className="k-stack">
        <PreviewNotice />
        <PlaceholderBlock title="No activity yet">
          Payments and releases will appear here with plain-language status and receipts.
        </PlaceholderBlock>
      </div>
    </>
  );
}
