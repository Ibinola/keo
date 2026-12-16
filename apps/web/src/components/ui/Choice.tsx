'use client';

// Radio cards and segmented controls are native radio groups underneath: arrow keys, form
// submission and screen-reader semantics come from the browser, not custom key handling.
import { useId, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

export interface ChoiceOption<V extends string> {
  value: V;
  label: string;
  description?: ReactNode;
  icon?: LucideIcon;
  badge?: string;
  disabled?: boolean;
}

interface GroupProps<V extends string> {
  legend: ReactNode;
  /** Visually hide the legend when a nearby heading already labels the group. */
  hideLegend?: boolean;
  options: readonly ChoiceOption<V>[];
  value: V;
  onChange: (v: V) => void;
  name?: string;
}

export function RadioCards<V extends string>({
  legend,
  hideLegend,
  options,
  value,
  onChange,
  name,
}: GroupProps<V>) {
  const auto = useId();
  const group = name ?? auto;
  return (
    <fieldset className="k-radio-cards">
      <legend className={hideLegend ? 'k-sr-only' : 'k-field__label'}>{legend}</legend>
      <div className="k-radio-cards__list">
        {options.map((o) => {
          const id = `${group}-${o.value}`;
          const Icon = o.icon;
          return (
            <label key={o.value} htmlFor={id} className="k-radio-card">
              <input
                id={id}
                type="radio"
                name={group}
                value={o.value}
                checked={value === o.value}
                disabled={o.disabled}
                onChange={() => onChange(o.value)}
                className="k-radio-card__input"
                aria-describedby={o.description ? `${id}-desc` : undefined}
              />
              <span className="k-radio-card__body">
                <span className="k-radio-card__head">
                  {Icon && <Icon aria-hidden size={20} className="k-radio-card__icon" />}
                  <span className="k-radio-card__label">{o.label}</span>
                  {o.badge && <span className="k-radio-card__badge">{o.badge}</span>}
                  <span className="k-radio-card__dot" aria-hidden />
                </span>
                {o.description && (
                  <span id={`${id}-desc`} className="k-radio-card__desc">
                    {o.description}
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export function Segmented<V extends string>({
  legend,
  hideLegend = true,
  options,
  value,
  onChange,
  name,
  size = 'md',
}: GroupProps<V> & { size?: 'md' | 'sm' }) {
  const auto = useId();
  const group = name ?? auto;
  return (
    <fieldset className={`k-segmented k-segmented--${size}`}>
      <legend className={hideLegend ? 'k-sr-only' : 'k-field__label'}>{legend}</legend>
      <div className="k-segmented__track">
        {options.map((o) => {
          const id = `${group}-${o.value}`;
          return (
            <span key={o.value} className="k-segmented__item">
              <input
                id={id}
                type="radio"
                name={group}
                value={o.value}
                checked={value === o.value}
                disabled={o.disabled}
                onChange={() => onChange(o.value)}
                className="k-segmented__input"
              />
              <label htmlFor={id} className="k-segmented__label">
                {o.label}
              </label>
            </span>
          );
        })}
      </div>
    </fieldset>
  );
}
