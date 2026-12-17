// Server-rendered homepage and How it works sections. Visuals are small, real UI fragments built
// from the design system, not illustrations. Figures come from lib/home.ts (synthetic fixture).
import type { ReactNode } from 'react';
import Link from 'next/link';
import {
  ArrowDown,
  ArrowRight,
  Cake,
  Check,
  Gem,
  Gift,
  Hammer,
  House,
  Link2,
  Lock,
  Send,
  Stethoscope,
  X,
} from 'lucide-react';
import type { HomeData } from '../../lib/home';
import { FAQ, type FaqItem } from '../../lib/faq';
import { LinkButton } from '../ui/Button';
import { Avatar, ProgressBar, StatusBadge } from '../ui/Display';
import { Disclosure } from '../ui/Keo';

export function SectionHead({
  eyebrow,
  title,
  lead,
  id,
}: {
  eyebrow?: string;
  title: ReactNode;
  lead?: ReactNode;
  id: string;
}) {
  return (
    <div className="k-mk-head">
      {eyebrow && <p className="k-mk-eyebrow">{eyebrow}</p>}
      <h2 id={id} className="k-mk-title">
        {title}
      </h2>
      {lead && <p className="k-mk-lead">{lead}</p>}
    </div>
  );
}

/** Three steps, each with a small real-UI fragment. `detail` adds the longer How it works copy. */
export function HowSteps({ data, detail = false }: { data: HomeData; detail?: boolean }) {
  const r = data.recipient;
  return (
    <ol className="k-steps">
      <li className="k-step">
        <span className="k-step__n" aria-hidden>
          1
        </span>
        <h3 className="k-step__title">Create a collection and agree who receives it</h3>
        <p className="k-step__text">
          {data.organizer} sets the occasion, the closing date and how people contribute, and names{' '}
          {r} as the recipient. {r} accepts on their own phone before the collection opens.
        </p>
        {detail && (
          <p className="k-step__text">
            Acceptance confirms that {r} controls the receiving account. It does not verify legal
            identity. Once the collection opens, the recipient and the rules are locked.
          </p>
        )}
        <div className="k-step__ui" aria-hidden>
          <span className="k-step__person">
            <Avatar name={r} size="sm" decorative />
            <span>
              <strong>{r}</strong>
              <span className="k-step__meta">Recipient</span>
            </span>
          </span>
          <StatusBadge tone="success">Accepted</StatusBadge>
        </div>
      </li>
      <li className="k-step">
        <span className="k-step__n" aria-hidden>
          2
        </span>
        <h3 className="k-step__title">Share one link and watch contributions arrive</h3>
        <p className="k-step__text">
          Post the link in your group chat. People see what the collection is for before they join.
          Each payment is matched to the right person automatically.
        </p>
        {detail && (
          <p className="k-step__text">
            Every member gets their own payment address, so Keo can tell which member address
            received each payment without anyone posting a screenshot.
          </p>
        )}
        <div className="k-step__ui k-step__ui--stack" aria-hidden>
          <span className="k-step__link">
            <Link2 size={16} /> /c/demo-wedding
          </span>
          <ProgressBar
            bps={data.ruleCompletionBps}
            label="Reached the minimum"
            valueText={`${data.meeting} of ${data.expected}`}
          />
          <span className="k-step__meta k-num">
            {data.meeting} of {data.expected} reached the minimum
          </span>
        </div>
      </li>
      <li className="k-step">
        <span className="k-step__n" aria-hidden>
          3
        </span>
        <h3 className="k-step__title">
          Send the money to {r}, and only {r}
        </h3>
        <p className="k-step__text">
          When it is time, the collected funds go to the agreed recipient. There is no option to
          send them anywhere else.
        </p>
        {detail && (
          <p className="k-step__text">
            Payments that arrive later stay in the collection and can be sent on to {r} afterwards.
          </p>
        )}
        <div className="k-step__ui" aria-hidden>
          <span className="k-step__send">
            <Send size={16} /> Send funds to {r}
          </span>
          <span className="k-step__meta">
            <Lock size={13} /> Only {r}
          </span>
        </div>
      </li>
    </ol>
  );
}

