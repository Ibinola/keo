'use client';

// The money of an ACCOUNT draft (F16, D73): the server works out the test USDC figures and the
// proposed amounts of a currency switch. Nothing here knows a rate. An answer counts only for the
// exact entries it was asked about, so a slow one can never sit beside newer text.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { DisplayCurrency } from '@keo/shared';
import { api, ApiError } from './api';
import { validateStep, type DraftInput } from './draft';
import type { DraftFigures } from './draft-figures';

export type Asked =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; figures: DraftFigures }
  | { status: 'unavailable'; message: string };

const TYPING_MS = 350;

const request = (i: DraftInput, to?: DisplayCurrency) => ({
  type: i.type,
  currency: i.currency,
  amount: i.type === 'flexible' && !to ? '' : i.amount,
  goal: i.type === 'fixed' && !to ? '' : i.goal,
  expectedMembers: i.expectedMembers,
  ...(to ? { to } : {}),
});

function useAsked(
  body: ReturnType<typeof request> | null,
  rateId: string | undefined,
  onReady?: (f: DraftFigures) => void,
): { asked: Asked; retry: () => void } {
  const key = body && JSON.stringify(body);
  const [answer, setAnswer] = useState<{ key: string; asked: Asked } | null>(null);
  const [round, setRound] = useState(0);
  const latest = useRef({ rateId, onReady });
  latest.current = { rateId, onReady };
  const first = useRef(true);
  useEffect(() => {
    if (key === null) return;
    let live = true;
    const settle = (asked: Asked) => live && setAnswer({ key, asked });
    const wait = first.current ? 0 : TYPING_MS;
    first.current = false;
    const t = window.setTimeout(() => {
      api<DraftFigures>('/api/drafts/figures', {
        method: 'POST',
        body: {
          ...(JSON.parse(key) as object),
          ...(latest.current.rateId ? { rateId: latest.current.rateId } : {}),
        },
      }).then(
        (figures) => {
          if (!live) return;
          settle({ status: 'ready', figures });
          latest.current.onReady?.(figures);
        },
        (e: unknown) =>
          settle({
            status: 'unavailable',
            message:
              e instanceof ApiError
                ? e.message
                : 'Something went wrong. What you typed is unchanged.',
          }),
      );
    }, wait);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [key, round]);
  const retry = useCallback(() => {
    setAnswer(null);
    setRound((n) => n + 1);
  }, []);
  const asked: Asked =
    key === null ? { status: 'idle' } : answer?.key === key ? answer.asked : { status: 'loading' };
  return { asked, retry };
}

/** Figures for what is typed now. Idle while practising, or while an entry cannot be read. */
export function useDraftFigures(
  input: DraftInput,
  signedIn: boolean,
  onReady: (f: DraftFigures) => void,
) {
  const readable = signedIn && Object.keys(validateStep(2, input, 0, null)).length === 0;
  return useAsked(readable ? request(input) : null, input.rateId, onReady);
}

/** The proposed entries for a switch to `to`, before anything is changed. */
export function useConversion(input: DraftInput, to: DisplayCurrency | null) {
  return useAsked(to ? request(input, to) : null, input.rateId);
}
