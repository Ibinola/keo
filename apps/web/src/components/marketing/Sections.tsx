// Server-rendered homepage and How it works sections. Visuals are small, real UI fragments built
// from the design system, not illustrations. Figures come from lib/home.ts (synthetic fixture).
import type { ReactNode } from 'react';
import { ArrowRight, Check, Lock, MessageCircle, X } from 'lucide-react';
import { contributedText } from '@keo/shared';
import type { HomeData } from '../../lib/home';
import { FAQ, type FaqItem } from '../../lib/faq';
import { KeoSymbol } from '../brand/Logo';
import { LinkButton } from '../ui/Button';
import { Avatar, StatusBadge } from '../ui/Display';
import { DemoLabel, Disclosure } from '../ui/Keo';

export function SectionHead({
  title,
  lead,
  id,
}: {
  title: ReactNode;
  lead?: ReactNode;
  id: string;
}) {
  return (
    <div className="k-mk-head">
      <h2 id={id} className="k-mk-title">
        {title}
      </h2>
      {lead && <p className="k-mk-lead">{lead}</p>}
    </div>
  );
}

/**
 * What the group asks in its chat, beside what the organizer reads in Keo. One list of questions
 * and answers: two columns on a wide screen, each answer under its question on a phone.
 */
export function ChatCompare({ data }: { data: HomeData }) {
  const { organizer: o, recipient: r } = data;
  const paid = data.tracked.find((t) => t.name === 'Benard');
  const left = data.tracked.filter((t) => t.tone !== 'success');
  const rows: { name: string; text: string; answer: ReactNode }[] = [
    {
      name: o,
      text: 'Has everyone paid?',
      answer: (
        <>
          Not yet. <strong className="k-num">{contributedText(data.contributors)}</strong> and{' '}
          <span className="k-num">{data.meeting}</span> reached the minimum.
        </>
      ),
    },
    {
      name: 'Benard',
      text: 'I sent mine yesterday.',
      answer: paid && (
        <span className="k-compare__person">
          {paid.name} <StatusBadge tone={paid.tone}>{paid.status}</StatusBadge>
        </span>
      ),
    },
    {
      name: 'Assad',
      text: 'Who is still outstanding?',
      answer: left.map((t) => (
        <span key={t.name} className="k-compare__person">
          {t.name} <StatusBadge tone={t.tone}>{t.status}</StatusBadge>
        </span>
      )),
    },
    {
      name: 'Yusuf',
      text: 'How much have we collected?',
      answer: (
        <>
          <strong className="k-num">{data.collected.estimates.NGN}</strong>, estimated from{' '}
          <span className="k-num">{data.collected.exact}</span>.
        </>
      ),
    },
  ];
  return (
    <figure className="k-compare">
      <div className="k-compare__board">
        <div className="k-compare__pair k-compare__heads">
          <p>
            <MessageCircle aria-hidden size={18} /> In the group chat
          </p>
          <p>
            <KeoSymbol height={18} title={null} /> In Keo, as {o} sees it
          </p>
        </div>
        <dl>
          {rows.map((m) => (
            <div key={m.text} className="k-compare__pair">
              <dt className={`k-compare__ask${m.name === o ? ' k-compare__ask--me' : ''}`}>
                <span className="k-compare__name">{m.name}</span>
                {m.text}
              </dt>
              <dd>{m.answer}</dd>
            </div>
          ))}
        </dl>
        <div className="k-compare__pair k-compare__feet">
          <p>Screenshots, scrolling and a list kept by hand. Nobody is sure.</p>
          <p>
            <Lock aria-hidden size={16} /> The money can only go to {r}.
          </p>
        </div>
      </div>
      <figcaption>
        <DemoLabel>Simulated · made-up data</DemoLabel> In a real collection, only the organizer
        sees who has paid what.
      </figcaption>
    </figure>
  );
}

/**
 * Three steps over one picture: two people agree, the group pays into one place, one person can
 * receive it. `detail` adds the longer How it works copy.
 */
export function HowSteps({ data, detail = false }: { data: HomeData; detail?: boolean }) {
  const { organizer: o, recipient: r } = data;
  const { NGN, GBP, USD, EUR } = data.collected.estimates;
  return (
    <ol className="k-steps">
      <li className="k-step">
        <div className="k-step__scene" aria-hidden>
          <span className="k-step__person">
            <Avatar name={o} size="sm" decorative /> <strong>{o}</strong> <span>Organizer</span>
          </span>
          <span className="k-step__person">
            <Avatar name={r} size="sm" decorative /> <strong>{r}</strong>{' '}
            <StatusBadge tone="success">Accepted</StatusBadge>
          </span>
        </div>
        <h3 className="k-step__title">
          <span aria-hidden>1. </span>Agree who it is for
        </h3>
        <p className="k-step__text">
          {o} sets up the collection and names {r}, who accepts before anyone can pay in. Ask for a
          fixed amount, a minimum, or whatever people choose to give.
        </p>
        {detail && (
          <p className="k-step__text">
            {r} accepts on their own phone, and {o} confirms a check code. That shows {r} controls
            the account that will be paid. It does not verify legal identity.
          </p>
        )}
      </li>
      <li className="k-step">
        <div className="k-step__scene k-step__scene--pot" aria-hidden>
          <span className="k-step__pot">
            <Lock size={14} /> {data.title}
          </span>
          <strong className="k-step__total k-num">{NGN}</strong>
          <span className="k-num">
            {GBP} · {USD} · {EUR}
          </span>
        </div>
        <h3 className="k-step__title">
          <span aria-hidden>2. </span>Share one link
        </h3>
        <p className="k-step__text">
          Everyone sees the same total, and each payment is matched to the right person
          automatically. Family abroad can read it in pounds, dollars or euros.
        </p>
        {detail && (
          <p className="k-step__text">
            Every member gets their own payment address, so Keo can tell which member address
            received each payment without anyone posting a screenshot.
          </p>
        )}
      </li>
      <li className="k-step">
        <div className="k-step__scene" aria-hidden>
          <span className="k-step__person">
            <Avatar name={r} size="sm" decorative /> <strong>{r}</strong>{' '}
            <span className="k-step__ok">
              <Check size={16} /> Receives it
            </span>
          </span>
          <span className="k-step__person k-step__person--no">
            <Avatar name={o} size="sm" decorative /> <strong>{o}</strong>{' '}
            <span>
              <X size={16} /> Cannot be paid
            </span>
          </span>
        </div>
        <h3 className="k-step__title">
          <span aria-hidden>3. </span>Send it to {r}
        </h3>
        <p className="k-step__text">
          The collection itself holds the money, not {o}, and it can only ever pay {r}. A contract
          on the Stellar network enforces that, so not even Keo can change it.
        </p>
        {detail && (
          <p className="k-step__text">
            Payments that arrive later stay in the collection and can be sent on to {r} afterwards.
          </p>
        )}
      </li>
    </ol>
  );
}

