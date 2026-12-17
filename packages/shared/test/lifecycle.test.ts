import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  transition,
  isAcceptanceLive,
  assertTermsEditable,
  assertRecipientEditable,
  acceptsContributions,
  payoutStatus,
  releaseDecision,
  decideReceiving,
  newTxRequest,
  applyTxEvent,
  reconcile,
  recordResend,
  mayReplace,
  checkReservation,
  availableForGrants,
  parseServerEnv,
  publicStatus,
  toErrorBody,
  KeoError,
  type CollectionEvent,
  type CollectionState,
  type TxRequest,
  type ReleaseRecord,
} from '../src/index';

const code = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return (e as KeoError).code;
  }
  return null;
};
const walk = (start: CollectionState, evs: CollectionEvent['type'][], self = false) =>
  evs.reduce(
    (s, type) => transition(s, { type } as CollectionEvent, { selfCollection: self }),
    start,
  );

test('someone-else path: invitation, on-chain acceptance, activation', () => {
  assert.equal(
    walk('draft', [
      'send_invitation',
      'submit_acceptance',
      'acceptance_confirmed',
      'submit_activation',
      'activation_confirmed',
    ]),
    'active',
  );
  assert.equal(
    code(() => walk('draft', ['submit_acceptance'])),
    'INVALID_TRANSITION',
  ); // must be invited first
  assert.equal(
    code(() => walk('draft', ['submit_activation'])),
    'INVALID_TRANSITION',
  ); // acceptance precedes activation
});

test('self-collection: no invitation, but the on-chain acceptance is still mandatory', () => {
  assert.equal(
    code(() => walk('draft', ['send_invitation'], true)),
    'INVALID_TRANSITION',
  );
  assert.equal(
    code(() => walk('draft', ['submit_activation'], true)),
    'INVALID_TRANSITION',
  );
  assert.equal(
    walk(
      'draft',
      ['submit_acceptance', 'acceptance_confirmed', 'submit_activation', 'activation_confirmed'],
      true,
    ),
    'active',
  );
  assert.equal(walk('draft', ['submit_acceptance', 'acceptance_failed'], true), 'draft');
});

test('revocation follows D34: live until confirmed; failure keeps it; revoked cannot activate', () => {
  const accepted = walk('draft', ['send_invitation', 'submit_acceptance', 'acceptance_confirmed']);
  assert.equal(isAcceptanceLive(accepted), true);
  const pending = transition(accepted, { type: 'submit_revocation' }, { selfCollection: false });
  assert.equal(pending, 'revocation_pending');
  assert.equal(isAcceptanceLive(pending), true, 'still live while unconfirmed');
  assert.equal(
    transition(pending, { type: 'revocation_failed' }, { selfCollection: false }),
    'accepted',
  );
  const revoked = transition(pending, { type: 'revocation_confirmed' }, { selfCollection: false });
  assert.equal(revoked, 'revoked');
  assert.equal(isAcceptanceLive(revoked), false);
  assert.equal(
    code(() => transition(revoked, { type: 'submit_activation' }, { selfCollection: false })),
    'INVALID_TRANSITION',
  );
});

test('expiry, abandonment and failed activation', () => {
  assert.equal(walk('draft', ['send_invitation', 'approval_expired']), 'approval_expired');
  assert.equal(walk('draft', ['send_invitation', 'abandon']), 'abandoned');
  assert.equal(walk('accepted', ['submit_activation', 'activation_failed']), 'accepted');
  assert.equal(
    code(() => walk('active', ['abandon'])),
    'INVALID_TRANSITION',
  ); // never abandoned after activation
  assert.equal(
    code(() => walk('abandoned', ['send_invitation'])),
    'INVALID_TRANSITION',
  );
});

test('activated terms and recipient cannot be edited; late contributions stay possible', () => {
  for (const s of [
    'invitation_pending',
    'acceptance_pending',
    'accepted',
    'activation_pending',
    'active',
  ] as const)
    assert.equal(code(() => assertTermsEditable(s)) !== null, true, s);
  assertTermsEditable('draft');
  assert.equal(
    code(() => assertRecipientEditable('active')),
    'RECIPIENT_LOCKED',
  );
  assert.equal(acceptsContributions('active'), true);
  assert.equal(acceptsContributions('accepted'), false);
});

test('a positive release is history, not a closing state; pending and uncertain are distinct', () => {
  const r = (status: ReleaseRecord['status'], amount: bigint | null): ReleaseRecord => ({
    id: status,
    status,
    amountBase: amount,
    txHash: null,
  });
  assert.equal(payoutStatus([]), 'none');
  assert.equal(payoutStatus([r('pending', null)]), 'pending');
  assert.equal(payoutStatus([r('uncertain', null)]), 'uncertain');
  assert.equal(payoutStatus([r('confirmed', 10n)]), 'paid');
  assert.equal(payoutStatus([r('confirmed', 0n)]), 'none'); // zero release is not a payout
  assert.equal(payoutStatus([r('failed', 10n)]), 'none');
});

