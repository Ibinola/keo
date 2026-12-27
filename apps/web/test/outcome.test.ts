// What a person is told when an approval does not come back cleanly (Prompt 19). "Unknown" must stay
// apart from "refused": only the second means that nothing will happen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RateLimitError, toErrorBody } from '@keo/shared';
import { api, ApiError } from '../src/lib/api';
import { approvalFailure, outcomeUnknown } from '../src/lib/outcome';
import { settleUnsure, type Unsure } from '../src/components/contribute/LivePayments';
import { retryText } from '../src/lib/retry';
import { checkResult } from '../src/components/contribute/LivePayments';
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

test('a 24-hour limit ends the review; a short one keeps it open (F11)', () => {
  const kind = (limit: 'short' | 'account' | 'everyone') =>
    approvalFailure(new ApiError(429, 'RATE_LIMITED', 'x', limit), copy).kind;
  assert.deepEqual(
    [kind('short'), kind('account'), kind('everyone')],
    ['throttled', 'refused', 'refused'],
  );
});

test('retry times: seconds when short, a local clock time when long, never too early', () => {
  const now = new Date(2026, 11, 22, 20, 0, 0);
  const until = (h: number, m: number, s: number, day = 22) =>
    (new Date(2026, 11, day, h, m, s).getTime() - now.getTime()) / 1000;
  assert.equal(retryText('short', 41, now), 'Try again in about 41 seconds.');
  assert.equal(retryText('account', until(20, 49, 54), now), 'You can try again from 20:50 today.');
  assert.equal(
    retryText('account', until(20, 0, 0, 23), now),
    'You can try again from 20:00 tomorrow.',
  );
  assert.equal(
    retryText('everyone', until(9, 5, 0, 23), now),
    'A place opens at about 09:05 tomorrow.',
  );
});

test('the server sends the limit and a wait, and the client adds the time to the message', async () => {
  const at = new Date(Date.now() + 40_000);
  const { status, body } = toErrorBody(new RateLimitError('account', at, 10));
  assert.equal(status, 429);
  assert.deepEqual([body.error.code, body.error.limit], ['RATE_LIMITED', 'account']);
  assert.ok(body.error.retryAfterSeconds! >= 39 && body.error.retryAfterSeconds! <= 40);
  assert.equal(new RateLimitError('short', new Date(0), 20).retryAfterSeconds, 1);
  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify(body), { status });
  try {
    await assert.rejects(api('/x', { method: 'POST' }), (e: ApiError) => {
      assert.equal(e.limit, 'account');
      assert.match(e.message, /up to 10 steps per person in 24 hours.*Nothing was sent\./);
      assert.match(e.message, /Try again in about \d+ seconds\.$/);
      assert.doesNotMatch(e.message, /minute/);
      return true;
    });
  } finally {
    globalThis.fetch = real;
  }
});

test('a finished check says what it found: only a match reads as a success (F13)', () => {
  type R = NonNullable<Parameters<typeof checkResult>[0]['reconciliation']>['outcome'];
  const said = (outcome: R | null, status: 'verified' | 'mismatch' | 'unavailable' = 'verified') =>
    checkResult({ verification: { status }, reconciliation: outcome ? { outcome } : null });
  assert.equal(said('reconciled'), 'Checked. The collection matches the network.');
  assert.match(said('history_gap'), /payment history is missing\. Payments stay on hold/);
  assert.match(said('mismatch'), /balance does not match\. Payments stay on hold/);
  assert.match(said('lag'), /^Not confirmed yet/);
  assert.match(said('reconciled', 'mismatch'), /does not match the agreed terms/);
  for (const s of [said('unavailable'), said(null), said('reconciled', 'unavailable')])
    assert.match(s, /could not be completed\. Payments stay on hold/);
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
    mayPay: true,
    archived: false,
    invitation: null,
  };
  assert.equal(accountStatus(facts, true).label, 'Closed');
  const before = summaryFromAccountCollection(facts, false);
  const after = summaryFromAccountCollection(facts, true);
  assert.deepEqual([before.closed, before.next.label], [false, 'View and contribute']);
  assert.deepEqual([after.closed, after.next.label], [true, 'See the result']);
  // Not known whether this member may still pay: nothing is promised.
  for (const mayPay of [undefined, null, false])
    assert.equal(
      summaryFromAccountCollection({ ...facts, mayPay }, false).next.label,
      'View collection',
    );
  assert.deepEqual([after.organizer, after.recipient], ['Dorcas', 'Nafiu']);
});
