'use client';

// The estimate beside a payment amount, in the currency the member chose (F16, D73). Asked for
// apart from the payment itself: while it is missing, slow or refused, paying works the same.
import { useEffect, useState } from 'react';
import type { DisplayCurrency } from '@keo/shared';
import { api } from '../../lib/api';
import type { Estimate } from '../../lib/estimates';
import { EstimateLine } from '../ui/Estimate';

const TYPING_MS = 300;
/** Answers seen on this page, so the review sheet shows the same figure at once. Asked again anyway. */
const seen = new Map<string, Estimate>();

export function PaymentEstimate({
  collectionId,
  amountBase,
  currency,
}: {
  collectionId: string;
  amountBase: string;
  currency: DisplayCurrency;
}) {
  const key = `${currency}:${amountBase}`;
  const [known, setKnown] = useState<{ key: string; estimate: Estimate | null } | null>(() => {
    const estimate = seen.get(key);
    return estimate ? { key, estimate } : null;
  });
  useEffect(() => {
    let live = true;
    const t = window.setTimeout(() => {
      api<{ estimate: Estimate | null }>(`/api/collections/${collectionId}/estimates`, {
        method: 'POST',
        body: { currency, amountBase },
      }).then(
        ({ estimate }) => {
          if (estimate) seen.set(key, estimate);
          else seen.delete(key);
          if (live) setKnown({ key, estimate });
        },
        () => {
          seen.delete(key);
          if (live) setKnown({ key, estimate: null });
        },
      );
    }, TYPING_MS);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [collectionId, currency, amountBase, key]);
  return known?.key === key ? <EstimateLine e={known.estimate} /> : <>Working out an estimate…</>;
}
