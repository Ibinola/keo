// Provider answers for tests (F16, D73). The shape is the documented one of ExchangeRate-API's Open
// Access; every number is made up. No test asks the real provider.
import {
  FX_MAX_AGE_MS,
  parseProviderRates,
  type DisplayCurrency,
  type FxSnapshot,
} from '@keo/shared';
import { saveFx, type Db } from '@keo/db';
import { computeEconomics, rateFor, type DraftInput } from '../src/lib/draft';
import type { ConfirmedFigures } from '../src/lib/draft-figures';
import type { RateDeps } from '../src/server/rates';

/** The old demo figures, so tests about other rules keep their round amounts. */
export const ROUND = { USD: 1, NGN: 1600, GBP: 0.8, EUR: 0.92 };
export const MONDAY = { USD: 1, NGN: 1500.5, GBP: 0.75, EUR: 0.9 };
export const TUESDAY = { USD: 1, NGN: 1623.123456789, GBP: 0.76543, EUR: 0.95 };

const unix = (d: Date) => Math.floor(d.getTime() / 1000);

export function providerAnswer(
  updated: Date,
  rates: Record<string, unknown> = MONDAY,
  over: Record<string, unknown> = {},
): Record<string, unknown> {
  const next = new Date(updated.getTime() + 24 * 3_600_000 + 7 * 60_000);
  return {
    result: 'success',
    provider: 'https://www.exchangerate-api.com',
    documentation: 'https://www.exchangerate-api.com/docs/free',
    terms_of_use: 'https://www.exchangerate-api.com/terms',
    time_last_update_unix: unix(updated),
    time_last_update_utc: updated.toUTCString(),
    time_next_update_unix: unix(next),
    time_next_update_utc: next.toUTCString(),
    time_eol_unix: 0,
    base_code: 'USD',
    rates: { AED: 3.67, ...rates },
    ...over,
  };
}

export async function seedFx(
  db: Db,
  updated: Date,
  rates: Record<DisplayCurrency, number> = ROUND,
): Promise<FxSnapshot> {
  const fx = parseProviderRates(JSON.stringify(providerAnswer(updated, rates)), updated);
  await saveFx(db, fx);
  const [row] = await db.query<{ id: string }>(
    'select id from fx_snapshots where updated_at = $1',
    [fx.updatedAt],
  );
  return { ...fx, id: row!.id };
}

/** A draft input shown with a stored rate, and the figures its organizer would have on screen. */
export async function shown(
  db: Db,
  input: DraftInput,
  now: number,
): Promise<{ input: DraftInput; confirmed: ConfirmedFigures }> {
  // Tests that start from an older schema have no rate table: dollars need none.
  const [t] = await db.query<{ there: boolean }>(
    `select to_regclass('fx_snapshots') is not null as there`,
  );
  if (!t!.there) {
    const usd = { ...input, currency: 'USD' as const, amount: '1.25' };
    const eco = computeEconomics(usd, rateFor(usd, null, new Date(now))!);
    return { input: usd, confirmed: { amountBase: eco.amountBase!.toString(), goalBase: null } };
  }
  const fx = await seedFx(db, new Date(Math.floor(now / 1000) * 1000 - HOUR));
  const rate = rateFor(input, fx, new Date(now))!;
  let confirmed: ConfirmedFigures = { amountBase: null, goalBase: null };
  try {
    const eco = computeEconomics(input, rate);
    confirmed = {
      amountBase: eco.amountBase?.toString() ?? null,
      goalBase: eco.goalBase?.toString() ?? null,
    };
  } catch {
    // An entry with an error has no figures.
  }
  return { input: { ...input, rateId: fx.id }, confirmed };
}

export type Reply = Record<string, unknown> | string | number | Error;

/** A server's rate dependencies with a scripted provider. A number is an HTTP status. */
export function scripted(db: Db, start: Date, replies: Reply[] = []) {
  const log: string[] = [];
  const clock = { now: start };
  const deps: RateDeps = {
    db,
    endpoint: 'https://provider.test/v6/latest/USD',
    now: () => clock.now,
    fetch: (async (url: string | URL) => {
      log.push(String(url));
      await new Promise((r) => setTimeout(r, 5));
      const r = replies.shift() ?? new Error('no more answers');
      if (r instanceof Error) throw r;
      if (typeof r === 'number') return new Response('{}', { status: r });
      return new Response(typeof r === 'string' ? r : JSON.stringify(r));
    }) as typeof fetch,
  };
  return { deps, log, clock, replies };
}

export const HOUR = 3_600_000;
export { FX_MAX_AGE_MS };
