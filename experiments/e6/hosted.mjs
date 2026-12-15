// E6 path A: controlled grant of Circle testnet USDC from the experimental treasury to a test wallet.
// The treasury key never enters this process: the project-local Stellar CLI signs with identity `keo-e1`.
// A hosted service would hold the key as a server secret instead (see docs/experiments.md, E6).
// Usage: node hosted.mjs [--wallet C...] [--amount 0.01]
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { GrantLedger, requestGrant, parseUnits, formatUnits, DEFAULT_LIMITS } from './lib.mjs';

const CLI = new URL('../../.tools/bin/stellar', import.meta.url).pathname;
const USDC = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA'; // Circle testnet USDC (E1)
const SOURCE = 'keo-e1';
const arg = (n, d) =>
  process.argv.includes(`--${n}`) ? process.argv[process.argv.indexOf(`--${n}`) + 1] : d;
const WALLET = arg('wallet', 'CDDUJ6Y6K5REUWXRJUYHDJUY34B4XRBLQ62V3RETROM3YJAI2GORDFQH'); // E4 Touch ID wallet
const AMOUNT = parseUnits(arg('amount', '0.01'));
const LOCAL = new URL('./.local/', import.meta.url);
const FILE = new URL('grants.json', LOCAL);

const invoke = (args, send = true) =>
  execFileSync(
    CLI,
    [
      'contract',
      'invoke',
      '--id',
      USDC,
      '--source',
      SOURCE,
      '--network',
      'testnet',
      ...(send ? [] : ['--send=no']),
      '--',
      ...args,
    ],
    {
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  ).toString();
const balanceOf = (id) => BigInt(JSON.parse(invoke(['balance', '--id', id], false).trim()));
const treasuryId = execFileSync(CLI, ['keys', 'address', SOURCE]).toString().trim();
const xlm = async () => {
  const j = await (
    await fetch(`https://horizon-testnet.stellar.org/accounts/${treasuryId}`)
  ).json();
  return j.balances.find((b) => b.asset_type === 'native').balance;
};

const treasury = { balance: () => balanceOf(treasuryId) };
// The CLI prints the transaction hash on stderr.
treasury.send = async (wallet, amount) => {
  const r = spawnSync(
    CLI,
    [
      'contract',
      'invoke',
      '--id',
      USDC,
      '--source',
      SOURCE,
      '--network',
      'testnet',
      '--',
      'transfer',
      '--from',
      treasuryId,
      '--to',
      wallet,
      '--amount',
      String(amount),
    ],
    { encoding: 'utf8' },
  );
  if (r.status !== 0) throw new Error(r.stderr.trim().split('\n').pop());
  const m =
    (r.stderr + r.stdout).match(/transactions\/([0-9a-f]{64})/) ??
    (r.stderr + r.stdout).match(/\b([0-9a-f]{64})\b/);
  return m?.[1] ?? 'unknown';
};

mkdirSync(LOCAL, { recursive: true });
const limits = { ...DEFAULT_LIMITS, amount: AMOUNT, reserveFloor: parseUnits('10') }; // tiny grant, keep 10 USDC untouched
const ledger = new GrantLedger(
  limits,
  existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : undefined,
);
const show = (label, r) =>
  console.log(
    `${label}:`,
    JSON.stringify(r, (_, v) => (typeof v === 'bigint' ? String(v) : v)),
  );

console.log('treasury', treasuryId);
const t0 = await treasury.balance(),
  x0 = await xlm();
const w0 = balanceOf(WALLET);
console.log(
  `treasury USDC ${formatUnits(t0)}  XLM ${x0}\nwallet ${WALLET} USDC before ${formatUnits(w0)}`,
);

const g1 = await requestGrant({ ledger, treasury, wallet: WALLET, ip: '203.0.113.7' });
writeFileSync(FILE, JSON.stringify(ledger.state, null, 2), { mode: 0o600 });
show('grant 1', g1);
const w1 = balanceOf(WALLET);
console.log(`wallet USDC after ${formatUnits(w1)}  (delta ${formatUnits(w1 - w0)})`);
if (g1.ok && w1 - w0 !== AMOUNT) throw new Error('wallet delta differs from grant amount');

// Failure cases (no money moves in any of them)
show(
  'duplicate wallet, other IP',
  await requestGrant({ ledger, treasury, wallet: WALLET, ip: '198.51.100.9' }),
);
show(
  'invalid wallet',
  await requestGrant({ ledger, treasury, wallet: 'GNOTAWALLET', ip: '203.0.113.7' }),
);
const strict = new GrantLedger({ ...limits, reserveFloor: t0 + 1n });
show(
  'treasury below floor',
  await requestGrant({ ledger: strict, treasury, wallet: WALLET, ip: 'x' }),
);
const sim = (() => {
  // real chain-level insufficient balance: simulation only (--send=no), nothing submitted
  try {
    invoke(
      ['transfer', '--from', treasuryId, '--to', WALLET, '--amount', String(t0 * 1000n)],
      false,
    );
    return 'unexpected success';
  } catch (e) {
    return String(e.stderr).trim().split('\n').slice(-3).join(' | ').slice(0, 220);
  }
})();
console.log('on-chain insufficient funds (simulation):', sim);
const noRpc = await requestGrant({
  ledger: new GrantLedger(limits),
  treasury: {
    balance: treasury.balance,
    send: async () => {
      throw new Error('simulated send failure');
    },
  },
  wallet: 'C' + 'B'.repeat(55),
  ip: 'y',
});
show('send failure releases quota', noRpc);

const t1 = await treasury.balance(),
  x1 = await xlm();
console.log(`treasury USDC after ${formatUnits(t1)} (spent ${formatUnits(t0 - t1)})  XLM ${x1}`);
