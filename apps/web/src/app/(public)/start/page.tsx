import type { Metadata } from 'next';
import Link from 'next/link';
import { PracticeStart } from '../../../components/practice/PracticeStart';
import { LinkButton } from '../../../components/ui/Button';
import { SourceLabel } from '../../../components/ui/SourceLabel';

export const metadata: Metadata = {
  title: 'Try the demo',
  description:
    'Run a birthday collection from start to finish. You play the organizer, the recipient and the friends who pay in. Simulated in your browser, no account needed.',
};

const MORE = [
  {
    href: '/c/demo-wedding',
    label: 'Pay into a wedding that is already running',
    note: 'What someone sees when they open the link in their group chat.',
  },
  {
    href: '/demo',
    label: 'See one collection as four different people',
    note: 'The organizer, a contributor, the recipient and a visitor.',
  },
  {
    href: '/home',
    label: 'Look around the organizer’s app',
    note: 'Dorcas’s collections, with made-up examples.',
  },
  {
    href: '/about-demo',
    label: 'About this demo',
    note: 'What is real, what is not built, and how AI tools were used.',
  },
] as const;

/** Entry point for judges and reviewers. `npm run demo` opens here. */
export default function Start() {
  return (
    <div className="k-mk-page">
      <section className="k-start" aria-labelledby="start-title">
        <div className="k-start__cover" aria-hidden="true" />
        <h1 id="start-title">Try it with Amaka’s birthday</h1>
        <p className="k-start__intro">
          Amaka is turning 60, and a group chat wants to give one gift together. You play everyone
          in turn.
        </p>
        <PracticeStart />
        <p className="k-start__terms">
          <SourceLabel source="simulated" /> No account, wallet or money needed. No transaction is
          made. This practice and its links work only in this browser.
        </p>
      </section>
      <section className="k-mk-section k-mk-section--white" aria-labelledby="evidence-title">
        <div className="k-container k-start__evidence">
          <div>
            <SourceLabel source="recorded" />
            <h2 id="evidence-title">The same steps on the real test network</h2>
            <p>
              Eight transactions from earlier tests on Stellar Testnet, each linked to a public
              explorer. Your run does not create them.
            </p>
          </div>
          <LinkButton href="/evidence" variant="secondary">
            Explore the transactions
          </LinkButton>
        </div>
      </section>
      <section className="k-mk-section" aria-labelledby="more-title">
        <div className="k-container">
          <h2 id="more-title" className="k-start__more-title">
            More to look at
          </h2>
          <ul className="k-start__more">
            {MORE.map((m) => (
              <li key={m.href}>
                <Link href={m.href}>{m.label}</Link>
                <span>{m.note}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
