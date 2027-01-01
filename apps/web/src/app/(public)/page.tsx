import type { Metadata } from 'next';
import Link from 'next/link';
import { FaqList, NameStory } from '../../components/marketing/Sections';
import { LinkButton } from '../../components/ui/Button';
import { LANDING_FAQ } from '../../lib/faq';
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
  const { collected, contributors, minimum, organizer, recipient } = homeData();
  return (
    <div className="k-home">
      <section className="k-gift" aria-labelledby="hero-title">
        <div className="k-gift__copy">
          <h1 id="hero-title">The group chat was never meant to be a ledger.</h1>
          <p>
            Share one link for the gift. Keo keeps count of who has contributed, and nobody can pay
            until the person it is for has accepted.
          </p>
          <div className="k-row">
            <LinkButton href="/start">Try the practice demo</LinkButton>
            <a href="#how">See how it works</a>
          </div>
          <p className="k-muted">Pretend money. No account needed.</p>
        </div>
        <figure className="k-gift__example">
          <div className="k-gift__cloth">
            <p className="k-sewn">
              <strong className="k-num">{collected.estimates.NGN}</strong>
              <span>
                for {recipient}, from {contributors} people
              </span>
              <span className="k-muted">a made-up wedding</span>
            </p>
            <span className="k-gift__tag" aria-hidden="true">
              {recipient}
            </span>
          </div>
          <figcaption>
            <strong>Many strips, one cloth.</strong> Each of the {contributors} people who
            contributed to this wedding has a strip. The coral one could be yours. The gold thread
            leads to {recipient}, who receives the money.
            <p>
              The naira total is an estimate based on {collected.exact} at a fixed practice rate.
            </p>
          </figcaption>
        </figure>
      </section>

      <section id="how" className="k-gift-steps" aria-labelledby="how-title">
        <h2 id="how-title" tabIndex={-1}>
          One gift, three people.
        </h2>
        <ol role="list">
          <li>
            <div className="k-gift-steps__scene" aria-hidden="true">
              <p className="k-gift-steps__chat">
                <strong>{organizer}</strong>
                <b>{recipient}’s wedding</b>
                We are collecting together for {recipient}. {minimum.estimates.NGN} or more.
                <span>keo.example/c/nafiu</span>
              </p>
            </div>
            <h3>{organizer} organizes</h3>
            <p>
              {organizer} says what the gift is for and names {recipient} to receive it. Once{' '}
              {recipient} accepts and {organizer} opens the collection, the whole group gets the
              same link.
            </p>
          </li>
          <li>
            <div className="k-gift-steps__scene" aria-hidden="true">
              <div className="k-gift-steps__strip" />
              <p className="k-sewn">
                <strong className="k-num">{minimum.estimates.NGN}</strong>from you
              </p>
            </div>
            <h3>You contribute</h3>
            <p>
              Open the link, add your name and pay. Keo matches payments sent to your personal
              contribution address to your name, so nobody needs a screenshot.
            </p>
          </li>
          <li>
            <div className="k-gift-steps__scene" aria-hidden="true">
              <span className="k-gift__tag">{recipient}</span>
            </div>
            <h3>{recipient} receives</h3>
            <p>
              {recipient} accepted before anyone could pay. Once the collection is open, nobody can
              change who receives the money, not even {organizer}.
            </p>
          </li>
        </ol>
      </section>

      <section className="k-gift-rules k-on-brand" aria-labelledby="rules-title">
        <h2 id="rules-title">Whoever sends it, it goes to {recipient}.</h2>
        <dl>
          <div>
            <dt>Before the closing date</dt>
            <dd>Only {organizer} can send the first payout.</dd>
          </div>
          <div>
            <dt>
              After a successful payout of more than zero, or once the closing date has passed
            </dt>
            <dd>Anyone can send what is waiting, so nobody has to wait for {organizer}.</dd>
          </div>
          <div>
            <dt>Every time</dt>
            <dd>It goes to {recipient}. Nobody gets to choose a different destination.</dd>
          </div>
        </dl>
      </section>

      <NameStory />

      <section id="questions" className="k-gift-questions" aria-labelledby="faq-title">
        <div>
          <h2 id="faq-title">Good questions</h2>
          <p>
            <Link href="/faq">See all questions</Link>
          </p>
          <p>
            <Link href="/evidence">Recorded Testnet transactions</Link>
          </p>
        </div>
        <FaqList items={LANDING_FAQ} />
      </section>

      <section className="k-gift-practice" aria-labelledby="practice-title">
        <div>
          <h2 id="practice-title">Try it with a birthday.</h2>
          <p>
            Amaka is turning 60. Set up the collection, accept as Amaka, contribute as a friend and
            send the gift. It’s all pretend.
          </p>
          <LinkButton href="/start">Try the practice demo</LinkButton>
        </div>
      </section>
    </div>
  );
}
