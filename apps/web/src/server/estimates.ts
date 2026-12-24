import 'server-only';
// The running server's daily rate for pages and routes (D73). An estimate is an extra: it never
// fails a page or a step, and never holds one up for long.
import { cache } from 'react';
import type { FxSnapshot } from '@keo/shared';
import { estimateOf, type Estimate } from '../lib/estimates';
import { getDb } from './db';
import { getEnv } from './env';
import { currentFx, ratesEndpoint, type RateDeps } from './rates';

const PAGE_WAIT_MS = 1_500;

export const ratesDeps = async (): Promise<RateDeps> => ({
  db: await getDb(),
  endpoint: ratesEndpoint(getEnv()),
  now: () => new Date(),
  fetch,
});

/** Once per request: every estimate on one page comes from the same snapshot. */
export const pageFx = cache(async (): Promise<FxSnapshot | null> => {
  try {
    return await currentFx(await ratesDeps(), PAGE_WAIT_MS);
  } catch (e) {
    console.warn('[keo] no daily rate for this page:', (e as Error)?.name);
    return null;
  }
});

/** The naira estimate of an agreed amount, for a step that has no currency choice of its own. */
export const nairaEstimate = async (base: string): Promise<Estimate | null> =>
  estimateOf(await pageFx(), BigInt(base), 'NGN');
