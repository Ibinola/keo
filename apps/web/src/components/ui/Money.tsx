'use client';

// Local-currency estimate with its exact settlement amount and an accessible explanation:
//
//   ₦54,000
//   Estimated value
//   33.75 test USDC · What does this mean?
//
// The figure strings come from @keo/shared via lib/present; nothing is calculated here.
import { useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { DisplayCurrency } from '@keo/shared';
import { estimateExplanation } from '../../lib/present';

export function EstimatedAmount({
  estimate,
  settlement,
  currency,
  size = 'lg',
  caption,
}: {
  /** Display-currency estimate, e.g. "₦54,000". */
  estimate: string;
  /** Exact settlement amount, e.g. "33.75 test USDC". Always shown. */
  settlement: string;
  currency: DisplayCurrency;
  size?: 'md' | 'lg' | 'xl';
  /** What the amount is, e.g. "Collected so far". */
  caption?: string;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const text = estimateExplanation(currency);
  return (
    <div className={`k-estimate k-estimate--${size}`}>
      {caption && <span className="k-estimate__caption">{caption}</span>}
      <span className="k-estimate__value k-num">
        <span className="k-sr-only">About </span>
        {estimate}
      </span>
      <span className="k-estimate__label">Estimated value</span>
      <span className="k-estimate__exact">
        <span className="k-num">{settlement}</span>
        <span aria-hidden> · </span>
        <button
          type="button"
          className="k-estimate__why"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((o) => !o)}
        >
          What does this mean?
          <ChevronDown aria-hidden size={14} />
        </button>
      </span>
      <div id={id} className="k-estimate__panel" hidden={!open}>
        <p>{text.digitalDollars}</p>
        <p>{text.rate}</p>
        <p>{text.testnet}</p>
      </div>
    </div>
  );
}
