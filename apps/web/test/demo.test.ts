import { test } from 'node:test';
import assert from 'node:assert/strict';
import { progressBps } from '@keo/shared';
import { weddingDemo } from '../src/lib/demo';

test('preview figures are the fixture figures computed by shared accounting', () => {
  const d = weddingDemo();
  assert.equal(d.registered, 20);
  assert.equal(d.contributors, 19);
  assert.equal(d.meeting, 18);
  assert.equal(d.belowMinimum, 1);
  assert.equal(d.awaiting, 1);
  assert.equal(d.payments, 20);
  assert.deepEqual(d.facts, {
    type: 'minimum',
    expected: 20,
    joined: 20,
    contributed: 19,
    completed: 18,
  });
  assert.equal(progressBps(d.facts), 9000);
  assert.equal(d.minimumEstimates.NGN, '₦2,000');
  const org = d.roles.organizer;
  assert.equal(org.collected, '33.75 test USDC');
  assert.equal(org.collectedEstimates.NGN, '₦54,000');
  assert.equal(org.released, '0.00 test USDC');
  assert.deepEqual(Object.keys(org.collectedEstimates), ['NGN', 'GBP', 'USD', 'EUR']);
  const by = (n: string) => org.members!.find((m) => m.name === n)!;
  assert.equal(by('Obinna').status, 'Below minimum');
  assert.equal(by('Hauwa').status, 'Awaiting contribution');
  assert.equal(by('Yusuf').payments, 2);
});

test('each role sees only its projection', () => {
  const { roles } = weddingDemo();
  assert.ok(roles.organizer.members?.length === 20);
  for (const r of ['contributor', 'recipient', 'public'] as const)
    assert.equal(roles[r].members, undefined, `${r} must not see member amounts`);
  assert.equal(roles.contributor.own?.name, 'Yusuf');
  assert.equal(roles.recipient.own, undefined);
  assert.equal(roles.public.participants, undefined, 'visitors see totals only');
  assert.equal(roles.public.collected, roles.organizer.collected);
});
