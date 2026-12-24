// The parts of `npm run demo` that decide what the app may see. Pure where possible, so the rules
// (no inherited configuration, no signing keys, a free port) are tested in scripts/test.
import { connect, createServer } from 'node:net';

export const DEMO_FIRST_PORT = 3000;

/** What the operating system and terminal need. Everything else in the shell is dropped. */
const SYSTEM = [
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'SHELL',
  'LANG',
  'LC_ALL',
  'TERM',
  'NO_COLOR',
  'TMPDIR',
  'TMP',
  'TEMP',
  'SYSTEMROOT',
  'WINDIR',
  'COMSPEC',
  'PATHEXT',
  'APPDATA',
  'LOCALAPPDATA',
  'USERPROFILE',
];

/** Blank rather than absent: a set variable also wins over any value in a .env file. */
const NEVER = [
  'FEE_SPONSOR_SECRET',
  'TEST_FUNDS_TREASURY_SECRET',
  'KEO_ENVELOPE_KEY',
  'DATABASE_URL',
  'KEO_DATABASE_TLS',
  'KEO_DATABASE_POOL_MAX',
  'KEO_TRUST_PROXY',
  'KEO_PROXY_HOPS',
  'KEO_WEBAUTHN_RP_ID',
  'KEO_WEBAUTHN_RP_NAME',
  'NEXT_PUBLIC_APP_ORIGIN',
  'KEO_DESIGN_PREVIEW',
  'STELLAR_RPC_URL',
  'KEO_RATES_URL',
];

/** The complete environment of the demo app. Nothing outside SYSTEM is inherited. */
export function demoEnv(shell, port, databaseDir) {
  const env = {};
  for (const [key, value] of Object.entries(shell))
    if (value !== undefined && SYSTEM.includes(key.toUpperCase())) env[key] = value;
  for (const key of NEVER) env[key] = '';
  return {
    ...env,
    // Next.js applies .env files unless this says it already has. With it, none are applied.
    __NEXT_PROCESSED_ENV: 'true',
    NEXT_TELEMETRY_DISABLED: '1',
    NODE_ENV: 'production',
    KEO_APP_ENV: 'local',
    KEO_PGLITE_DIR: databaseDir,
    KEO_WEBAUTHN_ORIGINS: `http://localhost:${port}`,
    STELLAR_NETWORK: 'testnet',
    STELLAR_NETWORK_PASSPHRASE: 'Test SDF Network ; September 2015',
    KEO_INDEXER: 'off',
    KEO_SPONSORSHIP: '',
    KEO_GRANTS: 'off',
    KEO_RATES: 'off', // the demo needs no network, so nothing asks for exchange rates
  };
}

/** `range` is package.json's engines.node, always ">=x.y.z" here. */
export function nodeIsSupported(version, range) {
  const parts = (v) =>
    v
      .replace(/^[^\d]*/, '')
      .split('.')
      .map(Number);
  const [a, b] = [parts(version), parts(range)];
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return true;
}

/** A port the caller insists on, or null to search. Throws on anything that is not a port. */
export function portArg(args, fromEnv) {
  const at = args.findIndex((a) => a === '--port' || a.startsWith('--port='));
  const raw = at < 0 ? fromEnv : args[at].includes('=') ? args[at].split('=')[1] : args[at + 1];
  if (at < 0 && (raw === undefined || raw === '')) return null;
  const port = Number(raw);
  if (!/^\d+$/.test(raw ?? '') || port < 1024 || port > 65535)
    throw new Error('The port must be a number from 1024 to 65535.');
  return port;
}

const answers = (port, host) =>
  new Promise((r) => {
    const s = connect({ port, host });
    const done = (v) => {
      s.destroy();
      r(v);
    };
    s.setTimeout(500, () => done(false));
    s.once('connect', () => done(true));
    s.once('error', () => done(false));
  });

const binds = (port) =>
  new Promise((r) => {
    const s = createServer();
    s.once('error', () => r(false));
    s.listen(port, '127.0.0.1', () => s.close(() => r(true)));
  });

/** Free on both loopback addresses: browsers may try either one for "localhost". */
export const portIsFree = async (port) =>
  !(await answers(port, '127.0.0.1')) && !(await answers(port, '::1')) && (await binds(port));

/** The wanted port if free, or the first free one from 3000; null when there is none. */
export async function freePort(wanted, first = DEMO_FIRST_PORT) {
  if (wanted !== null) return (await portIsFree(wanted)) ? wanted : null;
  for (let port = first; port < first + 50; port++) if (await portIsFree(port)) return port;
  return null;
}
