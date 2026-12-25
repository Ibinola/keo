import type { Metadata } from 'next';
import Link from 'next/link';
import { PracticeStart } from '../../../components/practice/PracticeStart';
import { LinkButton } from '../../../components/ui/Button';
import { SourceLabel } from '../../../components/ui/SourceLabel';

export const metadata: Metadata = {
  title: 'Start here',
  description:
    'Three ways to look at Keo: try the interactive app, explore recorded Testnet transactions, or read what is real in this demo.',
};

const MORE = [
  { href: '/c/demo-wedding', label: 'Pay into a wedding that is already running' },
  { href: '/demo', label: 'See one collection as four different people' },
  { href: '/home', label: 'Look around the organizer’s app' },
] as const;

/** Entry point for judges and reviewers. `npm run demo` opens here. */
export default function Start() {
  return (
    <div className="k-mk-page">
      <section className="k-mk-hero" aria-labelledby="start-title">
        <div className="k-container">
          <h1 id="start-title">Collect together. Only the person who accepted gets paid.</h1>
          <p>
            Keo is for groups who collect money for someone, such as a wedding or a burial. The
            recipient accepts first, and a Stellar contract then makes sure nobody else can be paid.
          </p>
        </div>
      </section>
      <div className="k-container k-start">
        <section className="k-start__main k-on-brand" aria-labelledby="try-title">
          <SourceLabel source="simulated" />
          <h2 id="try-title">Run your own collection</h2>
          <p>
            Set it up, accept as the recipient, pay in as a contributor, watch the balance change
            and send the payout. You play every person and can switch or start over at any time.
          </p>
          <PracticeStart />
          <p>
            It takes a few minutes and needs no account, wallet or money. Everything stays in this
            browser: no transaction is made.
          </p>
          <p className="k-start__or" id="try-list">
            Other things to try:
          </p>
          <ul className="k-start__links" aria-labelledby="try-list">
            {MORE.map((t) => (
              <li key={t.href}>
                <Link href={t.href}>{t.label}</Link>
              </li>
            ))}
          </ul>
        </section>
        <section className="k-start__side" aria-labelledby="evidence-title">
          <SourceLabel source="recorded" />
          <h2 id="evidence-title">Explore verified Testnet transactions</h2>
          <p>
            Separate evidence: eight transactions made on Stellar Testnet in earlier tests. They
            show the same steps really working. Your run does not create them.
          </p>
          <LinkButton href="/evidence" variant="outline">
            Explore the transactions
          </LinkButton>
        </section>
        <section className="k-start__side" aria-labelledby="about-title">
          <h2 id="about-title">About this demo</h2>
          <p>
            What is real, what is simulated, what is not built yet, and how AI coding tools were
            used to make it.
          </p>
          <LinkButton href="/about-demo" variant="outline">
            Read about this demo
          </LinkButton>
        </section>
      </div>
    </div>
  );
}
