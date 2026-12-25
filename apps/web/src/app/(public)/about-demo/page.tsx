import type { Metadata } from 'next';
import Link from 'next/link';
import { SectionHead } from '../../../components/marketing/Sections';
import { LinkButton } from '../../../components/ui/Button';
import { ContractLink } from '../../../components/ui/Proof';
import { SourceLabel } from '../../../components/ui/SourceLabel';
import { REALITY } from '../../../lib/about';
import { RECORDED_FACTORY } from '../../../lib/replay';

export const metadata: Metadata = {
  title: 'About this demo',
  description:
    'What is real, simulated, recorded or not built in the Keo demo, its limits, and how it was built.',
};

export default function AboutDemo() {
  return (
    <div className="k-mk-page">
      <section className="k-mk-hero" aria-labelledby="about-title">
        <div className="k-container">
          <h1 id="about-title">What is real in this demo, and what is not.</h1>
          <p>
            Keo is an early test version built for the Stellar Hacks: Full Orbit hackathon. No real
            money moves anywhere in it. Each part carries one of the labels below.
          </p>
        </div>
      </section>

      <section className="k-mk-section k-mk-section--white" aria-labelledby="real-title">
        <div className="k-container">
          <SectionHead id="real-title" title="What is real" />
          <ul className="k-reality">
            {REALITY.map((r) => (
              <li key={r.what}>
                <h3>{r.what}</h3>
                <SourceLabel source={r.source} />
                <p>{r.detail}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="k-mk-section" aria-labelledby="limits-title">
        <div className="k-container">
          <SectionHead id="limits-title" title="Good to know before you judge it." />
          <div className="k-mk-facts">
            <article className="k-mk-fact">
              <h3>Why the demo cannot send transactions</h3>
              <p>
                Keo pays network fees from its own sponsor account, which needs a secret key. The
                demo command starts without any keys, so anyone can run it safely. Screens that need
                the network say they are not available.
              </p>
            </article>
            <article className="k-mk-fact">
              <h3>What the contract enforces</h3>
              <p>
                The recipient is fixed when a collection opens and payouts have no destination to
                choose. The amount each person should pay is a rule in the app only: the contract
                cannot refuse a transfer of a different size.
              </p>
            </article>
            <article className="k-mk-fact">
              <h3>What acceptance proves</h3>
              <p>
                It proves that a particular wallet agreed to the terms. It does not prove who is
                holding it. The organizer confirms a short code with the recipient directly.
              </p>
            </article>
            <article className="k-mk-fact">
              <h3>How Keo was built</h3>
              <p>
                One maintainer set the direction. The AI coding tools Claude Code and Codex wrote
                the code, tests, documents and design. Codex prepared the recorded replay. Names and
                stories in the simulated parts are invented.
              </p>
            </article>
          </div>
        </div>
      </section>

      <section className="k-mk-section k-mk-section--mint" aria-labelledby="next-title">
        <div className="k-container">
          <SectionHead
            id="next-title"
            title="See the evidence"
            lead={
              <>
                Keo’s factory contract on the test network is <ContractLink id={RECORDED_FACTORY} />
                . Full references are in the repository’s{' '}
                <a href="https://github.com/Ibinola/keo#readme" rel="noopener">
                  README
                </a>
                .
              </>
            }
          />
          <div className="k-row">
            <LinkButton href="/evidence">Explore the transactions</LinkButton>
            <Link href="/start">Back to the start page</Link>
          </div>
        </div>
      </section>
    </div>
  );
}
