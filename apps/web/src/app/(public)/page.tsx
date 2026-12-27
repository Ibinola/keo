import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import {
  ChatCompare,
  FaqList,
  FinalCta,
  HowSteps,
  NameStory,
  SectionHead,
  UseCases,
} from '../../components/marketing/Sections';
import { LinkButton } from '../../components/ui/Button';
import { FAQ } from '../../lib/faq';
import { homeData } from '../../lib/home';
import { SHARE_CARD, SHARE_IMAGE } from '../../lib/share-card';

export const metadata: Metadata = {
  title: { absolute: 'Keo: giving together' },
  description:
    'Keo helps a group collect money for someone: one link, one total everyone can see, and a payout only the recipient can receive. Test version on the Stellar test network.',
  openGraph: {
    type: 'website',
    siteName: 'Keo',
    title: SHARE_CARD.title,
    description:
      'One link, one total everyone can see, and a payout only the recipient can receive. Test version, no real money.',
    images: [SHARE_IMAGE],
  },
};

export default function Home() {
  const data = homeData();
  return (
    <div className="k-home">
      <section className="k-hero" aria-labelledby="hero-title">
        <div className="k-container">
          <div className="k-hero__copy">
            <h1 id="hero-title" className="k-hero__title">
              The group chat was never meant to be a ledger.
            </h1>
            <div className="k-hero__side">
              <p>
                When a group collects for someone, one person holds the money, keeps the list and
                does the chasing. Everyone else has to take their word for it.
              </p>
              <p>
                <strong>
                  Keo gives the whole group one link and one running total, and the money can only
                  go to the person it is for.
                </strong>
              </p>
              <div className="k-row k-hero__actions">
                <LinkButton href="/start" iconEnd={ArrowRight}>
                  Try the demo
                </LinkButton>
                <Link href="/how-it-works" className="k-hero__more">
                  How it works
                </Link>
              </div>
              <p className="k-hero__fine">
                No account needed. You can also check{' '}
                <Link href="/evidence">recorded Testnet transactions</Link>.
              </p>
            </div>
          </div>
          <ChatCompare data={data} />
        </div>
      </section>

      <section className="k-mk-section k-mk-section--white" aria-labelledby="how-title">
        <div className="k-container">
          <SectionHead id="how-title" title="How a collection works" />
          <HowSteps data={data} />
        </div>
      </section>

      <NameStory />

      <section className="k-mk-section" aria-labelledby="uses-title">
        <div className="k-container">
          <SectionHead id="uses-title" title="Whenever a group comes together for someone" />
          <UseCases />
        </div>
      </section>

      <section className="k-mk-section k-mk-section--white" aria-labelledby="faq-title">
        <div className="k-container k-mk-split">
          <SectionHead
            id="faq-title"
            title="Good to know"
            lead={<Link href="/faq">See all questions</Link>}
          />
          <FaqList items={FAQ.filter((f) => f.home)} />
        </div>
      </section>

      <FinalCta />
    </div>
  );
}
