import Link from 'next/link';
import { KeoSymbol } from '../components/brand/Logo';
import { StatePanel } from '../components/ui/States';

export default function NotFound() {
  return (
    <main
      id="main"
      className="k-container k-container--narrow"
      style={{ paddingBlock: 'var(--space-16)' }}
    >
      <div style={{ display: 'grid', justifyItems: 'center' }}>
        <KeoSymbol height={40} title={null} />
      </div>
      <StatePanel
        kind="empty"
        title="We could not find that page"
        headingLevel="h2"
        action={<Link href="/">Go to the Keo home page</Link>}
      >
        The link may be mistyped, or the collection may no longer exist.
      </StatePanel>
    </main>
  );
}
