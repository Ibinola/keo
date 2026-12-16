// Offline regression tests for sponsor submission (Prompt 11 fix: hash conversion, timeout
// reconciliation, no duplicate submission). The RPC client is a fake; nothing touches a network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Account, Keypair, Networks, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import { createSubmitter, txHashHex, HASH_RE } from '../submission.mjs';

const NET = Networks.TESTNET;
function signedTx(maxTime = 2_000_000_000) {
  const kp = Keypair.random();
  const tx = new TransactionBuilder(new Account(kp.publicKey(), '1'), {
    fee: '100',
    networkPassphrase: NET,
    timebounds: { minTime: 0, maxTime },
  })
    .addOperation(Operation.bumpSequence({ bumpTo: '2' }))
    .build();
  tx.sign(kp);
  return tx;
}
function record(tx) {
  return {
    status: 'submitting',
    envelope: tx.toXDR(),
    hash: txHashHex(tx),
    maxTime: Number(tx.timeBounds.maxTime),
  };
}
const success = {
  status: 'SUCCESS',
  ledger: 7,
  returnValue: null,
  resultXdr: { feeCharged: 1234n },
};
function fakeServer(script) {
  const calls = { send: [], get: [] };
  return {
    calls,
    async sendTransaction(tx) {
      calls.send.push(txHashHex(tx));
      return script.send?.(tx) ?? { status: 'PENDING', hash: txHashHex(tx) };
    },
    async getTransaction(h) {
      calls.get.push(h);
      if (!HASH_RE.test(h)) throw new Error('invalid hash'); // what the real RPC does
      return script.get(h, calls.get.length);
    },
  };
}
const opts = (server) => ({ server, network: NET, polls: 3, pollMs: 0, sleep: async () => {} });

test('transaction hashes are 64 lowercase hex characters, never a byte list', () => {
  const tx = signedTx();
  const raw = tx.hash();
  assert.match(txHashHex(tx), HASH_RE);
  assert.equal(txHashHex(tx), Buffer.from(raw).toString('hex'));
  // The Prompt 11 bug: Uint8Array.prototype.toString ignores 'hex'.
  const asUint8 = new Uint8Array(raw);
  assert.match(asUint8.toString('hex'), /^\d+(,\d+)+$/);
  assert.equal(txHashHex({ hash: () => asUint8 }), txHashHex(tx));
  assert.throws(() => txHashHex({ hash: () => new Uint8Array(31) }), /invalid transaction hash/);
});

test('a confirmed submission records success, ledger and fee, polling the real hash', async () => {
  const tx = signedTx();
  const rec = record(tx);
  const s = fakeServer({ get: (h, n) => (n < 2 ? { status: 'NOT_FOUND' } : success) });
  await createSubmitter(opts(s)).send(rec);
  assert.deepEqual([rec.status, rec.ledger, rec.feeCharged], ['success', 7, '1234']);
  assert.ok(s.calls.get.every((h) => h === rec.hash));
});

test('a timeout is uncertain, reports RPC errors, and is reconciled by hash without resending', async () => {
  const tx = signedTx();
  const rec = record(tx);
  let confirmed = false;
  const s = fakeServer({ get: () => (confirmed ? success : { status: 'NOT_FOUND' }) });
  const sub = createSubmitter(opts(s));
  await sub.send(rec);
  assert.equal(rec.status, 'uncertain');
  confirmed = true; // the network included it after all
  await sub.resolve(rec);
  assert.equal(rec.status, 'success');
  assert.equal(s.calls.send.length, 1, 'reconciled by getTransaction, not resubmitted');
  // RPC errors while polling are surfaced, not swallowed.
  const bad = record(signedTx());
  const failing = {
    ...fakeServer({}),
    getTransaction: async () => {
      throw new Error('boom');
    },
  };
  await createSubmitter(opts(failing)).send(bad);
  assert.match(bad.error, /3 RPC errors, last: boom/);
});

test('duplicate submission is refused; expiry is decided only after the time bound', async () => {
  const tx = signedTx(1_000);
  const rec = record(tx);
  const s = fakeServer({ get: () => ({ status: 'NOT_FOUND', latestLedgerCloseTime: '999' }) });
  const sub = createSubmitter(opts(s));
  await sub.send(rec);
  await assert.rejects(sub.send(rec), /duplicate submission refused/);
  assert.equal(s.calls.send.length, 1);
  // Within the time bound: the identical envelope is resent (same hash), nothing re-signed.
  await sub.resolve(rec);
  assert.deepEqual(s.calls.send, [rec.hash, rec.hash]);
  // After it: expired, never included, no further send.
  const late = fakeServer({ get: () => ({ status: 'NOT_FOUND', latestLedgerCloseTime: '1001' }) });
  await createSubmitter(opts(late)).resolve(rec);
  assert.equal(rec.status, 'expired');
  assert.equal(late.calls.send.length, 0);
  // A record without a valid hash, or whose hash does not match its envelope, is never sent.
  await assert.rejects(
    createSubmitter(opts(s)).send({ ...record(signedTx()), hash: '192,175' }),
    /valid hash/,
  );
  await assert.rejects(
    createSubmitter(opts(s)).send({ ...record(signedTx()), hash: rec.hash }),
    /does not match the envelope/,
  );
});

test('an RPC-reported hash that differs from ours is treated as uncertain', async () => {
  const rec = record(signedTx());
  const s = fakeServer({
    send: () => ({ status: 'PENDING', hash: 'ab'.repeat(32) }),
    get: () => success,
  });
  await createSubmitter(opts(s)).send(rec);
  assert.equal(rec.status, 'uncertain');
  assert.match(rec.error, /differs/);
});

test('an uncertain request later confirmed has no active error and keeps its history', async () => {
  const rec = record(signedTx());
  let confirmed = false;
  const s = fakeServer({
    get: () => (confirmed ? { ...success, ledger: 99 } : { status: 'NOT_FOUND' }),
  });
  const sub = createSubmitter(opts(s));
  await sub.send(rec);
  assert.equal(rec.status, 'uncertain');
  assert.match(rec.error, /not confirmed after 3 polls/);
  const hash = rec.hash;
  confirmed = true;
  await sub.resolve(rec);
  assert.equal(rec.status, 'success');
  assert.equal(rec.error, null, 'success has no active error');
  assert.equal(rec.errorHistory.length, 1);
  assert.match(rec.errorHistory[0], /not confirmed after 3 polls/);
  assert.deepEqual([rec.ledger, rec.feeCharged, rec.hash], [99, '1234', hash]);
  assert.equal(rec.sends, 1);
  assert.equal(s.calls.send.length, 1, 'recovery never submitted a second time');
  assert.ok(s.calls.get.every((h) => h === hash));
});
