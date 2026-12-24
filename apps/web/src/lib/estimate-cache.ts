// Payment estimates a browser has already received (F16, D73), so the review sheet shows the same
// figure at once. None may be shown once its rate is more than 48 hours old. The server says how much
// of that is left, counted here from before the question was sent: a slow answer or a wrong clock on
// the device never adds time.
import type { EstimateAnswer } from './estimates';

export interface KeptAnswer extends EstimateAnswer {
  key: string;
  /** This device's clock just before the server was asked. */
  askedAt: number;
}

/** A clock that was set back since then proves nothing, so that answer is not used either. */
export const stillValid = (a: KeptAnswer, now: number): boolean =>
  a.validForMs === null || (now >= a.askedAt && now - a.askedAt <= a.validForMs);

export function estimateCache() {
  const kept = new Map<string, KeptAnswer>();
  return {
    /** Only a valid estimate is kept. Anything else removes what was there. */
    put(a: KeptAnswer, now: number): void {
      if (a.estimate && stillValid(a, now)) kept.set(a.key, a);
      else kept.delete(a.key);
    },
    get(key: string, now: number): KeptAnswer | null {
      const a = kept.get(key);
      if (!a) return null;
      if (stillValid(a, now)) return a;
      kept.delete(key);
      return null;
    },
  };
}