test('D04 release rule', () => {
  const s = { now: 100, deadline: 200, positivePayouts: 0, balanceBase: 5n };
  assert.deepEqual(releaseDecision('organizer', s), {
    allowed: true,
    reason: 'organizer-before-deadline',
  });
  assert.deepEqual(releaseDecision('other', s), {
    allowed: false,
    reason: 'organizer-only-before-deadline',
  });
  assert.equal(releaseDecision('other', { ...s, now: 200 }).allowed, true);
  assert.deepEqual(releaseDecision('other', { ...s, positivePayouts: 1 }), {
    allowed: true,
    reason: 'late-funds',
  });
  assert.deepEqual(releaseDecision('organizer', { ...s, balanceBase: 0n }), {
    allowed: false,
    reason: 'nothing-to-release',
  });
  assert.equal(releaseDecision('other', { ...s, now: 999, balanceBase: 0n }).allowed, false); // zero unlocks nothing
});

test('D33 receiving capability never assumes eligibility', () => {
  assert.equal(decideReceiving(undefined, 1n, 'before-release').status, 'unknown');
  assert.equal(
    decideReceiving({ kind: 'unavailable', reason: 'rpc down' }, 1n, 'before-release').status,
    'unknown',
  );
  assert.deepEqual(decideReceiving({ kind: 'classic', trustline: null }, 1n, 'before-acceptance'), {
    status: 'ineligible',
    reason: 'no-trustline',
  });
  assert.deepEqual(
    decideReceiving({ kind: 'classic', trustline: { authorized: false } }, 1n, 'before-acceptance'),
    { status: 'ineligible', reason: 'not-authorized' },
  );
  assert.deepEqual(
    decideReceiving(
      { kind: 'classic', trustline: { authorized: true, limit: 10n, balance: 9n } },
      5n,
      'before-release',
    ),
    { status: 'ineligible', reason: 'limit-too-low' },
  );
  const ok = decideReceiving(
    { kind: 'classic', trustline: { authorized: true } },
    5n,
    'before-activation',
  );
  assert.equal(ok.status === 'eligible' && /issuer/.test(ok.caveat), true);
  assert.equal(
    decideReceiving({ kind: 'smart-account', deployed: true }, 5n, 'before-release').status,
    'eligible',
  );
  assert.equal(
    decideReceiving({ kind: 'smart-account', deployed: false }, 5n, 'before-release').status,
    'ineligible',
  );
});

const H = 'ab'.repeat(32);
const mk = (): TxRequest =>
  newTxRequest({
    id: 'r1',
    idempotencyKey: 'k1',
    actor: 'u1',
    operation: 'factory.create',
    network: 'testnet',
    intent: '{}',
  });
const submitted = (): TxRequest => {
  let r = applyTxEvent(mk(), { type: 'request_authorization' });
  r = applyTxEvent(r, { type: 'signed', envelope: 'XDR', hash: H, maxTime: 1000, at: 500 });
  r = applyTxEvent(r, { type: 'send_started' });
  return applyTxEvent(r, { type: 'send_accepted' });
};

test('transaction machine: valid hash required; single first send; uncertain is not failure', () => {
  let r = applyTxEvent(mk(), { type: 'request_authorization' });
  assert.equal(
    code(() =>
      applyTxEvent(r, { type: 'signed', envelope: 'X', hash: '192,175', maxTime: 1, at: 1 }),
    ),
    'TRANSACTION_INVALID_HASH',
  );
  r = applyTxEvent(r, { type: 'signed', envelope: 'XDR', hash: H, maxTime: 1000, at: 500 });
  r = applyTxEvent(r, { type: 'send_started' });
  assert.equal(
    code(() => applyTxEvent(r, { type: 'send_started' })),
    'TRANSACTION_STATE',
  );
  const u = applyTxEvent(r, { type: 'send_unknown', error: 'timeout' });
  assert.equal(u.status, 'uncertain');
  assert.equal(mayReplace(u), false);
  assert.equal(mayReplace(r), false);
});

test('uncertain then confirmed: no active error, history kept, fees, ledger and hash exact, no resend', () => {
  const u = applyTxEvent(submitted(), {
    type: 'poll_timeout',
    error: 'not confirmed after 40 polls',
  });
  const { request, action } = reconcile(u, {
    kind: 'found',
    success: true,
    ledger: 99,
    feeCharged: 1234n,
  });
  assert.equal(action, 'none');
  assert.deepEqual(
    [
      request.status,
      request.error,
      request.errorHistory,
      request.ledger,
      request.feeCharged,
      request.hash,
      request.sends,
    ],
    ['confirmed', null, ['not confirmed after 40 polls'], 99, 1234n, H, 1],
  );
});

