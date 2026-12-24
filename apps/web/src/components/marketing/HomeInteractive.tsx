'use client';

// Interactive homepage demonstrations. All figures arrive precomputed from the synthetic wedding
// fixture (lib/home.ts); these components only choose what to show. Nothing sends money.
import { useState } from 'react';
import { ArrowRight, Check, Lock, MessageCircle } from 'lucide-react';
import { DISPLAY_CURRENCIES, type CollectionType, type DisplayCurrency } from '@keo/shared';
import type { HomeData } from '../../lib/home';
import { Segmented } from '../ui/Choice';
import { Avatar, ProgressBar, StatusBadge } from '../ui/Display';
import { DemoLabel } from '../ui/Keo';
import { EstimatedAmount } from '../ui/Money';

const CURRENCY_OPTIONS = DISPLAY_CURRENCIES.map((c) => ({ value: c, label: c }));

/** Hero: a live-feeling collection card built from the fixture, with a currency switch. */
export function HeroDemo({ data }: { data: HomeData }) {
  const [currency, setCurrency] = useState<DisplayCurrency>('NGN');
  return (
    <div className="k-hero-demo">
      <div className="k-hero-demo__card" role="group" aria-label={`Demo: ${data.title}`}>
        <div className="k-hero-demo__top">
          <span className="k-hero-demo__type">Minimum contribution</span>
          <DemoLabel>Simulated · made-up data</DemoLabel>
        </div>
        <div>
          <h2 className="k-hero-demo__title">{data.title}</h2>
          <p className="k-hero-demo__by">
            Organized by {data.organizer} · for {data.recipient}
          </p>
        </div>
        <div className="k-hero-demo__money">
          <EstimatedAmount
            caption="Collected so far"
            estimate={data.collected.estimates[currency]}
            settlement={data.collected.exact}
            currency={currency}
            size="xl"
          />
          <Segmented
            legend="Show amounts in"
            options={CURRENCY_OPTIONS}
            value={currency}
            onChange={setCurrency}
            size="sm"
          />
        </div>
        <div className="k-hero-demo__progress">
          <div className="k-row k-between k-small">
            <span>Reached the minimum</span>
            <span className="k-num">
              <strong>{data.meeting}</strong> of {data.expected}
            </span>
          </div>
          <ProgressBar
            bps={data.ruleCompletionBps}
            label="People who reached the minimum"
            valueText={`${data.meeting} of ${data.expected}, ${data.ruleCompletion}`}
          />
        </div>
        <div>
          <h3 className="k-hero-demo__feed-title">Latest contributions</h3>
          <ul className="k-feed">
            {data.recent.slice(0, 4).map((p, i) => (
              <li key={p.id} className="k-feed__item" style={{ ['--i' as string]: i }}>
                <Avatar name={p.name} size="sm" decorative />
                <span className="k-feed__who">{p.name}</span>
                <span className="k-feed__amount k-num">
                  {p.estimates[currency]}
                  <span className="k-feed__exact">{p.amount}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="k-hero-demo__recipient">
        <Avatar name={data.recipient} size="md" decorative />
        <span>
          <strong>Goes only to {data.recipient}</strong>
          <span className="k-hero-demo__note">
            <Lock aria-hidden size={13} /> {data.recipient} accepted · terms locked
          </span>
        </span>
      </div>
    </div>
  );
}

const CHAT: { name: string; text: string; me?: boolean }[] = [
  { name: 'Dorcas', text: 'Has everyone paid?', me: true },
  { name: 'Benard', text: 'I sent mine yesterday.' },
  { name: 'Assad', text: 'Who is still outstanding?' },
  { name: 'Yusuf', text: 'How much have we collected?' },
];

/** The familiar group-chat scramble, then the same questions answered by the collection. */
export function ChatCompare({ data }: { data: HomeData }) {
  const [view, setView] = useState<'chat' | 'keo'>('chat');
  const benard = data.tracked.find((t) => t.name === 'Benard');
  const outstanding = data.tracked.filter((t) => t.tone !== 'success');
  return (
    <div className="k-compare">
      <Segmented
        legend="Compare the same collection"
        options={[
          { value: 'chat', label: 'In the group chat' },
          { value: 'keo', label: 'With Keo' },
        ]}
        value={view}
        onChange={setView}
      />
      <div className="k-compare__stage" aria-live="polite">
        {view === 'chat' ? (
          <div className="k-chat" key="chat">
            <p className="k-chat__head">
              <MessageCircle aria-hidden size={16} /> Wedding committee · 20 members
            </p>
            <ol className="k-chat__list" aria-label="Group chat messages">
              {CHAT.map((m) => (
                <li key={m.text} className={`k-chat__msg${m.me ? ' k-chat__msg--me' : ''}`}>
                  <span className="k-chat__name">{m.name}</span>
                  {m.text}
                </li>
              ))}
            </ol>
            <p className="k-chat__foot">
              Screenshots, scrolling and a list kept by hand. Nobody is sure.
            </p>
          </div>
        ) : (
          <div className="k-answers" key="keo">
            <p className="k-chat__head">
              <Check aria-hidden size={16} /> What {data.organizer} sees in Keo{' '}
              <DemoLabel>Simulated organizer view</DemoLabel>
            </p>
            <dl className="k-answers__list">
              <div className="k-answers__row">
                <dt>“Has everyone paid?”</dt>
                <dd>
                  <strong className="k-num">
                    {data.meeting} of {data.expected}
                  </strong>{' '}
                  reached the minimum · {data.contributors} people contributed
                </dd>
              </div>
              {benard && (
                <div className="k-answers__row">
                  <dt>“I sent mine yesterday.”</dt>
                  <dd>
                    Benard <StatusBadge tone={benard.tone}>{benard.status}</StatusBadge>
                  </dd>
                </div>
              )}
              <div className="k-answers__row">
                <dt>“Who is still outstanding?”</dt>
                <dd className="k-answers__people">
                  {outstanding.map((t) => (
                    <span key={t.name}>
                      {t.name} <StatusBadge tone={t.tone}>{t.status}</StatusBadge>
                    </span>
                  ))}
                </dd>
              </div>
              <div className="k-answers__row">
                <dt>“How much have we collected?”</dt>
                <dd>
                  <strong className="k-num">{data.collected.estimates.NGN}</strong> estimated ·{' '}
                  <span className="k-num">{data.collected.exact}</span> exact
                </dd>
              </div>
            </dl>
            <p className="k-chat__foot">
              Simulated organizer view with made-up data. In a real collection, only the organizer
              sees each person&apos;s amount.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

const TYPES: { value: CollectionType; label: string }[] = [
  { value: 'fixed', label: 'Fixed' },
  { value: 'minimum', label: 'Minimum' },
  { value: 'flexible', label: 'Flexible' },
];

/** Compact selector for the three approved contribution types. Minimum is the default. */
export function TypeSelector({ data }: { data: HomeData }) {
  const [type, setType] = useState<CollectionType>('minimum');
  const t = data.types[type];
  return (
    <div className="k-types">
      <Segmented legend="Contribution type" options={TYPES} value={type} onChange={setType} />
      <div className="k-types__panel" aria-live="polite">
        <div className="k-types__copy">
          <p className="k-types__rule">{t.rule}</p>
          <p className="k-muted">{t.arrival}</p>
          <p className="k-small k-muted">{t.expected}</p>
        </div>
        <div className="k-types__ask" aria-label="What a contributor sees">
          <span className="k-eyebrow">Contributors see</span>
          <span className="k-types__ask-text">{t.ask}</span>
          <span className="k-small k-muted">Statuses Keo shows</span>
          <span className="k-types__statuses">
            {t.statuses.map((s) => (
              <StatusBadge key={s.label} tone={s.tone}>
                {s.label}
              </StatusBadge>
            ))}
          </span>
        </div>
      </div>
      <p className="k-types__note">
        These are the amounts Keo asks for and guides people to. Money sent from outside the app can
        still arrive as a different amount; Keo records it and labels it instead of hiding it.
      </p>
    </div>
  );
}

/** One obligation, four familiar currencies: estimates at the example rate, same exact amount. */
export function CurrencyCompare({ data }: { data: HomeData }) {
  const [currency, setCurrency] = useState<DisplayCurrency>('GBP');
  return (
    <div className="k-fx">
      <Segmented
        legend="See the minimum in"
        options={CURRENCY_OPTIONS}
        value={currency}
        onChange={setCurrency}
      />
      <div className="k-fx__card">
        <span className="k-eyebrow">{data.title} asks for</span>
        <EstimatedAmount
          estimate={`${data.minimum.estimates[currency]} or more`}
          settlement={data.minimum.exact}
          currency={currency}
          size="xl"
        />
      </div>
      <ul className="k-fx__strip" aria-label="The same minimum in each currency">
        {DISPLAY_CURRENCIES.map((c) => (
          <li key={c} className={c === currency ? 'is-current' : undefined}>
            <span className="k-num">{data.minimum.estimates[c]}</span>
            <span className="k-xs k-muted">{c}</span>
          </li>
        ))}
        <li className="k-fx__exact" aria-label={`All equal ${data.minimum.exact}`}>
          <ArrowRight aria-hidden size={16} />
          <span className="k-num">{data.minimum.exact}</span>
        </li>
      </ul>
    </div>
  );
}
