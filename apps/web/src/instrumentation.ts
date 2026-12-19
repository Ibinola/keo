// Next.js calls register() once per server process. The indexer loop starts only in the Node
// runtime, only when the chain is configured, and not when KEO_INDEXER=off (tests, read-only runs).
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.KEO_INDEXER === 'off') return;
  const { startIndexer } = await import('./server/chain/worker');
  const { getChainDeps } = await import('./server/chain/deps');
  startIndexer(getChainDeps);
}
