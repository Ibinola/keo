'use client';

// Interactive parts of How it works. All figures arrive precomputed from the synthetic wedding
// fixture (lib/home.ts); these components only choose what to show. Nothing sends money.
import { useState } from 'react';
import { Lock } from 'lucide-react';
import { DISPLAY_CURRENCIES, type CollectionType, type DisplayCurrency } from '@keo/shared';
import type { HomeData } from '../../lib/home';
import { Segmented } from '../ui/Choice';
import { Avatar, StatusBadge } from '../ui/Display';
import { ContributionProgress, DemoLabel } from '../ui/Keo';
import { EstimatedAmount } from '../ui/Money';

const CURRENCY_OPTIONS = DISPLAY_CURRENCIES.map((c) => ({ value: c, label: c }));

/** One collection as its page shows it, in any of the four currencies. */
export function HeroDemo({ data }: { data: HomeData }) {
  const [currency, setCurrency] = useState<DisplayCurrency>('NGN');
  return (
    <div className="k-hero-demo" role="group" aria-label={`Demo: ${data.title}`}>
      <DemoLabel>Simulated · made-up data</DemoLabel>
      <div>
        <h2 className="k-hero-demo__title">{data.title}</h2>
        <p className="k-hero-demo__by">
          Organized by {data.organizer} · for {data.recipient}
        </p>
      </div>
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
      <ContributionProgress facts={data.facts} />
      <div>
        <h3 className="k-hero-demo__feed-title">Latest contributions</h3>
        <ul className="k-feed">
          {data.recent.slice(0, 3).map((p) => (
            <li key={p.id} className="k-feed__item">
              <Avatar name={p.name} size="sm" decorative />
              <span className="k-feed__who">{p.name}</span>
              <span className="k-feed__amount k-num">{p.estimates[currency]}</span>
            </li>
          ))}
        </ul>
      </div>
      <p className="k-hero-demo__recipient">
        <Lock aria-hidden size={16} /> {data.recipient} accepted. The money can go nowhere else.
      </p>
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
