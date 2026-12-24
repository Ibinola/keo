// The daily reference rate (F16, D73): one provider answer a day, stored once and shared by every
// visitor. Nothing here is on the path of a payment or a payout, and the rates themselves never
// leave the server: callers get finished figures (lib/estimates.ts, draft-figures.ts).
import {
  FX_MAX_AGE_MS,
  fxDue,
  fxUsable,
  KeoError,
  parseProviderRates,
  RATE_PROVIDER,
  type FxSnapshot,
  type ServerEnv,
} from '@keo/shared';
import { fxById, latestFx, saveFx, setFxTurn, takeFxTurn, type Db } from '@keo/db';

export interface RateDeps {
  db: Db;
  /** Where to ask, or null when asking is switched off. */
  endpoint: string | null;
  now: () => Date;
  fetch: typeof fetch;
}

const ASK_TIMEOUT_MS = 5_000;
const MAX_ANSWER = 65_536;
/** Never sooner than this after an answer, even if the provider repeats an old one. */
const AFTER_ANSWER_MS = 60 * 60_000;
/**
 * After no answer or an unusable one: sooner when there is nothing to fall back on, since someone is
 * waiting to convert. After "too many requests" the provider blocks for 20 minutes.
 */
export const AFTER_FAILURE_MS = 10 * 60_000;
export const NOTHING_STORED_MS = 2 * 60_000;
export const AFTER_BLOCK_MS = 30 * 60_000;

/** The provider's address. Only a local server may use another one, and only on this computer. */
export function ratesEndpoint(
  env: Pick<ServerEnv, 'KEO_APP_ENV' | 'KEO_RATES' | 'KEO_RATES_URL'>,
): string | null {
  if (env.KEO_RATES === 'off') return null;
  if (!env.KEO_RATES_URL) return RATE_PROVIDER.endpoint;
  const { hostname } = new URL(env.KEO_RATES_URL);
  if (env.KEO_APP_ENV !== 'local' || !['127.0.0.1', 'localhost', '[::1]'].includes(hostname))
    throw new KeoError('CONFIG_INVALID', 'KEO_RATES_URL is for local tests only');
  return env.KEO_RATES_URL;
}

async function ask(d: RateDeps, endpoint: string): Promise<void> {
  const now = d.now();
  const later = (ms: number) => new Date(d.now().getTime() + ms);
  const stored = await latestFx(d.db);
  const retry = stored && fxUsable(stored, now) ? AFTER_FAILURE_MS : NOTHING_STORED_MS;
  if (!(await takeFxTurn(d.db, now, later(retry)))) return;
  try {
    const res = await d.fetch(endpoint, {
      signal: AbortSignal.timeout(ASK_TIMEOUT_MS),
      cache: 'no-store',
      redirect: 'error',
      headers: { accept: 'application/json' },
    });
    if (res.status === 429) {
      await setFxTurn(d.db, later(AFTER_BLOCK_MS));
      throw new KeoError('RATE_UNAVAILABLE', 'provider limit');
    }
    if (!res.ok) throw new KeoError('RATE_UNAVAILABLE', `provider status ${res.status}`);
    const body = await res.text();
    if (body.length > MAX_ANSWER) throw new KeoError('INVALID_RATE', 'answer too large');
    const fx = parseProviderRates(body, d.now());
    await saveFx(d.db, fx);
    // The planned time, but inside the 48 hours this answer lasts and never at once.
    const planned = Math.min(Date.parse(fx.nextUpdateAt), Date.parse(fx.updatedAt) + FX_MAX_AGE_MS);
    await setFxTurn(d.db, new Date(Math.max(planned, later(AFTER_ANSWER_MS).getTime())));
  } catch (e) {
    // The last good answer stays. The reason goes to the log, never the answer's text.
    console.warn(
      '[keo] daily rate not updated:',
      e instanceof KeoError ? (e.detail ?? e.code) : ((e as Error)?.name ?? 'error'),
    );
  }
}

// One request at a time per database. On globalThis: Next.js bundles routes separately.
const KEY = Symbol.for('keo.web.fx');
type Holder = { [KEY]?: WeakMap<Db, Promise<void>> };
const asking = ((globalThis as Holder)[KEY] ??= new WeakMap());

/** Asks the provider if it is Keo's turn. Never throws. */
export function refreshFx(d: RateDeps): Promise<void> {
  const { endpoint } = d;
  if (endpoint === null) return Promise.resolve();
  const running = asking.get(d.db);
  if (running) return running;
  const p = ask(d, endpoint)
    .catch((e: unknown) => console.warn('[keo] daily rate not updated:', (e as Error)?.name))
    .finally(() => asking.delete(d.db));
  asking.set(d.db, p);
  return p;
}

/**
 * The newest usable snapshot, or null. When a newer one is due it is fetched in the background and
 * the stored one still answers. Only with nothing usable does the caller wait, at most `waitMs`.
 */
export async function currentFx(d: RateDeps, waitMs = ASK_TIMEOUT_MS): Promise<FxSnapshot | null> {
  const stored = await latestFx(d.db);
  const now = d.now();
  if (stored && !fxDue(stored, now)) return stored;
  const refreshed = refreshFx(d);
  if (stored && fxUsable(stored, now)) return stored;
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([refreshed, new Promise<void>((r) => (timer = setTimeout(r, waitMs)))]);
  clearTimeout(timer);
  const fresh = await latestFx(d.db);
  return fresh && fxUsable(fresh, d.now()) ? fresh : null;
}

/** The snapshot a draft was last shown with, while it may still be used. */
export async function keptFx(
  d: Pick<RateDeps, 'db' | 'now'>,
  id: string | undefined,
): Promise<FxSnapshot | null> {
  const fx = id === undefined ? null : await fxById(d.db, id);
  return fx && fxUsable(fx, d.now()) ? fx : null;
}