test('RPC unavailable is never proof of failure; resend only inside the time bound; expiry only after it', () => {
  const u = applyTxEvent(submitted(), { type: 'poll_timeout', error: 't' });
  const down = reconcile(u, { kind: 'rpc_unavailable', error: 'down' });
  assert.deepEqual(
    [down.request.status, down.action, mayReplace(down.request)],
    ['uncertain', 'wait', false],
  );
  const within = reconcile(u, {
    kind: 'not_found',
    latestLedgerCloseTime: 999,
    oldestLedgerCloseTime: 100,
    observedAt: 999,
  });
  assert.deepEqual([within.request.status, within.action], ['uncertain', 'resend_identical']);
  const again = recordResend(within.request);
  assert.deepEqual([again.sends, again.hash, again.envelope], [2, H, 'XDR']);
  const late = reconcile(u, {
    kind: 'not_found',
    latestLedgerCloseTime: 1001,
    oldestLedgerCloseTime: 100,
    observedAt: 1001,
  });
  assert.deepEqual([late.request.status, mayReplace(late.request)], ['expired', true]);
  const onChainFail = reconcile(u, { kind: 'found', success: false, ledger: 5, feeCharged: 10n });
  assert.deepEqual([onChainFail.request.status, mayReplace(onChainFail.request)], ['failed', true]);
  assert.equal(
    mayReplace(reconcile(u, { kind: 'found', success: true, ledger: 1, feeCharged: 1n }).request),
    false,
  );
});

test('cancel and expire only before anything was signed', () => {
  assert.equal(applyTxEvent(mk(), { type: 'cancel' }).status, 'cancelled');
  assert.equal(
    code(() => applyTxEvent(submitted(), { type: 'cancel' })),
    'TRANSACTION_STATE',
  );
  assert.equal(
    code(() =>
      reconcile(mk(), {
        kind: 'not_found',
        latestLedgerCloseTime: 1,
        oldestLedgerCloseTime: 1,
        observedAt: 1,
      }),
    ),
    'TRANSACTION_STATE',
  );
});

test('grant reservation arithmetic honours the floor, limits and one grant per wallet', () => {
  const t = { observedBase: 1000n, floorBase: 200n, committedBase: 300n };
  assert.equal(availableForGrants(t), 500n);
  const rules = { perWalletBase: 100n, walletAlreadyReserved: false };
  checkReservation(t, 100n, rules);
  assert.equal(
    code(() => checkReservation(t, 101n, rules)),
    'GRANT_REFUSED',
  );
  assert.equal(
    code(() => checkReservation(t, 100n, { ...rules, walletAlreadyReserved: true })),
    'GRANT_REFUSED',
  );
  assert.equal(
    code(() => checkReservation({ ...t, committedBase: 750n }, 100n, rules)),
    'GRANT_REFUSED',
  );
  assert.equal(availableForGrants({ observedBase: 10n, floorBase: 200n, committedBase: 0n }), 0n);
});

test('environment: testnet only, names (not values) in errors, safe public status', () => {
  const env = parseServerEnv({ KEO_PGLITE_DIR: '.local/db' });
  assert.deepEqual(publicStatus(env), {
    network: 'testnet',
    environment: 'local',
    database: 'local',
  });
  assert.equal(JSON.stringify(publicStatus(env)).includes('.local'), false);
  let msg = '';
  try {
    parseServerEnv({ STELLAR_NETWORK: 'mainnet', FEE_SPONSOR_SECRET: 'SSECRETVALUE' });
  } catch (e) {
    msg = (e as KeoError).message;
  }
  assert.match(msg, /STELLAR_NETWORK/);
  assert.ok(!msg.includes('mainnet') && !msg.includes('SSECRETVALUE'));
  assert.equal(parseServerEnv({}).STELLAR_NETWORK, 'testnet');
});

test('errors: user-friendly bodies; unknown errors collapse to INTERNAL without detail', () => {
  const b = toErrorBody(new KeoError('INVITATION_EXPIRED', 'row 9'));
  assert.equal(b.status, 410);
  assert.deepEqual(b.body.error.code, 'INVITATION_EXPIRED');
  assert.ok(!JSON.stringify(b).includes('row 9'));
  const u = toErrorBody(new Error('password=hunter2'));
  assert.deepEqual([u.status, u.body.error.code], [500, 'INTERNAL']);
  assert.ok(!JSON.stringify(u).includes('hunter2'));
});

test('expired approvals require fresh consent and a new invitation for another recipient', () => {
  assert.equal(walk('approval_expired', ['submit_acceptance'], true), 'acceptance_pending');
  assert.equal(
    code(() => walk('approval_expired', ['submit_activation'], true)),
    'INVALID_TRANSITION',
  );
  assert.equal(
    code(() => walk('approval_expired', ['submit_acceptance'])),
    'INVALID_TRANSITION',
  );
  assert.equal(
    walk('approval_expired', ['send_invitation', 'submit_acceptance']),
    'acceptance_pending',
  );
});
