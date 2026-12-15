// Deterministic regression tests for E3 accounting. No network. Run: node --test experiments/e3/test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { accumulate, summarize, POT } from '../lib.mjs';

const real = JSON.parse(readFileSync(new URL('../events.sample.json', import.meta.url), 'utf8'));
const known = new Set(['1', '2', '3']);
const FOREIGN = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC'; // synthetic: native XLM contract on testnet
const foreignEvent = {
  id: '9999999999999999999-0000000000',
  eventIndex: 0,
  ledger: 6270100,
  txHash: 'f'.repeat(64),
  contractId: FOREIGN,
  name: 'transfer',
  from: real[0].from,
  to: POT,
  asset: 'native',
  amount: '10000000',
  muxed: { type: 'ScValU64', value: '1' },
};
const sum = (events, k = known) => summarize(accumulate(events, k));

test('real E2/E3 events reconcile to the on-chain pot balance', () => {
  const s = sum(real);
  assert.equal(s.settlement.total, '16325000');
  assert.equal(s.settlement.payments, 5);
  assert.deepEqual(s.settlement.members, {
    1: { payments: 2, total: '200000' },
    2: { payments: 1, total: '200000' },
    3: { payments: 1, total: '300000' },
  });
  assert.deepEqual(s.settlement.unassigned, { payments: 1, total: '15625000' });
  assert.deepEqual(s.foreignAssets, []);
});

test('foreign assets never change settlement totals or counts', () => {
  const base = sum(real);
  const withForeign = sum([...real, foreignEvent]);
  assert.deepEqual(withForeign.settlement, base.settlement);
  assert.deepEqual(withForeign.foreignAssets, [
    { contractId: FOREIGN, asset: 'native', payments: 1, rawAmount: '10000000' },
  ]);
});

test('a foreign asset with a member muxed id is not credited to that member', () => {
  assert.deepEqual(sum([foreignEvent]).settlement.members, {});
});

test('replay leaves every category, count and total unchanged', () => {
  const unregistered = new Set(['1', '2']); // member 3 becomes unknown-member
  const events = [...real, foreignEvent];
  const once = sum(events, unregistered);
  const replayed = sum([...events, ...events.slice().reverse(), ...events], unregistered);
  assert.deepEqual(replayed, once);
  assert.deepEqual(once.settlement.unknownMembers, { 3: { payments: 1, total: '300000' } });
  assert.equal(once.settlement.unassigned.payments, 1);
  assert.equal(once.settlement.total, '16325000');
});

test('non-numeric muxed ids are unassigned, not members', () => {
  const memo = { ...real[1], id: 'x-1', muxed: { type: 'ScValString', value: '1' } };
  const s = sum([memo]);
  assert.deepEqual(s.settlement.members, {});
  assert.deepEqual(s.settlement.unassigned, { payments: 1, total: '100000' });
});

test('events to another address are ignored', () => {
  const other = { ...real[1], id: 'x-2', to: 'C'.padEnd(56, 'A') };
  assert.equal(sum([other]).settlement.payments, 0);
});
