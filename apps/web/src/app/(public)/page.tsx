import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import {
  ChatCompare,
  CurrencyCompare,
  HeroDemo,
  TypeSelector,
} from '../../components/marketing/HomeInteractive';
import {
  FaqList,
  FinalCta,
  HowSteps,
  RecipientProtection,
  SectionHead,
  UseCases,
} from '../../components/marketing/Sections';
import { LinkButton } from '../../components/ui/Button';
import { FAQ } from '../../lib/faq';
import { homeData } from '../../lib/home';

export const metadata: Metadata = {
  title: { absolute: 'Keo: giving together' },
  description:
    'Collect together for a group gift. Share one link, see contributions come in, and pay out only to the recipient who accepted. Test version on the Stellar test network.',
  openGraph: {
    title: 'Keo: giving together',
    description:
      'Collect together. Only the person who accepted gets paid. Test version, no real money.',
    type: 'website',
  },
};

export default function Home() {
  const data = homeData();
  return (
    <div className="k-home">
      <section className="k-hero" aria-labelledby="hero-title">
        <div className="k-container k-hero__grid">
          <div className="k-hero__copy">
            <p className="k-mk-eyebrow">Giving together.</p>
            <h1 id="hero-title" className="k-hero__title">
              Collect together.{' '}
              <span className="k-hero__title-line">
                Only the person who accepted <span className="k-mark">gets paid.</span>
              </span>
            </h1>
            <p className="k-hero__lead">
              Create a group collection, share one link and see contributions come in. The recipient
              accepts before it opens, and the payout can go to nobody else.
            </p>
            <div className="k-row k-hero__actions">
              <LinkButton href="/start" iconEnd={ArrowRight}>
                Try the demo
              </LinkButton>
              <LinkButton href="/create" variant="outline">
                Start a collection
              </LinkButton>
            </div>
            <p className="k-hero__fine">
              No account needed. Until you sign in, everything is simulated in your browser.
              Recorded test network payments are <Link href="/evidence">shown separately</Link>.
            </p>
          </div>
          <HeroDemo data={data} />
        </div>
      </section>

      <section className="k-mk-section" aria-labelledby="problem-title">
        <div className="k-container k-mk-split">
          <SectionHead
            id="problem-title"
            title="The group chat was never meant to be a ledger."
            lead="Someone collects into their own account, keeps a list by hand and chases people in front of everyone. Switch the view to see the same questions answered."
          />
          <ChatCompare data={data} />
        </div>
      </section>

      <section className="k-mk-section k-mk-section--white" aria-labelledby="how-title">
        <div className="k-container">
          <SectionHead
            id="how-title"
            title="Three steps, and the money only has one place to go."
          />
          <HowSteps data={data} />
          <p className="k-mk-more">
            <Link href="/how-it-works">
              More on how it works <ArrowRight aria-hidden size={16} />
            </Link>
          </p>
        </div>
      </section>

      <section className="k-mk-section" aria-labelledby="types-title">
        <div className="k-container k-mk-split">
          <SectionHead
            id="types-title"
            title="Ask in the way that suits the occasion."
            lead="Choose once when you create the collection. The rule is locked when it opens, so nobody changes it halfway."
          />
          <TypeSelector data={data} />
        </div>
      </section>

      <section className="k-mk-section k-mk-section--mint" aria-labelledby="protect-title">
        <div className="k-container">
          <SectionHead
            id="protect-title"
            title={`Collected for ${data.recipient}. Sent to ${data.recipient}.`}
            lead="The person the money is for is agreed before anyone pays, and the collection can only ever pay them."
          />
          <RecipientProtection data={data} />
        </div>
      </section>

      <section className="k-mk-section k-mk-section--white" aria-labelledby="fx-title">
        <div className="k-container k-mk-split">
          <SectionHead
            id="fx-title"
            title="Your group can see one shared collection, wherever they are."
            lead={
              <>
                People contributing from Nigeria or abroad see the same collection total and agreed
                contribution. Keo collects test USDC. The naira and other currency figures on this
                page are illustrative, at fixed example rates. A collection in your account shows
                estimates at a daily rate, with its date and source. Neither is a bank or cash
                payment.
              </>
            }
          />
          <CurrencyCompare data={data} />
        </div>
      </section>

      <section className="k-mk-section" aria-labelledby="uses-title">
        <div className="k-container">
          <SectionHead id="uses-title" title="Whenever a group comes together for someone." />
          <UseCases />
        </div>
      </section>

      <section className="k-mk-section k-mk-section--white" aria-labelledby="faq-title">
        <div className="k-container k-mk-split k-mk-split--faq">
          <SectionHead
            id="faq-title"
            title="Good to know."
            lead={
              <>
                Plain answers about money, privacy and this test version.{' '}
                <Link href="/faq">See all questions</Link>.
              </>
            }
          />
          <FaqList items={FAQ.filter((f) => f.home)} />
        </div>
      </section>

      <section className="k-origin" aria-labelledby="origin-title">
        <div className="k-container">
          <p className="k-mk-eyebrow">Why Keo? · Say KEH-oh</p>
          <h2 id="origin-title">Three languages. One shared idea.</h2>
          <p>Our name brings together three Nigerian words for gift.</p>
          <dl>
            <div>
              <dt lang="ha">Kyauta</dt>
              <dd>Hausa</dd>
            </div>
            <div>
              <dt lang="yo">Ẹ̀bùn</dt>
              <dd>Yorùbá</dd>
            </div>
            <div>
              <dt lang="ig">Onyinye</dt>
              <dd>Igbo</dd>
            </div>
          </dl>
          <strong>Giving together.</strong>
        </div>
      </section>
      <FinalCta />
    </div>
  );
}
