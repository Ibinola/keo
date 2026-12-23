// Static display primitives: card, status badge, avatars, progress, money, summary list, notice.
import type { ComponentProps, ReactNode } from 'react';
import {
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleMinus,
  Clock,
  Info,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import { initials, type Tone } from '../../lib/present';

export function Card({
  as: As = 'section',
  pad = true,
  className,
  ...rest
}: Omit<ComponentProps<'div'>, 'ref'> & { as?: 'section' | 'div' | 'article'; pad?: boolean }) {
  return (
    <As
      className={['k-card', pad && 'k-card--pad', className].filter(Boolean).join(' ')}
      {...rest}
    />
  );
}

const TONE_ICON: Record<Tone, LucideIcon> = {
  success: CircleCheck,
  warning: TriangleAlert,
  danger: CircleAlert,
  info: Info,
  neutral: CircleDashed,
  brand: CircleCheck,
};

/** Status is always icon plus words, never colour alone. */
export function StatusBadge({
  tone,
  children,
  icon,
}: {
  tone: Tone;
  children: ReactNode;
  icon?: LucideIcon;
}) {
  const Icon = icon ?? TONE_ICON[tone];
  return (
    <span className={`k-badge k-badge--${tone}`}>
      <Icon aria-hidden size={14} strokeWidth={2.25} />
      <span>{children}</span>
    </span>
  );
}

export const PendingIcon = Clock;
export const NeutralIcon = CircleMinus;

const AVATAR_HUES = ['mint', 'amber', 'sky', 'sand', 'sage'] as const;

function hueFor(name: string): (typeof AVATAR_HUES)[number] {
  let h = 0;
  for (const ch of name) h = (h * 31 + (ch.codePointAt(0) ?? 0)) % 9973;
  return AVATAR_HUES[h % AVATAR_HUES.length]!;
}

export function Avatar({
  name,
  size = 'md',
  decorative = false,
}: {
  name: string;
  size?: 'sm' | 'md' | 'lg';
  /** True when the name is already written next to the avatar. */
  decorative?: boolean;
}) {
  return (
    <span
      className={`k-avatar k-avatar--${size} k-avatar--${hueFor(name)}`}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : name}
      aria-hidden={decorative || undefined}
    >
      {initials(name)}
    </span>
  );
}

export function AvatarGroup({ names, max = 4 }: { names: readonly string[]; max?: number }) {
  const shown = names.slice(0, max);
  const more = names.length - shown.length;
  return (
    <span className="k-avatar-group" role="group" aria-label={`${names.length} people`}>
      {shown.map((n) => (
        <Avatar key={n} name={n} size="sm" decorative />
      ))}
      {more > 0 && (
        <span className="k-avatar k-avatar--sm k-avatar--more" aria-hidden>
          +{more}
        </span>
      )}
    </span>
  );
}

/** Basis-point progress bar (integer, no floats). Values above 100% fill the track. */
export function ProgressBar({
  bps,
  label,
  valueText,
  tone = 'brand',
}: {
  bps: number;
  label: string;
  valueText: string;
  tone?: 'brand' | 'accent' | 'neutral';
}) {
  const clamped = Math.max(0, Math.min(10000, bps));
  return (
    <div
      className={`k-progress k-progress--${tone}`}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.trunc(clamped / 100)}
      aria-valuetext={valueText}
    >
      <span className="k-progress__fill" style={{ width: `${clamped / 100}%` }} />
    </div>
  );
}

/** A large settlement figure with its local estimate underneath. */
export function Amount({
  label,
  estimate,
  settlement,
  size = 'lg',
  estimateNote = 'estimate',
}: {
  label: string;
  estimate: string;
  settlement: string;
  size?: 'md' | 'lg' | 'xl';
  estimateNote?: string;
}) {
  return (
    <div className={`k-amount-display k-amount-display--${size}`}>
      <span className="k-amount-display__label">{label}</span>
      <span className="k-amount-display__value k-num">
        <span className="k-sr-only">About </span>
        {estimate}
        <span className="k-amount-display__note"> {estimateNote}</span>
      </span>
      <span className="k-amount-display__settlement k-num">{settlement}</span>
    </div>
  );
}

/** Definition list for confirmations and receipts. */
export function SummaryList({
  items,
}: {
  items: readonly {
    term: string;
    detail: ReactNode;
    emphasis?: boolean;
    /** Sentences: the detail goes under its label, left aligned, across the full width (F03). */
    stacked?: boolean;
  }[];
}) {
  return (
    <dl className="k-summary">
      {items.map((i) => (
        <div
          key={i.term}
          className={`k-summary__row${i.emphasis ? ' k-summary__row--em' : ''}${i.stacked ? ' k-summary__row--stacked' : ''}`}
        >
          <dt>{i.term}</dt>
          <dd className="k-num">{i.detail}</dd>
        </div>
      ))}
    </dl>
  );
}

const NOTICE_ICON: Record<Exclude<Tone, 'brand'>, LucideIcon> = {
  info: Info,
  success: CircleCheck,
  warning: TriangleAlert,
  danger: CircleAlert,
  neutral: Info,
};

/**
 * Inline notice. `live` makes it announce when it appears (status for info/success, alert for
 * danger). Static page notices should stay non-live.
 */
export function Notice({
  tone = 'info',
  title,
  children,
  live = false,
  action,
}: {
  tone?: Exclude<Tone, 'brand'>;
  title?: string;
  children: ReactNode;
  live?: boolean;
  action?: ReactNode;
}) {
  const Icon = NOTICE_ICON[tone];
  const role = live ? (tone === 'danger' ? 'alert' : 'status') : undefined;
  return (
    <div className={`k-notice k-notice--${tone}`} role={role}>
      <Icon aria-hidden size={20} className="k-notice__icon" />
      <div className="k-notice__body">
        {title && <p className="k-notice__title">{title}</p>}
        <div className="k-notice__text">{children}</div>
        {action && <div className="k-notice__action">{action}</div>}
      </div>
    </div>
  );
}
