import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyTxEvent,
  newTxRequest,
  reconcile,
  judgeNotFound,
  mayReplace,
  releasesReservation,
  RETENTION_MARGIN_SECONDS,
  KeoError,
  type TxRequest,
  type ReconcileEvidence,
} from '../src/index';

const H = 'cd'.repeat(32);
const SIGNED_AT = 10_000;
const MAX_TIME = 10_300;
const mk = (): TxRequest =>
  newTxRequest({
    id: 'r',
    idempotencyKey: 'k',
    actor: 'u',
    operation: 'factory.create',
    network: 'testnet',
    intent: '{}',
  });
const submitted = (): TxRequest => {
  let r = applyTxEvent(mk(), { type: 'request_authorization' });
  r = applyTxEvent(r, {
    type: 'signed',
    envelope: 'XDR',
    hash: H,
    maxTime: MAX_TIME,
    at: SIGNED_AT,
  });
  r = applyTxEvent(r, { type: 'send_started' });
  return applyTxEvent(r, { type: 'send_unknown', error: 'timeout' });
};
const code = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return (e as KeoError).code;
  }
  return null;
};
const nf = (
  o: Partial<Extract<ReconcileEvidence, { kind: 'not_found' }>> = {},
): ReconcileEvidence => ({
  kind: 'not_found',
  latestLedgerCloseTime: MAX_TIME + 60,
  oldestLedgerCloseTime: SIGNED_AT - RETENTION_MARGIN_SECONDS - 1,
  observedAt: MAX_TIME + 61,
  ...o,
});

test('NOT_FOUND after maxTime expires the request only with proof the node searched the whole window', () => {
  const u = submitted();
  const ok = reconcile(u, nf());
  assert.deepEqual(
    [ok.request.status, ok.action, mayReplace(ok.request), releasesReservation(ok.request.status)],
    ['expired', 'none', true, true],
  );
});

test('missing or insufficient history never expires: retention gap, unknown fields, incoherent evidence', () => {
  const u = submitted();
  const cases: Array<[string, ReconcileEvidence]> = [
    ['retention starts after signing', nf({ oldestLedgerCloseTime: SIGNED_AT + 1 })],
    [
      'retention starts inside the skew margin',
      nf({ oldestLedgerCloseTime: SIGNED_AT - RETENTION_MARGIN_SECONDS + 1 }),
    ],
    ['oldest unknown', nf({ oldestLedgerCloseTime: null })],
    ['oldest after latest', nf({ oldestLedgerCloseTime: MAX_TIME + 999 })],
    ['zero latest', nf({ latestLedgerCloseTime: 0 })],
    ['NaN observed', nf({ observedAt: Number.NaN })],
  ];
  for (const [name, ev] of cases) {
    const r = reconcile(u, ev);
    assert.equal(r.request.status, 'uncertain', name);
    assert.equal(r.action, 'wait', name);
    assert.equal(mayReplace(r.request), false, name);
    assert.equal(releasesReservation(r.request.status), false, name);
  }
  // A request whose signing time or time bound is unknown cannot expire either.
  assert.equal(
    judgeNotFound({ maxTime: MAX_TIME, signedAt: null }, nf() as never).verdict,
    'insufficient',
  );
  assert.equal(
    judgeNotFound({ maxTime: null, signedAt: SIGNED_AT }, nf() as never).verdict,
    'insufficient',
  );
});

test('a lagging or stale node is not proof; the identical envelope is resent only while real time is inside the bound', () => {
  const u = submitted();
  const inside = reconcile(
    u,
    nf({ latestLedgerCloseTime: MAX_TIME - 10, observedAt: MAX_TIME - 5 }),
  );
  assert.deepEqual([inside.request.status, inside.action], ['uncertain', 'resend_identical']);
  const lagging = reconcile(
    u,
    nf({ latestLedgerCloseTime: MAX_TIME - 10, observedAt: MAX_TIME + 500 }),
  );
  assert.deepEqual(
    [lagging.request.status, lagging.action, mayReplace(lagging.request)],
    ['uncertain', 'wait', false],
  );
  const down = reconcile(u, { kind: 'rpc_unavailable', error: 'timeout' });
  assert.deepEqual([down.request.status, down.action], ['uncertain', 'wait']);
});

test('uncertain-to-success recovery: a late found result wins, even after a retention-gap answer', () => {
  let r = reconcile(submitted(), nf({ oldestLedgerCloseTime: SIGNED_AT + 5000 })).request;
  assert.equal(r.status, 'uncertain');
  r = reconcile(r, { kind: 'found', success: true, ledger: 4242, feeCharged: 100n }).request;
  assert.deepEqual(
    [r.status, r.error, r.ledger, r.feeCharged, r.hash],
    ['confirmed', null, 4242, 100n, H],
  );
  assert.ok(r.errorHistory.length >= 1);
  assert.equal(
    code(() => reconcile(r, nf())),
    'TRANSACTION_STATE',
  ); // final stays final
});

test('transaction hashes stay canonical 64-character lowercase hex', () => {
  const a = applyTxEvent(mk(), { type: 'request_authorization' });
  for (const hash of ['192,175', 'AB'.repeat(32), 'ab'.repeat(31), 'ab'.repeat(33), ''])
    assert.equal(
      code(() =>
        applyTxEvent(a, { type: 'signed', envelope: 'X', hash, maxTime: MAX_TIME, at: SIGNED_AT }),
      ),
      'TRANSACTION_INVALID_HASH',
    );
  assert.equal(
    code(() =>
      applyTxEvent(a, { type: 'signed', envelope: 'X', hash: H, maxTime: 5, at: SIGNED_AT }),
    ),
    'TRANSACTION_STATE',
  );
  assert.equal(
    code(() => applyTxEvent(a, { type: 'signed', envelope: 'X', hash: H, maxTime: 0, at: 0 })),
    'TRANSACTION_STATE',
  );
});

test('inclusion evidence is validated; an on-chain failure is final and frees the reservation', () => {
  const u = submitted();
  assert.equal(
    code(() => reconcile(u, { kind: 'found', success: true, ledger: 0, feeCharged: 1n })),
    'TRANSACTION_STATE',
  );
  assert.equal(
    code(() => reconcile(u, { kind: 'found', success: true, ledger: 5, feeCharged: -1n })),
    'TRANSACTION_STATE',
  );
  const f = reconcile(u, { kind: 'found', success: false, ledger: 5, feeCharged: 10n }).request;
  assert.deepEqual(
    [f.status, releasesReservation(f.status), mayReplace(f)],
    ['failed', true, true],
  );
  for (const s of ['prepared', 'submitting', 'submitted', 'uncertain', 'confirmed'] as const)
    assert.equal(releasesReservation(s), false, s);
});