/** Who does what, and the one route the money can take. Consistent with D04. */
export function RecipientProtection({ data }: { data: HomeData }) {
  const { organizer: o, recipient: r } = data;
  return (
    <div className="k-protect">
      <div
        className="k-protect__flow"
        role="img"
        aria-label={`${o} organizes. The collection is set up for ${r}. The money can go only to ${r}; it cannot be redirected to ${o}.`}
      >
        <div className="k-protect__node">
          <Avatar name={o} decorative />
          <strong>{o}</strong>
          <span>Organizes</span>
        </div>
        <span className="k-protect__arrow">
          <ArrowRight className="k-protect__h" size={20} />
          <ArrowDown className="k-protect__v" size={20} />
        </span>
        <div className="k-protect__node k-protect__node--pot">
          <Lock size={18} />
          <strong>{data.title}</strong>
          <span>Locked to {r}</span>
        </div>
        <span className="k-protect__arrow k-protect__arrow--ok">
          <ArrowRight className="k-protect__h" size={20} />
          <ArrowDown className="k-protect__v" size={20} />
        </span>
        <div className="k-protect__node k-protect__node--ok">
          <Avatar name={r} decorative />
          <strong>{r}</strong>
          <span>
            <Check size={14} /> Receives
          </span>
        </div>
        <div className="k-protect__blocked">
          <X size={16} /> Back to {o}: not possible
        </div>
      </div>
      <ul className="k-protect__points">
        <li>
          <strong>{o} organizes the collection.</strong> {o} sets it up and shares the link.
        </li>
        <li>
          <strong>{r} agrees to receive it.</strong> {r} accepts before anyone can contribute.
        </li>
        <li>
          <strong>The collection is set up for {r}.</strong> The recipient is fixed when it opens
          and cannot be changed.
        </li>
        <li>
          <strong>{o} cannot redirect the funds to herself.</strong> Whoever sends a payout, the
          money can only go to {r}.
        </li>
      </ul>
      <p className="k-protect__fine">
        Before the closing date, only {o} can send the first payout to {r}. After the first payout
        or the closing date, anyone can send the remaining contributions to {r}. Only a successful
        payout of more than zero unlocks that: sending with nothing collected, or a failed payout,
        unlocks nothing. The recipient cannot be changed. Money goes only to {r}. Keo is a test
        version: this describes how the contract on the Stellar test network behaves, not a
        guarantee, insurance or a regulated service.
      </p>
    </div>
  );
}

const USES: { icon: typeof Gem; title: string; text: string }[] = [
  { icon: Gem, title: 'Weddings', text: 'One link for the whole family, at home and abroad.' },
  { icon: Cake, title: 'Birthdays', text: 'A surprise gift without one person chasing everyone.' },
  {
    icon: House,
    title: 'Family support',
    text: 'Rent, school fees or a hard month, shared openly.',
  },
  { icon: Hammer, title: 'Community projects', text: 'A borehole, a hall repair, a street light.' },
  {
    icon: Stethoscope,
    title: 'Medical support',
    text: 'Bills gathered quickly, paid to the right person.',
  },
  {
    icon: Gift,
    title: 'Group gifts',
    text: 'A send-off for a colleague or a thank-you for a teacher.',
  },
];

export function UseCases() {
  return (
    <ul className="k-uses">
      {USES.map(({ icon: Icon, title, text }) => (
        <li key={title} className="k-uses__item">
          <Icon aria-hidden size={22} className="k-uses__icon" />
          <span>
            <strong>{title}</strong>
            <span className="k-uses__text">{text}</span>
          </span>
        </li>
      ))}
    </ul>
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

export function FinalCta() {
  return (
    <section className="k-mk-cta k-on-brand" aria-labelledby="cta-title">
      <div className="k-container k-mk-cta__inner">
        <div>
          <h2 id="cta-title" className="k-mk-cta__title">
            See a collection from every side.
          </h2>
          <p className="k-mk-cta__lead">
            Open Nafiu&apos;s wedding as Dorcas the organizer, Nafiu the recipient, Yusuf a
            contributor, or a visitor with a link. Demo data only; nothing is sent.
          </p>
        </div>
        <div className="k-row">
          <LinkButton href="/demo" iconEnd={ArrowRight} className="k-btn--on-brand">
            Try the demo
          </LinkButton>
          <Link href="/how-it-works" className="k-mk-cta__link">
            How it works
          </Link>
        </div>
      </div>
    </section>
  );
}
