// Keo-specific presentation components: disclosures, FAQ, contribution progress, transaction
// status and receipts. Server-safe (no state).
import type { ReactNode } from 'react';
import { ChevronDown, FlaskConical, Hourglass, Lock } from 'lucide-react';
import { KeoLogo } from '../brand/Logo';
import { countOfExpected, type TxStatus } from '@keo/shared';
import { txStatusView } from '../../lib/present';
import { ProgressBar, StatusBadge, SummaryList } from './Display';
import { Spinner } from './States';

/** Persistent, honest network label. Always visible wherever money is shown. */
export function TestnetBanner() {
  return (
    <div className="k-testnet" role="note" aria-label="Test network notice">
      <FlaskConical aria-hidden size={16} />
      <span>
        <strong>Test version.</strong> Keo runs on the Stellar test network. No real money moves.
      </span>
    </div>
  );
}

/** Marks synthetic content. Use on every preview built from fixture data. */
export function DemoLabel({ children = 'Simulated' }: { children?: ReactNode }) {
  return (
    <span className="k-demo-label">
      <FlaskConical aria-hidden size={14} />
      <span>{children}</span>
    </span>
  );
}

/** Accessible disclosure built on <details>: keyboard and screen-reader support are native. */
export function Disclosure({
  summary,
  children,
  defaultOpen = false,
}: {
  summary: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  return (
    <details className="k-disclosure" open={defaultOpen}>
      <summary className="k-disclosure__summary">
        <span>{summary}</span>
        <ChevronDown aria-hidden size={20} className="k-disclosure__chevron" />
      </summary>
      <div className="k-disclosure__body">{children}</div>
    </details>
  );
}

/** Locked terms reminder: the collection's rules and recipient cannot change once active. */
export function LockedTerms({
  recipient,
  accepted = true,
}: {
  recipient: string;
  /** False while an invitation is still waiting for an answer. */
  accepted?: boolean;
}) {
  return (
    <p className="k-locked">
      <Lock aria-hidden size={16} />
      <span>
        Terms are locked. Money can only be sent to <strong>{recipient}</strong>
        {recipient === 'you'
          ? '. That cannot change.'
          : accepted
            ? ', who accepted this collection.'
            : ', who has to accept before it opens.'}
      </span>
    </p>
  );
}

/**
 * Minimum-collection progress: minimum completion and participation are different measures and
 * are shown separately. A goal, if any, is informational and never required for release.
 */
export function ContributionProgress({
  ruleLabel = 'Reached the minimum',
  meeting,
  contributors,
  expected,
  ruleCompletionBps,
  ruleCompletion,
  participationBps,
  participation,
}: {
  /** What the first bar counts, in the words of the collection type. */
  ruleLabel?: string;
  meeting: number;
  contributors: number;
  expected: number;
  ruleCompletionBps: number;
  ruleCompletion: string;
  participationBps: number;
  participation: string;
}) {
  return (
    <div className="k-progress-summary">
      <div className="k-progress-summary__item">
        <div className="k-row k-between">
          <span className="k-progress-summary__label">{ruleLabel}</span>
          <span className="k-progress-summary__value k-num">
            {meeting > expected ? `${meeting} people` : countOfExpected(meeting, expected)}
          </span>
        </div>
        <ProgressBar
          bps={ruleCompletionBps}
          label={ruleLabel}
          valueText={`${meeting > expected ? `${meeting} members` : `${countOfExpected(meeting, expected)} members`}, ${ruleCompletion}`}
        />
      </div>
      <div className="k-progress-summary__item">
        <div className="k-row k-between">
          <span className="k-progress-summary__label">People who contributed</span>
          <span className="k-progress-summary__value k-num">
            {countOfExpected(contributors, expected)}
          </span>
        </div>
        <ProgressBar
          bps={participationBps}
          tone="accent"
          label="People who contributed"
          valueText={`${countOfExpected(contributors, expected)}, ${participation}`}
        />
      </div>
    </div>
  );
}

/** One transaction's plain-language state. Uncertain is a warning, never a success. */
export function TxStatusRow({ status, what }: { status: TxStatus; what: string }) {
  const v = txStatusView(status);
  return (
    <div className={`k-tx k-tx--${v.tone}`}>
      <div className="k-tx__head">
        <span className="k-tx__what">{what}</span>
        {v.pending ? (
          <span className={`k-badge k-badge--${v.tone}`}>
            {status === 'uncertain' ? <Hourglass aria-hidden size={14} /> : <Spinner size={14} />}
            <span>{v.label}</span>
          </span>
        ) : (
          <StatusBadge tone={v.tone}>{v.label}</StatusBadge>
        )}
      </div>
      <p className="k-tx__detail">{v.detail}</p>
    </div>
  );
}

export function Receipt({
  title,
  rows,
  footer,
}: {
  title: string;
  rows: readonly { term: string; detail: ReactNode; emphasis?: boolean }[];
  footer?: ReactNode;
}) {
  return (
    <section className="k-receipt" aria-label={title}>
      <KeoLogo height={24} />
      <h3 className="k-receipt__title">{title}</h3>
      <SummaryList items={rows} />
      {footer && <div className="k-receipt__footer">{footer}</div>}
    </section>
  );
}
