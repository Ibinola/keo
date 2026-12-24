'use client';

// The estimate beside a payment amount, in the currency the member chose (F16, D73). Asked for
// apart from the payment itself: while it is missing, slow or refused, paying works the same.
import { useEffect, useState } from 'react';
import type { DisplayCurrency } from '@keo/shared';
import { api } from '../../lib/api';
import { estimateCache, stillValid, type KeptAnswer } from '../../lib/estimate-cache';
import type { EstimateAnswer } from '../../lib/estimates';
import { EstimateLine } from '../ui/Estimate';

const TYPING_MS = 300;
/** A timer can stand still while a device sleeps, so the clock is looked at this often. */
const LOOK_MS = 15_000;
/** Answers seen on this page, so the review sheet shows the same figure at once. Asked again anyway. */
const seen = estimateCache();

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
  const [answer, setAnswer] = useState<KeptAnswer | null>(() => seen.get(key, Date.now()));
  const [round, setRound] = useState(0);
  useEffect(() => {
    let live = true;
    const t = window.setTimeout(() => {
      const askedAt = Date.now();
      const settle = (a: EstimateAnswer) => {
        const kept = { ...a, key, askedAt };
        seen.put(kept, Date.now());
        if (live) setAnswer(kept);
      };
      api<EstimateAnswer>(`/api/collections/${collectionId}/estimates`, {
        method: 'POST',
        body: { currency, amountBase },
      }).then(settle, () => settle({ estimate: null, validForMs: null }));
    }, TYPING_MS);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [collectionId, currency, amountBase, key, round]);
  // When the rate behind the figure gets too old, the figure goes and the server is asked again.
  useEffect(() => {
    if (!answer || answer.validForMs === null) return;
    const look = () => {
      if (stillValid(answer, Date.now())) return;
      setAnswer(null);
      setRound((n) => n + 1);
    };
    const every = window.setInterval(look, LOOK_MS);
    const left = answer.askedAt + answer.validForMs - Date.now() + 1;
    const soon = left < LOOK_MS ? window.setTimeout(look, left) : undefined;
    document.addEventListener('visibilitychange', look);
    window.addEventListener('pageshow', look);
    return () => {
      window.clearInterval(every);
      window.clearTimeout(soon);
      document.removeEventListener('visibilitychange', look);
      window.removeEventListener('pageshow', look);
    };
  }, [answer]);
  // Looked at again on every render: opening the review must not bring an old figure back.
  return answer?.key === key && stillValid(answer, Date.now()) ? (
    <EstimateLine e={answer.estimate} />
  ) : (
    <>Working out an estimate…</>
  );
}
