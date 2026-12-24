import 'server-only';
import { getDb } from '../db';
import { getEnv } from '../env';
import { DEFAULT_RPC, parseChainConfig } from './config';
import type { AffordabilityDeps } from './affordability';
import { CHAIN } from './policy';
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

/** Whether this server can take network steps at all (reads the configuration only). */
export function chainConfigured(): boolean {
  try {
    parseChainConfig(getEnv());
    return true;
  } catch {
    return false;
  }
}

/** Everything a fee reading needs, and nothing that can sign or pay. */
export async function getAffordabilityDeps(): Promise<AffordabilityDeps> {
  const env = getEnv();
  return {
    db: await getDb(),
    rpc: createRpc(env.STELLAR_RPC_URL ?? DEFAULT_RPC, CHAIN.network),
    config: { constants: CHAIN },
    now: () => Math.floor(Date.now() / 1000),
    sponsorship: env.KEO_SPONSORSHIP !== 'off',
    configured: chainConfigured(),
  };
}
