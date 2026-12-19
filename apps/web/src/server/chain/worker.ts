// In-process indexer loop (Prompt 16, D51). The web server is the single owner of the local PGlite
// directory, so the worker runs inside it rather than as a second process. One loop per process
// (a registered globalThis key survives Next's separate bundles). Polls about every 5 s; any
// unavailable pass or error doubles the wait up to 60 s. Reads only: it never signs or sends.
import { KeoError } from '@keo/shared';
import { activePots, getStream } from '@keo/db';
import type { ChainDeps } from './sponsor';
import {
  ensureFactoryStream,
  ensurePotStream,
  potStream,
  syncAll,
  type StreamPass,
} from './indexer';
import { verifyCollectionPot } from './verify';

export const POLL_MS = 5_000;
export const MAX_BACKOFF_MS = 60_000;

const KEY = Symbol.for('keo.web.indexer');
type Holder = { [KEY]?: { stop: () => void } };

/**
 * One pass: opens the factory stream at its deployment ledger, opens a stream for each active pot
 * that verifies (from its registry creation ledger, so no earlier payment is skipped), then reads
 * every opened stream. A pot that fails verification gets no stream and stays read-only.
 */
export async function indexOnce(deps: ChainDeps): Promise<StreamPass[]> {
  await ensureFactoryStream(deps, deps.config.constants.factoryLedger);
  for (const p of await activePots(deps.db)) {
    if (await getStream(deps.db, 'testnet', potStream(p.potAddress))) continue;
    const v = await verifyCollectionPot(deps, p.collectionId).catch(() => null);
    if (v) await ensurePotStream(deps, v.pot, v.createdLedger);
  }
  return syncAll(deps);
}

/** The next wait after a pass: back off on any failure, poll again soon after more pages. */
export function nextDelay(previous: number, passes: StreamPass[] | null): number {
  if (passes === null || passes.some((p) => p.outcome === 'unavailable'))
    return Math.min(MAX_BACKOFF_MS, Math.max(POLL_MS, previous * 2));
  if (passes.some((p) => p.outcome === 'more')) return 500;
  return POLL_MS;
}

/** Starts the loop once per process. Missing chain configuration stops it quietly. */
export function startIndexer(getDeps: () => Promise<ChainDeps>): void {
  const holder = globalThis as Holder;
  if (holder[KEY]) return;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  holder[KEY] = {
    stop: () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      holder[KEY] = undefined;
    },
  };
  let delay = POLL_MS;
  const tick = async () => {
    if (stopped) return;
    let passes: StreamPass[] | null = null;
    try {
      passes = await indexOnce(await getDeps());
    } catch (e) {
      if (e instanceof KeoError && e.code === 'CHAIN_NOT_CONFIGURED') {
        holder[KEY]?.stop();
        return;
      }
      // Logged by code only: no URLs, keys or payloads.
      console.warn('[indexer] pass failed:', e instanceof KeoError ? e.code : 'error');
    }
    delay = nextDelay(delay, passes);
    if (!stopped) timer = setTimeout(tick, delay);
    timer?.unref?.();
  };
  timer = setTimeout(tick, 1_000);
  timer.unref?.();
}
