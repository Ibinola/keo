// Deterministic regression tests for fresh.mjs (no network). Fixtures use the identities recorded in
// the 16 Dec E6 run; events are synthetic but shaped like the normalised RPC events fresh.mjs builds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accumulate, summarize } from '../../e3/lib.mjs';
import { parseSessions, checkSession, checkIsolation, verdict, MAX_SESSIONS } from '../checks.mjs';
import { parseUnits } from '../lib.mjs';

const RUN = [
  {
    label: 'session 1',
    issuer: 'GBJWTMV5XN47AIPOI5XMTOXZASOB7BLR2VIXB27PUDWML45NRLJ3JZHE',
    token: 'CDFXZ6XRCNMJZYZTIBNZE7XSGUUJF2JOMOBU67LLOQFMJT7QWBU2WQAP',
    pot: 'CBMM5D3MZ3J5J3SUN4X6JCLSKXDW55TFR2NA3XCLO3GQTZZZGX7TF7AU',
    wallet: 'GDGZJVQGKWSKJ3JJ5KSQ3MBFL6J7UBMT6ZS7DLBQC4L4KBC66XEGK6OI',
    cWallet: 'CBBUML2U4BMBRD7GWTHMPQ2XJSV3RT34RNG3OSV53TLW4E7HKYRCQACY',
  },
  {
    label: 'session 2',
    issuer: 'GAPL3U63RTNWH7PALE4C47DFIQBLI6JYKMC5DBWX2XQQJ7YWKPTF7YBK',
    token: 'CCUMI2RRPIWQTZI2IGNQOMYBGQ2F4W73PMCWFP7QXFOF5ZX3NRY53RTO',
    pot: 'CACQBCVOFX6XKWGXMG2YY4Z7C45FX664635JL6X65UFWUDW6B5YJIP5A',
    wallet: 'GCEZMONJBQ2HA3MKJ4CVAB56MBVT66V4ILSJU7RPK6CB4FGINM6SSAHQ',
    cWallet: 'CDJCGGTUGR2TYMUJMXKVDKSLSZ5XWCFIJ7KW5OORXPZXJ54TDLJJ6WPM',
  },
];

function build(r, tag) {
  const asset = `KEOTEST:${r.issuer}`;
  const ev = (i, to, amount, member) => ({
    id: `${tag}-${i}`,
    contractId: r.token,
    name: 'transfer',
    from: r.wallet,
    to,
    asset,
    amount: String(parseUnits(amount)),
    muxed: member ? { type: 'ScValU64', value: member } : null,
  });
  const evs = [
    ev(1, r.pot, '5', '1'),
    ev(2, r.pot, '2.5', '1'),
    ev(3, r.pot, '1.5', '2'),
    ev(4, r.pot, '0.25'),
    ev(5, r.cWallet, '3'),
  ];
  const opts = { token: r.token, asset, pot: r.pot };
  const summary = summarize(accumulate(evs, new Set(['1', '2']), opts));
  return {
    ...r,
    evs,
    opts,
    summary,
    decimals: 7,
    symbol: 'KEOTEST',
    name: asset,
    before: String(parseUnits('100')),
    walletAfter: String(parseUnits('90.75')),
    potBal: String(parseUnits('9.25')),
    cBal: String(parseUnits('3')),
  };
}
const sessions = () => RUN.map((r, i) => build(r, 1000 + i));

test('--sessions parsing: default 2, strict values', () => {
  assert.equal(parseSessions([]), 2);
  assert.equal(parseSessions(['--other', 'x']), 2);
  assert.equal(parseSessions(['--sessions', '1']), 1);
  assert.equal(parseSessions(['--sessions', String(MAX_SESSIONS)]), MAX_SESSIONS);
  for (const bad of [
    [],
    ['--x'],
    ['0'],
    ['-1'],
    ['1.5'],
    ['abc'],
    [''],
    ['2e1'],
    [String(MAX_SESSIONS + 1)],
    ['  2'],
  ])
    assert.throws(() => parseSessions(['--sessions', ...bad]), undefined, JSON.stringify(bad));
});

test('per-member amounts, payment counts and unassigned total are asserted', () => {
  const [s] = sessions();
  assert.deepEqual(s.summary.settlement.members, {
    1: { payments: 2, total: '75000000' },
    2: { payments: 1, total: '15000000' },
  });
  assert.deepEqual(s.summary.settlement.unassigned, { payments: 1, total: '2500000' });
  assert.deepEqual(checkSession(s), []);
});

test('any accounting or balance deviation fails the session', () => {
  const s = sessions()[0];
  const drop = {
    ...s,
    summary: summarize(accumulate(s.evs.slice(1), new Set(['1', '2']), s.opts)),
  };
  assert.ok(checkSession(drop).some((m) => m.startsWith('accounting differs')));
  const dup = {
    ...s,
    summary: summarize(
      accumulate([...s.evs, { ...s.evs[3], id: 'new' }], new Set(['1', '2']), s.opts),
    ),
  };
  assert.ok(checkSession(dup).length > 0, 'extra unassigned payment must fail');
  assert.ok(checkSession({ ...s, potBal: '92499999' }).includes('pot holds 9.25'));
  assert.ok(checkSession({ ...s, symbol: 'USDC' }).length >= 1);
  assert.ok(checkSession({ ...s, decimals: 6 }).includes('decimals must be 7'));
});

test('cross-session isolation holds for the recorded run and catches leaks', () => {
  const ss = sessions();
  assert.deepEqual(checkIsolation(ss), []);
  const leak = { ...ss[1], evs: [...ss[1].evs, { ...ss[0].evs[0], id: 'leak' }] };
  assert.ok(checkIsolation([ss[0], leak]).some((m) => m.includes('events count in session 1')));
  assert.ok(checkIsolation([ss[0], { ...ss[1], token: ss[0].token }]).length > 0);
});

test('verdict never passes with zero or too few sessions', () => {
  assert.equal(verdict(2, []).ok, false);
  assert.ok(verdict(2, []).fail.includes('no session executed'));
  assert.equal(verdict(2, sessions().slice(0, 1)).ok, false);
  assert.equal(verdict(2, sessions()).ok, true);
});
