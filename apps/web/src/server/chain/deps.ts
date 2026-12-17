import 'server-only';
import { getDb } from '../db';
import { getEnv } from '../env';
import { parseChainConfig } from './config';
import { createRpc } from './rpc';
import type { ChainDeps } from './sponsor';

/** Chain services for route handlers. Missing configuration fails closed (CHAIN_NOT_CONFIGURED). */
export async function getChainDeps(): Promise<ChainDeps> {
  const config = parseChainConfig(getEnv());
  return {
    db: await getDb(),
    rpc: createRpc(config.rpcUrl, config.constants.network),
    config,
    now: () => Math.floor(Date.now() / 1000),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  };
}
