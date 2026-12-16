import Link from 'next/link';
import { ArrowRight, Palette } from 'lucide-react';
import { KeoSymbol } from '../../components/brand/Logo';
import { LinkButton } from '../../components/ui/Button';
import { designPreviewEnabled } from '../../lib/flags';

export const dynamic = 'force-dynamic';

// Branded entry shell. The full marketing homepage is Prompt 13B.
export default function Home() {
  const preview = designPreviewEnabled();
  return (
    <div className="k-container k-container--default k-entry">
      <div className="k-entry__mark">
        <KeoSymbol height={56} title={null} />
      </div>
      <h1 className="k-entry__title">Giving together, made simple.</h1>
      <p className="k-entry__lead">
        Collect contributions, track payments and send the money to the right person.
      </p>
      <div className="k-row k-entry__actions">
        <LinkButton href="/create" iconEnd={ArrowRight}>
          Create a collection
        </LinkButton>
        <LinkButton href="/how-it-works" variant="outline">
          How it works
        </LinkButton>
      </div>
      <p className="k-entry__note">
        This is an early test build. Creating, joining and paying are not available yet; the pages
        behind these links are previews.
      </p>
      {preview && (
        <Link href="/design" className="k-entry__preview">
          <Palette aria-hidden size={20} />
          <span>
            <strong>Design preview (internal)</strong>
            <span className="k-muted k-small"> Brand, components and navigation for review</span>
          </span>
          <ArrowRight aria-hidden size={18} />
        </Link>
      )}
    </div>
  );
}
