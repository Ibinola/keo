import { activeLeases } from '@keo/db';
import { closeDb } from './db';
import { stopIndexer } from './chain/worker';

/** Upper bound for draining; Render's maxShutdownDelaySeconds (60) leaves headroom. */
export const DRAIN_MS = 40_000;

export async function shutdown(signal: 'SIGTERM' | 'SIGINT'): Promise<void> {
  console.info(`[keo] ${signal}: draining`);
  const limit = new Promise((r) => setTimeout(r, DRAIN_MS).unref());
  await Promise.race([
    (async () => {
      await stopIndexer();
      while (activeLeases.size > 0) await Promise.allSettled([...activeLeases]);
    })(),
    limit,
  ]);
  await closeDb();
  console.info(`[keo] ${signal}: stopped (${activeLeases.size} unfinished)`);
  process.exit(signal === 'SIGTERM' ? 0 : 130);
}

/** Registers the drain for SIGTERM and SIGINT (Node runtime only; see instrumentation.ts). */
export function installShutdown(): void {
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  process.once('SIGINT', () => void shutdown('SIGINT'));
}
