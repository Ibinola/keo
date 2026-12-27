// Keo-specific presentation components: disclosures, FAQ, contribution progress, transaction
// status and receipts. Server-safe (no state).
import type { ReactNode } from 'react';
import { ChevronDown, FlaskConical, Hourglass, Lock } from 'lucide-react';
import { KeoLogo } from '../brand/Logo';
import {
  contributedText,
  progressTarget,
  notCompleted,
  progressBps,
  type ContributorFacts,
  type TxStatus,
} from '@keo/shared';
import { RULE_WORDS, txStatusView } from '../../lib/present';
import { ProgressBar, StatusBadge, SummaryList } from './Display';
import { Spinner } from './States';

/** Persistent, honest network label. Always visible wherever money is shown. */
export function TestnetBanner() {
  return (
    <div className="k-testnet" role="note" aria-label="Test network notice">
      <FlaskConical aria-hidden size={16} />
      <span>
        <strong>Test version.</strong>{' '}
        <span className="k-testnet__where">Keo runs on the Stellar test network.</span> No real
        money moves.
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
  id,
}: {
  summary: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  /** For a link that opens it. */
  id?: string;
}) {
  return (
    <details id={id} className="k-disclosure" open={defaultOpen}>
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

/** One count with its own label. Never a ratio (D78). */
function Fact({ term, n }: { term: string; n: number }) {
  return (
    <div>
      <dt>{term}</dt>
      <dd className="k-num">{n}</dd>
    </div>
  );
}

/**
 * How far along a collection is, as separate facts (D78): who contributed, who did what was asked,
 * who joined and how many the organizer expected. The bar is full only when nobody who joined is
 * left. A goal, if any, is informational and shown elsewhere.
 */
export function ContributionProgress({
  facts: f,
  organizer = false,
}: {
  facts: ContributorFacts;
  /** The organizer also sees how many who joined have not done what was asked. */
  organizer?: boolean;
}) {
  const rule = RULE_WORDS[f.type];
  const left = notCompleted(f);
  const target = progressTarget(f);
  const bps = progressBps(f);
  const caption =
    f.joined === 0
      ? 'Nobody has joined yet'
      : target === f.joined
        ? 'Based on people who joined'
        : 'Based on expected contributors';
  const description =
    f.joined === 0 ? caption : `${Math.trunc(bps / 100)}%. ${caption} (${target})`;
  const bar = (
    <ProgressBar bps={bps} label={rule?.done ?? 'People who contributed'} valueText={description} />
  );
  return (
    <div className="k-people">
      <p className="k-people__lead k-num">{contributedText(f.contributed)}</p>
      {rule && f.completed !== null && (
        <dl>
          <Fact term={rule.done} n={f.completed} />
        </dl>
      )}
      {bar}
      <p className="k-xs k-muted">{caption}</p>
      <dl>
        <Fact term="Joined" n={f.joined} />
        {organizer && rule && left !== null && left > 0 && (
          <Fact term={`Joined, ${rule.left}`} n={left} />
        )}
        <Fact term="Contributors expected" n={f.expected} />
      </dl>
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
