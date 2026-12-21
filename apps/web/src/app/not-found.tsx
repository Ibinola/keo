import { KeoSymbol } from '../components/brand/Logo';
import { LinkButton } from '../components/ui/Button';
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
        headingLevel="h1"
        action={<LinkButton href="/">Go to the Keo home page</LinkButton>}
      >
        The link may be mistyped, or the collection may no longer exist.
      </StatePanel>
    </main>
  );
}
