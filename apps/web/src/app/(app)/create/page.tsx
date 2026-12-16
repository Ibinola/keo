import type { Metadata } from 'next';
import { PageHeader } from '../../../components/shell/AppShell';
import { PlaceholderBlock, PreviewNotice } from '../../../components/shell/PreviewPage';

export const metadata: Metadata = { title: 'Create a collection' };

export default function Page() {
  return (
    <>
      <PageHeader
        title="Create a collection"
        description="Choose a type, set the amount and invite the person receiving the money."
      />
      <div className="k-stack">
        <PreviewNotice />
        <PlaceholderBlock title="Creation is not available yet">
          The create flow arrives in a later build. The type and amount controls are previewed on
          the design page.
        </PlaceholderBlock>
      </div>
    </>
  );
}
