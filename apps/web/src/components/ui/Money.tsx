'use client';

// Local-currency estimate with its exact settlement amount and an accessible explanation:
//
//   ₦54,000
//   Estimated value of 33.75 test USDC
//   What does this mean?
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
  exactLabel = 'Estimated value of',
  explain = true,
}: {
  /** Display-currency estimate, e.g. "₦54,000". */
  estimate: string;
  /** Exact settlement amount, e.g. "33.75 test USDC". Always shown. */
  settlement: string;
  currency: DisplayCurrency;
  size?: 'md' | 'lg' | 'xl';
  /** What the amount is, e.g. "Collected so far". */
  caption?: string;
  /** Said before the exact amount. Say what is paid when someone is about to confirm it. */
  exactLabel?: string;
  /** False where the same page already offers the explanation. The exact amount always shows. */
  explain?: boolean;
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
      <span className="k-estimate__exact">
        {exactLabel} <strong className="k-num">{settlement}</strong>
      </span>
      {explain && (
        <>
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
          <div id={id} className="k-estimate__panel" hidden={!open}>
            <p>{text.digitalDollars}</p>
            <p>{text.rate}</p>
            <p>{text.testnet}</p>
          </div>
        </>
      )}
    </div>
  );
}
