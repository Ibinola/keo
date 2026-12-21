// Next.js calls register() once per server process. The indexer loop starts only in the Node
// runtime, only when the chain is configured, and not when KEO_INDEXER=off (tests, read-only runs).
// With NEXT_MANUAL_SIG_HANDLE=true (set in render.yaml) Keo owns shutdown (D58): on SIGTERM it
// stops the indexer, lets leased chain steps that are already running finish (bounded), closes
// the database pool and exits. Anything cut short is still durable: signed envelopes are stored
// before sending and leases expire on their own.
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  if (process.env.NEXT_MANUAL_SIG_HANDLE === 'true') {
    const { installShutdown } = await import('./server/shutdown');
    installShutdown();
  }
  if (process.env.KEO_INDEXER === 'off') return;
  const { startIndexer } = await import('./server/chain/worker');
  const { getChainDeps } = await import('./server/chain/deps');
  startIndexer(getChainDeps);
}
