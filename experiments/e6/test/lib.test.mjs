import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseUnits, formatUnits, GrantLedger, requestGrant, DEFAULT_LIMITS } from '../lib.mjs';

const W = (n) => 'C' + String.fromCharCode(64 + n).padStart(55, 'A');
const L = { ...DEFAULT_LIMITS, amount: 50n, reserveFloor: 100n };
const treasury = (bal, fail) => {
  const t = {
    bal,
    sent: [],
    balance: async () => t.bal,
    send: async (w, a) => {
      if (fail) throw new Error('boom');
      t.sent.push([w, a]);
      t.bal -= a;
      return 'h' + t.sent.length;
    },
  };
  return t;
};

test('amounts are exact integers', () => {
  assert.equal(parseUnits('0.1'), 1000000n);
  assert.equal(parseUnits('1'), 10000000n);
  assert.equal(parseUnits('0.0000001'), 1n);
  assert.equal(formatUnits(1n), '0.0000001');
  assert.equal(formatUnits(183075000n), '18.3075000');
  for (const bad of ['0.00000001', '-1', '1e3', '', '.5', '1.', 'NaN', 5])
    assert.throws(() => parseUnits(bad));
  // 0.1 + 0.2 style sums stay exact
  assert.equal(parseUnits('0.1') + parseUnits('0.2'), parseUnits('0.3'));
  assert.equal(parseUnits(formatUnits(123456789n)), 123456789n);
});

test('a wallet is granted once; the duplicate gets the first hash and sends nothing', async () => {
  const ledger = new GrantLedger(L),
    t = treasury(1000n);
  const a = await requestGrant({ ledger, treasury: t, wallet: W(1), ip: '1.1.1.1' });
  const b = await requestGrant({ ledger, treasury: t, wallet: W(1), ip: '2.2.2.2' });
  assert.equal(a.ok, true);
  assert.deepEqual([b.ok, b.reason, b.hash], [false, 'duplicate-wallet', 'h1']);
  assert.equal(t.sent.length, 1);
});

test('concurrent requests for one wallet send once', async () => {
  const ledger = new GrantLedger(L),
    t = treasury(1000n);
  const rs = await Promise.all(
    [1, 2, 3].map(() => requestGrant({ ledger, treasury: t, wallet: W(1), ip: 'x' })),
  );
  assert.equal(rs.filter((r) => r.ok).length, 1);
  assert.equal(t.sent.length, 1);
});

test('per-IP and global daily limits, and they expire after 24h', async () => {
  const ledger = new GrantLedger({ ...L, perIpPerDay: 2, globalPerDay: 3 }),
    t = treasury(10_000n);
  const go = (n, ip, now) => requestGrant({ ledger, treasury: t, wallet: W(n), ip, now });
  assert.ok((await go(1, 'a', 0)).ok && (await go(2, 'a', 1)).ok);
  assert.equal((await go(3, 'a', 2)).reason, 'ip-limit');
  assert.ok((await go(4, 'b', 3)).ok);
  assert.equal((await go(5, 'c', 4)).reason, 'global-limit');
  assert.ok((await go(5, 'c', 86_400_001 + 3)).ok);
});

test('treasury floor: refuses before the reserve would be spent, counting pending grants', async () => {
  const ledger = new GrantLedger(L),
    t = treasury(200n); // 200 - 50 = 150 >= 100 ok; then 150 - 50 = 100 ok; then 50 < 100
  assert.ok((await requestGrant({ ledger, treasury: t, wallet: W(1), ip: 'a' })).ok);
  assert.ok((await requestGrant({ ledger, treasury: t, wallet: W(2), ip: 'b' })).ok);
  const r = await requestGrant({ ledger, treasury: t, wallet: W(3), ip: 'c' });
  assert.equal(r.reason, 'treasury-low');
  assert.equal(t.bal, 100n);
});

test('failed send frees the wallet and quota; invalid wallets refused', async () => {
  const ledger = new GrantLedger({ ...L, perIpPerDay: 1 });
  const bad = await requestGrant({
    ledger,
    treasury: treasury(1000n, true),
    wallet: W(1),
    ip: 'a',
  });
  assert.equal(bad.reason, 'send-failed');
  const t = treasury(1000n);
  assert.ok((await requestGrant({ ledger, treasury: t, wallet: W(1), ip: 'a' })).ok);
  assert.equal(
    (await requestGrant({ ledger, treasury: t, wallet: 'nope', ip: 'a' })).reason,
    'invalid-wallet',
  );
});
