// In-process indexer loop (Prompt 16, D51). One loop per process (a registered globalThis key
// survives Next's separate bundles). Polls about every 5 s; any unavailable pass or error doubles
// the wait up to 60 s. Reads only: it never signs or sends. Hosted (D56): every pass holds the
// durable `indexer` lease, so when an old and a new server overlap during a deploy only one
// indexes; the other skips that pass. Pages and cursors still commit atomically with event-id
// uniqueness (D25), so even an overlapping pass could not count an event twice.
import { KeoError } from '@keo/shared';
import { activePots, getStream, PROCESS_ID, releaseLease, tryAcquireLease } from '@keo/db';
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
type Holder = { [KEY]?: { stop: () => Promise<void> } };
export const INDEXER_LEASE = 'indexer';
const LEASE_MS = 120_000;

/** One pass under the indexer lease; 'skipped' when another process holds it (nothing done). */
export async function leasedPass(deps: ChainDeps): Promise<StreamPass[] | null | 'skipped'> {
  const holder = `${PROCESS_ID}:indexer`;
  const token = await tryAcquireLease(deps.db, INDEXER_LEASE, holder, LEASE_MS);
  if (token === null) return 'skipped';
  try {
    return await indexOnce(deps);
  } finally {
    await releaseLease(deps.db, INDEXER_LEASE, holder, token).catch(() => undefined);
  }
}

/** Stops this process's loop and waits for a running pass to finish (graceful shutdown). */
export async function stopIndexer(): Promise<void> {
  await (globalThis as Holder)[KEY]?.stop();
}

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
  let running: Promise<void> = Promise.resolve();
  holder[KEY] = {
    stop: async () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      holder[KEY] = undefined;
      await running;
    },
  };
  let delay = POLL_MS;
  const tick = async () => {
    if (stopped) return;
    let passes: StreamPass[] | null = null;
    let done: () => void = () => undefined;
    running = new Promise((r) => (done = r));
    try {
      const out = await leasedPass(await getDeps());
      passes = out === 'skipped' ? [] : out;
    } catch (e) {
      if (e instanceof KeoError && e.code === 'CHAIN_NOT_CONFIGURED') {
        done();
        void holder[KEY]?.stop();
        return;
      }
      // Logged by code only: no URLs, keys or payloads.
      console.warn('[indexer] pass failed:', e instanceof KeoError ? e.code : 'error');
    }
    done();
    delay = nextDelay(delay, passes);
    if (!stopped) timer = setTimeout(tick, delay);
    timer?.unref?.();
  };
  timer = setTimeout(tick, 1_000);
  timer.unref?.();
}
