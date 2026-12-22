// What a person is told when an approval does not come back cleanly (Prompt 19). "Unknown" must stay
// apart from "refused": only the second means that nothing will happen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '../src/lib/api';
import { approvalFailure, outcomeUnknown } from '../src/lib/outcome';
import { settleUnsure, type Unsure } from '../src/components/contribute/LivePayments';
import { accountStatus, summaryFromAccountCollection } from '../src/lib/collections';

const copy = { refused: 'refused', unknown: 'unknown' };

test('a lost connection or an empty server failure leaves the outcome unknown', () => {
  assert.equal(outcomeUnknown(new ApiError(0, 'NETWORK', 'x')), true);
  assert.equal(outcomeUnknown(new ApiError(502, 'INTERNAL', 'x')), true);
  assert.equal(outcomeUnknown(new ApiError(409, 'CONFLICT', 'x')), false);
  assert.equal(outcomeUnknown(new ApiError(503, 'SERVICE_UNAVAILABLE', 'x')), false);
  assert.equal(outcomeUnknown(new Error('x')), false);
});

test('approval failures: cancelled, refused, throttled and unknown stay distinct', () => {
  const cancelled = Object.assign(new Error('x'), { name: 'NotAllowedError' });
  assert.equal(approvalFailure(cancelled, copy).kind, 'cancelled');
  assert.equal(approvalFailure(new ApiError(409, 'CONFLICT', 'no'), copy).text, 'no');
  assert.equal(approvalFailure(new ApiError(429, 'RATE_LIMITED', 'wait'), copy).kind, 'throttled');
  assert.deepEqual(approvalFailure(new ApiError(0, 'NETWORK', 'x'), copy), {
    kind: 'unknown',
    text: 'unknown',
  });
});

test('an unanswered approval is settled only by a server view of that same request', () => {
  const u: Unsure = { kind: 'payment', requestId: 'r1', checked: false };
  type V = Parameters<typeof settleUnsure>[1];
  const view = (requestId: string, state: string) => ({ attempts: [{ requestId, state }] }) as V;
  assert.equal(settleUnsure(null, view('r1', 'submitted')), null);
  assert.deepEqual(settleUnsure(u, view('r1', 'awaiting_approval')), { ...u, checked: true });
  assert.deepEqual(settleUnsure(u, view('other', 'credited')), { ...u, checked: true });
  for (const s of ['submitted', 'uncertain', 'failed', 'credited'])
    assert.equal(settleUnsure(u, view('r1', s)), null, s);
  const r: Unsure = { ...u, kind: 'release' };
  const release = { attempts: [], release: { requests: [{ requestId: 'r1', state: 'sent' }] } };
  assert.equal(settleUnsure(r, release as unknown as V), null);
});

test('a closed collection says so, and names the people involved', () => {
  const facts = {
    id: 'c1',
    title: 'Ward fund',
    state: 'active' as const,
    type: 'minimum' as const,
    deadlineUnix: 1_000,
    roles: { organizer: false, recipient: false, memberNumber: '1' },
    organizerName: 'Dorcas',
    recipientName: 'Nafiu',
    heldBase: 0n,
    payouts: 0,
    pending: false,
    unmatched: false,
    archived: false,
    invitation: null,
  };
  assert.equal(accountStatus(facts, true).label, 'Closed');
  const before = summaryFromAccountCollection(facts, false);
  const after = summaryFromAccountCollection(facts, true);
  assert.deepEqual([before.closed, before.next.label], [false, 'View and contribute']);
  assert.deepEqual([after.closed, after.next.label], [true, 'See the result']);
  assert.deepEqual([after.organizer, after.recipient], ['Dorcas', 'Nafiu']);
});
