import type { Metadata } from 'next';
import Link from 'next/link';
import { FaqList, FinalCta } from '../../../components/marketing/Sections';
import { FAQ, FAQ_GROUPS, type FaqItem } from '../../../lib/faq';

export const metadata: Metadata = {
  title: 'Questions',
  description:
    'Plain answers about Keo: contributions, recipients, privacy, currencies, USDC, Stellar and this test version.',
};

const GROUPS = Object.keys(FAQ_GROUPS) as FaqItem['group'][];

export default function FaqPage() {
  return (
    <div className="k-mk-page">
      <section className="k-mk-hero" aria-labelledby="faq-title">
        <div className="k-container k-container--default">
          <p className="k-mk-eyebrow">Questions</p>
          <h1 id="faq-title">Frequently asked questions</h1>
          <p>
            Everyday answers first, with more detail where it helps. Something missing? The{' '}
            <Link href="/how-it-works">How it works</Link> page walks through a whole collection.
          </p>
        </div>
      </section>
      <section className="k-mk-section k-mk-section--white" aria-label="All questions">
        <div className="k-container k-container--default k-faq-groups">
          {GROUPS.map((g) => (
            <div key={g}>
              <h2 id={`group-${g}`}>{FAQ_GROUPS[g]}</h2>
              <FaqList items={FAQ.filter((f) => f.group === g)} />
            </div>
          ))}
        </div>
      </section>
      <FinalCta />
    </div>
  );
}