/** What is locked and who can send the money, for How it works. Consistent with D04. */
export function PayoutRules({ data }: { data: HomeData }) {
  const { organizer: o, recipient: r } = data;
  return (
    <div className="k-rules">
      <dl>
        <div>
          <dt>Once the collection opens</dt>
          <dd>
            The recipient, the closing date and the contribution rule are locked. Nobody can change
            them, including {o}.
          </dd>
        </div>
        <div>
          <dt>Before the closing date</dt>
          <dd>Only {o} can send the first payout.</dd>
        </div>
        <div>
          <dt>After the first payout or the closing date</dt>
          <dd>
            Anyone can send what is left, so late money does not wait for one person. It still goes
            to {r}.
          </dd>
        </div>
      </dl>
      <p>
        Only a successful payout of more than zero opens sending to everyone early: sending with
        nothing collected, or a payout that fails, changes nothing. This is how the contract behaves
        on the Stellar test network. It is not a guarantee, insurance or a regulated service.
      </p>
    </div>
  );
}

const USES: { title: string; text: string }[] = [
  { title: 'Weddings', text: 'One link for the whole family, at home and abroad.' },
  { title: 'Birthdays', text: 'One gift from everyone, without the chasing.' },
  { title: 'Family support', text: 'Rent, school fees or a hard month, shared openly.' },
  { title: 'Medical bills', text: 'Help gathered quickly, in the open.' },
  { title: 'Community projects', text: 'A borehole, a hall repair, a street light.' },
  { title: 'Group gifts', text: 'A send-off for a colleague, a thank-you for a teacher.' },
];

export function UseCases() {
  return (
    <ul className="k-uses">
      {USES.map(({ title, text }) => (
        <li key={title}>
          <strong>{title}</strong>
          <span>{text}</span>
        </li>
      ))}
    </ul>
  );
}

const NAMES: { word: string; language: string; lang: string }[] = [
  { word: 'Kyauta', language: 'Hausa', lang: 'ha' },
  { word: 'Ẹ̀bùn', language: 'Yorùbá', lang: 'yo' },
  { word: 'Onyinye', language: 'Igbo', lang: 'ig' },
];

/** Where the name comes from (docs/product.md). The three initials carry the gold. */
export function NameStory() {
  return (
    <section className="k-origin k-on-brand" aria-labelledby="origin-title">
      <div className="k-container">
        <h2 id="origin-title">Three languages. One shared idea.</h2>
        <p>
          These are the words for gift in Hausa, Yorùbá and Igbo. Their first letters spell Keo. Say
          it KEH-oh.
        </p>
        <dl>
          {NAMES.map((n) => (
            <div key={n.word}>
              <dt lang={n.lang}>{n.word}</dt>
              <dd>{n.language}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

function FaqEntry({ item, headingLevel }: { item: FaqItem; headingLevel: 'h3' | 'h4' }) {
  const H = headingLevel;
  return (
    <div className="k-faq__item" id={item.id}>
      <Disclosure summary={<H className="k-faq__q">{item.q}</H>}>
        {item.a.map((p) => (
          <p key={p}>{p}</p>
        ))}
        {item.more && (
          <div className="k-faq__more">
            <p className="k-faq__more-label">In more detail</p>
            {item.more.map((p) => (
              <p key={p}>{p}</p>
            ))}
          </div>
        )}
      </Disclosure>
    </div>
  );
}

/** FAQ accordion from the shared content. `home` limits it to the homepage subset. */
export function FaqList({
  items = FAQ,
  headingLevel = 'h3',
}: {
  items?: readonly FaqItem[];
  headingLevel?: 'h3' | 'h4';
}) {
  return (
    <div className="k-faq">
      {items.map((i) => (
        <FaqEntry key={i.id} item={i} headingLevel={headingLevel} />
      ))}
    </div>
  );
}

/** The last thing on each public page: one button, to the hands-on run. */
export function FinalCta() {
  return (
    <section className="k-mk-cta" aria-labelledby="cta-title">
      <div className="k-container">
        <h2 id="cta-title" className="k-mk-title">
          Run a birthday collection from start to finish.
        </h2>
        <p className="k-mk-lead">
          Play the organizer, the recipient and the friends paying in. It is simulated in your
          browser, so nothing is sent.
        </p>
        <LinkButton href="/start" iconEnd={ArrowRight}>
          Try the demo
        </LinkButton>
      </div>
    </section>
  );
}
