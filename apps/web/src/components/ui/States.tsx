import type { ReactNode } from 'react';
import { CircleAlert, CircleCheck, Inbox, type LucideIcon } from 'lucide-react';

export function Spinner({ size = 20, label }: { size?: number; label?: string }) {
  return (
    <span
      className="k-spinner"
      style={{ width: size, height: size }}
      role={label ? 'status' : undefined}
    >
      {label && <span className="k-sr-only">{label}</span>}
    </span>
  );
}

/** Placeholder block with fixed dimensions so content arrives without layout shift. */
export function Skeleton({
  width = '100%',
  height = '1rem',
  radius,
}: {
  width?: string;
  height?: string;
  radius?: string;
}) {
  return (
    <span aria-hidden className="k-skeleton" style={{ width, height, borderRadius: radius }} />
  );
}

/** A loading region: announces once, hides the placeholder shapes from assistive technology. */
export function LoadingCard({ label = 'Loading collection' }: { label?: string }) {
  return (
    <div className="k-card k-card--pad" role="status" aria-live="polite">
      <span className="k-sr-only">{label}</span>
      <div className="k-stack" style={{ ['--gap' as string]: 'var(--space-3)' }}>
        <Skeleton width="45%" height="0.875rem" />
        <Skeleton width="70%" height="2rem" />
        <Skeleton height="0.5rem" radius="999px" />
        <div className="k-row">
          <Skeleton width="2.5rem" height="2.5rem" radius="999px" />
          <Skeleton width="2.5rem" height="2.5rem" radius="999px" />
          <Skeleton width="2.5rem" height="2.5rem" radius="999px" />
        </div>
      </div>
    </div>
  );
}

type StateKind = 'empty' | 'error' | 'success';
const STATE_ICON: Record<StateKind, LucideIcon> = {
  empty: Inbox,
  error: CircleAlert,
  success: CircleCheck,
};

export function StatePanel({
  kind,
  title,
  children,
  action,
  headingLevel: H = 'h3',
}: {
  kind: StateKind;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  headingLevel?: 'h1' | 'h2' | 'h3' | 'h4';
}) {
  const Icon = STATE_ICON[kind];
  return (
    <div className={`k-state k-state--${kind}`} role={kind === 'error' ? 'alert' : undefined}>
      <span className="k-state__icon">
        <Icon aria-hidden size={24} />
      </span>
      <H className="k-state__title">{title}</H>
      {children && <div className="k-state__body">{children}</div>}
      {action && <div className="k-state__action">{action}</div>}
    </div>
  );
}
