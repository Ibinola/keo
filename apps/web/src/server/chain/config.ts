// Chain configuration for the sponsor, the treasury and envelope encryption (Prompt 15). Secrets
// come only from the server environment; missing or unsafe configuration fails closed with
// CHAIN_NOT_CONFIGURED. Values are never logged or returned; only public keys leave this module.
import { createHash } from 'node:crypto';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { KeoError, type ServerEnv } from '@keo/shared';
import { CHAIN, type ChainConstants } from './policy';

export interface ChainConfig {
  constants: ChainConstants;
  rpcUrl: string;
  sponsor: Keypair;
  /** Only for test-USDC grants (D19); null when not configured (grants then fail closed). */
  treasury: Keypair | null;
  envelopeKey: Buffer;
  /** D57 operational switches: false stops NEW sponsored transactions or NEW grants. */
  sponsorship: boolean;
  grants: boolean;
}

export const DEFAULT_RPC = 'https://soroban-testnet.stellar.org';

const secret = (v: string | undefined, name: string): Keypair => {
  if (!v || !StrKey.isValidEd25519SecretSeed(v))
    throw new KeoError('CHAIN_NOT_CONFIGURED', `${name} missing or invalid`);
  return Keypair.fromSecret(v);
};

/** Parses the chain configuration. Throws CHAIN_NOT_CONFIGURED naming variables, never values. */
export function parseChainConfig(env: ServerEnv): ChainConfig {
  const sponsor = secret(env.FEE_SPONSOR_SECRET, 'FEE_SPONSOR_SECRET');
  const treasury = env.TEST_FUNDS_TREASURY_SECRET
    ? secret(env.TEST_FUNDS_TREASURY_SECRET, 'TEST_FUNDS_TREASURY_SECRET')
    : null;
  // D19: the grant treasury and the fee sponsor are separate identities.
  if (treasury && treasury.publicKey() === sponsor.publicKey())
    throw new KeoError('CHAIN_NOT_CONFIGURED', 'sponsor and treasury must differ');
  const raw = env.KEO_ENVELOPE_KEY ?? '';
  const key = Buffer.from(raw, 'base64');
  if (!/^[A-Za-z0-9+/]{43}=$/.test(raw) || key.length !== 32)
    throw new KeoError('CHAIN_NOT_CONFIGURED', 'KEO_ENVELOPE_KEY must be 32 bytes, base64');
  return {
    constants: CHAIN,
    rpcUrl: env.STELLAR_RPC_URL ?? DEFAULT_RPC,
    sponsor,
    treasury,
    envelopeKey: key,
    sponsorship: env.KEO_SPONSORSHIP !== 'off',
    grants: env.KEO_GRANTS !== 'off',
  };
}

/** Rate-limit key for a client: a hash, so connection addresses are never stored. */
export const clientKeyHash = (clientKey: string) =>
  createHash('sha256').update(`keo:client:v1:${clientKey}`).digest('hex');
