import type { Metadata } from 'next';
import { ArrowRight } from 'lucide-react';
import { TypeSelector } from '../../../components/marketing/HomeInteractive';
import {
  FinalCta,
  HowSteps,
  RecipientProtection,
  SectionHead,
} from '../../../components/marketing/Sections';
import { LinkButton } from '../../../components/ui/Button';
import { homeData } from '../../../lib/home';

export const metadata: Metadata = {
  title: 'How it works',
  description:
    'How a Keo collection works: agree the recipient, share one link, track contributions and send the money only to the agreed person.',
};

export default function HowItWorks() {
  const data = homeData();
  return (
    <div className="k-mk-page">
      <section className="k-mk-hero" aria-labelledby="hiw-title">
        <div className="k-container">
          <p className="k-mk-eyebrow">How it works</p>
          <h1 id="hiw-title">From the first message to the moment the money arrives.</h1>
          <p>
            A walk through one collection: {data.organizer} collecting for {data.recipient}&apos;s
            wedding with a group of {data.expected} at home and abroad.
          </p>
          <div className="k-row" style={{ marginTop: 'var(--space-6)' }}>
            <LinkButton href="/demo" iconEnd={ArrowRight}>
              Try the demo
            </LinkButton>
          </div>
        </div>
      </section>

      <section className="k-mk-section k-mk-section--white" aria-labelledby="steps-title">
        <div className="k-container">
          <SectionHead
            id="steps-title"
            eyebrow="The journey"
            title="Three steps, in more detail."
          />
          <HowSteps data={data} detail />
        </div>
      </section>

      <section className="k-mk-section" aria-labelledby="types-title">
        <div className="k-container k-mk-split">
          <SectionHead
            id="types-title"
            eyebrow="Choosing a type"
            title="Fixed, Minimum or Flexible."
            lead="The organizer picks one when creating the collection. It is locked once the recipient has accepted and the collection opens."
          />
          <TypeSelector data={data} />
        </div>
      </section>

      <section className="k-mk-section k-mk-section--mint" aria-labelledby="protect-title">
        <div className="k-container">
          <SectionHead
            id="protect-title"
            eyebrow="Recipient protection"
            title="Agreed first, locked after."
          />
          <RecipientProtection data={data} />
        </div>
      </section>

      <section className="k-mk-section k-mk-section--white" aria-labelledby="facts-title">
        <div className="k-container">
          <SectionHead
            id="facts-title"
            eyebrow="Good to know"
            title="What Keo shows, and what it does not do."
          />
          <div className="k-mk-facts">
            <article className="k-mk-fact">
              <h3>Who sees what</h3>
              <ul>
                <li>The organizer sees every member&apos;s amount and status.</li>
                <li>Each contributor sees their own payments and receipt.</li>
                <li>The recipient sees who joined and the totals.</li>
                <li>Anyone with the link sees totals only.</li>
              </ul>
              <p>
                Payments are recorded on the Stellar network, where records can be read publicly.
                Keo keeps names and personal details off it but does not claim anonymity.
              </p>
            </article>
            <article className="k-mk-fact">
              <h3>When a payment does not match</h3>
              <p>
                Keo guides people to the right amount, but a transfer made outside the app can
                arrive as a different amount. Keo cannot refuse or reverse it. It records the
                payment and labels it, for example as below the minimum or more than asked, and
                counts it in the total that goes to the recipient.
              </p>
            </article>
            <article className="k-mk-fact">
              <h3>Money and currencies</h3>
              <p>
                Collections settle in USDC, a digital dollar; this version uses test USDC with no
                value. Naira, pounds, dollars and euros are estimates at a fixed example rate. Keo
                does not process bank transfers, exchange money or pay out naira.
              </p>
            </article>
            <article className="k-mk-fact">
              <h3>What works today</h3>
              <ul>
                <li>The collection contracts run on the Stellar test network.</li>
                <li>
                  This site&apos;s demo shows the screens with made-up data; its actions are
                  simulated.
                </li>
                <li>Signing in, creating, joining and paying are still being built.</li>
              </ul>
            </article>
          </div>
        </div>
      </section>

      <FinalCta />
    </div>
  );
}
