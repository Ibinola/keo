// Pure checks for fresh.mjs: argument parsing and the per-session and cross-session assertions.
// No network. Imported by fresh.mjs and test/checks.test.mjs.
import { accumulate, summarize } from '../e3/lib.mjs';
import { parseUnits } from './lib.mjs';

export const MAX_SESSIONS = 5; // each session makes about 14 testnet transactions and 3 Friendbot calls

// `--sessions N`: absent -> 2. Present -> a decimal integer 1..MAX_SESSIONS, else throw.
export function parseSessions(argv) {
  const i = argv.indexOf('--sessions');
  if (i === -1) return 2;
  const v = argv[i + 1];
  if (v === undefined || v.startsWith('--')) throw new Error('--sessions needs a value');
  if (!/^\d+$/.test(v)) throw new Error(`--sessions must be a whole number, got ${v}`);
  const n = Number(v);
  if (n < 1 || n > MAX_SESSIONS)
    throw new Error(`--sessions must be 1 to ${MAX_SESSIONS}, got ${v}`);
  return n;
}

// The scenario every session runs (base units): member 1 pays 5 and 2.5, member 2 pays 1.5,
// one direct transfer of 0.25 to the plain pot address, 3 to an unrelated C address.
export const EXPECTED = {
  settlement: {
    payments: 4,
    total: String(parseUnits('9.25')),
    members: {
      1: { payments: 2, total: String(parseUnits('7.5')) },
      2: { payments: 1, total: String(parseUnits('1.5')) },
    },
    unknownMembers: {},
    unassigned: { payments: 1, total: String(parseUnits('0.25')) },
  },
  foreignAssets: [],
};

export function checkSession(s, code = 'KEOTEST') {
  const fail = [];
  const want = (c, m) => c || fail.push(m);
  want(s.decimals === 7, 'decimals must be 7');
  want(s.symbol === code, `symbol must be ${code}`);
  want(!/USDC/i.test(s.symbol) && !/USDC/i.test(s.name), 'asset must not be called USDC');
  want(
    BigInt(s.before) - BigInt(s.walletAfter) === parseUnits('9.25'),
    'wallet debited exactly 9.25',
  );
  want(BigInt(s.potBal) === parseUnits('9.25'), 'pot holds 9.25');
  want(BigInt(s.cBal) === parseUnits('3'), 'C wallet holds 3');
  const { uniqueEvents, ...rest } = s.summary;
  want(
    JSON.stringify(rest) === JSON.stringify(EXPECTED),
    `accounting differs: ${JSON.stringify(rest)}`,
  );
  return fail;
}

// Every pair of sessions shares no identity, and each session's events add nothing to another's totals.
export function checkIsolation(sessions) {
  const fail = [];
  for (const a of sessions)
    for (const c of sessions) {
      if (a === c) continue;
      if (a.issuer === c.issuer || a.token === c.token || a.pot === c.pot)
        fail.push(`${a.label} and ${c.label} share an identity`);
      const cross = summarize(accumulate(c.evs, new Set(['1', '2']), a.opts)).settlement;
      if (cross.payments !== 0 || cross.total !== '0')
        fail.push(`${c.label} events count in ${a.label}`);
    }
  return fail;
}

// Final verdict. Success needs the requested number of sessions, all executed, and no failures.
export function verdict(requested, sessions) {
  const fail = sessions.flatMap((s) => checkSession(s).map((m) => `${s.label}: ${m}`));
  if (sessions.length === 0) fail.push('no session executed');
  if (sessions.length !== requested) fail.push(`ran ${sessions.length} of ${requested} sessions`);
  fail.push(...checkIsolation(sessions));
  return { ok: fail.length === 0, fail };
}
