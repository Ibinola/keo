import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHAIN } from '../src/server/chain/policy';
import { potTotals } from './live-probe';

const POT = 'CBKMQIDTNP5XB2QAHEDDNV5OKUADT6Z2V3BSXSDHVCQN7TJ7FUH7DN6P';
const pay = (id: string, member: string | null, amount: bigint) => ({
  id,
  name: 'transfer' as const,
  to: POT,
  contractId: CHAIN.token,
  asset: CHAIN.tokenAsset,
  muxed: member === null ? null : { type: 'ScValU64' as const, value: member },
  amount,
});

test('probe: payouts are reported apart from payments in, never added to them', () => {
  // The P16-minimum run: 1.50 (member 1) + 1.00 (member 2) in, then 2.50 released.
  const t = potTotals(
    {
      transfers: [pay('e1', '1', 15_000_000n), pay('e2', '2', 10_000_000n)],
      releases: [{ id: 'r1', amountBase: 25_000_000n }],
    },
    POT,
    CHAIN,
  );
  assert.equal(t.receivedBase, '25000000');
  assert.equal(t.releasedBase, '25000000');
  assert.equal(t.remainingBase, '0');
  assert.equal(t.payments, 2);
  assert.equal(t.payouts, 1);
  assert.deepEqual(t.byMember, { '1': '15000000', '2': '10000000' });
  assert.equal(t.inconsistent, false);
});

test('probe: late funds after a payout remain; a replayed event counts once', () => {
  const t = potTotals(
    {
      transfers: [pay('e1', '1', 10_000_000n), pay('e1', '1', 10_000_000n), pay('e3', null, 5n)],
      releases: [{ id: 'r1', amountBase: 10_000_000n }],
    },
    POT,
    CHAIN,
  );
  assert.equal(t.receivedBase, '10000005');
  assert.equal(t.releasedBase, '10000000');
  assert.equal(t.remainingBase, '5');
  assert.equal(t.unassignedBase, '5');
});
