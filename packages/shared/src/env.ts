// Typed, validated environment (server side). Reports only variable NAMES on failure, never values.
// Testnet only until separately approved: any other network is a configuration error.
import { z } from 'zod';
import { KeoError } from './errors';

export const TESTNET_PASSPHRASE = 'Test SDF Network ; September 2015';

const optionalUrl = z.preprocess((v) => (v === '' ? undefined : v), z.url().optional());
const optionalStr = z.preprocess((v) => (v === '' ? undefined : v), z.string().optional());

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  KEO_APP_ENV: z.enum(['local', 'hosted']).default('local'),
  STELLAR_NETWORK: z.literal('testnet').default('testnet'),
  STELLAR_NETWORK_PASSPHRASE: z.literal(TESTNET_PASSPHRASE).default(TESTNET_PASSPHRASE),
  STELLAR_RPC_URL: optionalUrl,
  // Local PGlite directory (explicit local development database) or a hosted Postgres URL.
  KEO_PGLITE_DIR: optionalStr,
  DATABASE_URL: optionalStr,
  // Hosted PostgreSQL transport: verify (TLS, full certificate checks; default) or off (only for
  // a private-network host such as Render's internal address, or loopback).
  KEO_DATABASE_TLS: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.enum(['verify', 'off']).optional(),
  ),
  KEO_DATABASE_POOL_MAX: z.preprocess(
    (v) => (v === '' || v === undefined ? undefined : Number(v)),
    z.number().int().min(1).max(20).optional(),
  ),
  // Operational switches (D57): "off" stops NEW grants or NEW sponsored transactions at once,
  // independently. Recovery of already signed transactions continues.
  KEO_GRANTS: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['on', 'off']).optional()),
  KEO_SPONSORSHIP: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.enum(['on', 'off']).optional(),
  ),
  // Daily reference rates (D73): "off" stops Keo asking the provider. Stored rates stay usable until
  // they are 48 hours old. The address can only be replaced locally, by one on this computer (tests).
  KEO_RATES: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['on', 'off']).optional()),
  KEO_RATES_URL: optionalUrl,
  // Client address for abuse limits: only behind a proxy you control (1), counting this many
  // trusted proxies from the right of X-Forwarded-For (default 1).
  KEO_TRUST_PROXY: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['0', '1']).optional()),
  KEO_PROXY_HOPS: z.preprocess(
    (v) => (v === '' || v === undefined ? undefined : Number(v)),
    z.number().int().min(1).max(5).optional(),
  ),
  // Passkeys (WebAuthn). Local defaults: RP ID localhost, origins http://localhost:3000 and :3100.
  // Hosted: all three are explicit and validated by parseWebAuthnConfig (auth.ts).
  KEO_WEBAUTHN_RP_ID: optionalStr,
  KEO_WEBAUTHN_RP_NAME: optionalStr,
  KEO_WEBAUTHN_ORIGINS: optionalStr,
  // Privileged secrets: optional here, required only by the milestone that uses them.
  FEE_SPONSOR_SECRET: optionalStr,
  TEST_FUNDS_TREASURY_SECRET: optionalStr,
  // 32 random bytes, base64: encrypts signed envelopes at rest (AES-256-GCM).
  KEO_ENVELOPE_KEY: optionalStr,
});

export type ServerEnv = z.infer<typeof schema>;

export function parseServerEnv(source: Record<string, string | undefined>): ServerEnv {
  const r = schema.safeParse(source);
  if (!r.success) {
    const names = [...new Set(r.error.issues.map((i) => String(i.path[0] ?? 'env')))];
    throw new KeoError('CONFIG_INVALID', `invalid or unsupported variables: ${names.join(', ')}`);
  }
  return r.data;
}

/** Safe to return from a public endpoint: no secrets, hosts or paths. */
export function publicStatus(env: ServerEnv) {
  return {
    network: env.STELLAR_NETWORK,
    environment: env.KEO_APP_ENV,
    database: env.DATABASE_URL
      ? 'hosted-configured'
      : env.KEO_APP_ENV === 'local'
        ? 'local'
        : 'not-configured',
  } as const;
}
