// Prompt 16 (D51): the RPC continuation cursor is stored apart from the last event id; legacy
// checkpoints are replayed safely; coverage and start ledgers never move backwards; retention gaps
// are recorded, never guessed. Database rules only (the RPC itself is exercised in apps/web tests).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CIRCLE_TESTNET_USDC, KeoError, sep11 } from '@keo/shared';
import {
  commitEventPage,
  getCursor,
  getStream,
  migrate,
  missingHistory,
  openTestDatabase,
  openStream,
  recordStreamGap,
  type Db,
  type IndexedEvent,
} from '../src/index';

const POT = 'CDLEQ3X5WPPQEZ6UJXZHYUNB2OUD7AAVKRNRDH4IF5NB6FBS5STHE26B';
const H = 'a'.repeat(64);
const ev = (id: string, ledger: number): IndexedEvent => ({
  eventId: id,
  name: 'transfer',
  potAddress: POT,
  tokenContractId: CIRCLE_TESTNET_USDC.contractId,
  asset: sep11(CIRCLE_TESTNET_USDC),
  muxedId: 1n,
  amountBase: 1n,
  ledger,
  txHash: H,
  closedAt: '2026-12-19T12:00:00Z',
});
const fresh = async () => {
  const db = await openTestDatabase();
  await migrate(db);
  return db;
};
const code = async (f: () => Promise<unknown>) => {
  try {
    await f();
    return null;
  } catch (e) {
    return e instanceof KeoError ? e.code : String((e as Error).message).slice(0, 80);
  }
};
const count = async (db: Db) =>
  Number((await db.query<{ n: string }>('select count(*)::text as n from chain_events'))[0]!.n);

test('continuation cursor differs from the last event id and only covering pages move it', async () => {
  const db = await fresh();
  await openStream(db, { network: 'testnet', stream: 's', startLedger: 10, oldestAvailable: 1 });
  let s = (await getStream(db, 'testnet', 's'))!;
  assert.deepEqual(
    [s.lastLedger, s.lastEventId, s.rpcCursor, s.coveredLedger, s.startLedger],
    [10, null, null, 9, 10],
  );
  // First page by ledger from the start ledger: covering; the RPC cursor is not an event id.
  const r1 = await commitEventPage(db, {
    network: 'testnet',
    stream: 's',
    events: [ev('e1', 10), ev('e2', 12)],
    expectedPrevious: { lastLedger: 10, lastEventId: null, rpcCursor: null },
    requestedStartLedger: 10,
    lastLedger: 12,
    lastEventId: 'e2',
    rpcCursor: 'cur-A',
    coveredLedger: 15,
  });
  assert.equal(r1.outcome, 'advanced');
  s = (await getStream(db, 'testnet', 's'))!;
  assert.deepEqual(
    [s.lastLedger, s.lastEventId, s.rpcCursor, s.coveredLedger],
    [12, 'e2', 'cur-A', 15],
  );
  // A page that claims to continue from another cursor is not covering: stored, nothing moves.
  const r2 = await commitEventPage(db, {
    network: 'testnet',
    stream: 's',
    events: [ev('e3', 16)],
    expectedPrevious: { lastLedger: 12, lastEventId: 'e2', rpcCursor: 'cur-A' },
    requestedCursor: 'e2', // the last event id is NOT the continuation
    lastLedger: 16,
    lastEventId: 'e3',
    rpcCursor: 'cur-B',
    coveredLedger: 20,
  });
  assert.equal(r2.outcome, 'unchanged');
  assert.equal((await getStream(db, 'testnet', 's'))!.rpcCursor, 'cur-A');
  // The real continuation: moves position, cursor and coverage together.
  const r3 = await commitEventPage(db, {
    network: 'testnet',
    stream: 's',
    events: [ev('e3', 16), ev('e4', 16)],
    expectedPrevious: { lastLedger: 12, lastEventId: 'e2', rpcCursor: 'cur-A' },
    requestedCursor: 'cur-A',
    lastLedger: 16,
    lastEventId: 'e4',
    rpcCursor: 'cur-C',
    coveredLedger: 21,
  });
  assert.deepEqual([r3.outcome, r3.inserted, r3.duplicates], ['advanced', 1, 1]);
  // Empty continuation: coverage and cursor advance, position stays.
  const r4 = await commitEventPage(db, {
    network: 'testnet',
    stream: 's',
    events: [],
    expectedPrevious: { lastLedger: 16, lastEventId: 'e4', rpcCursor: 'cur-C' },
    requestedCursor: 'cur-C',
    lastLedger: 16,
    lastEventId: 'e4',
    rpcCursor: 'cur-D',
    coveredLedger: 30,
  });
  assert.equal(r4.outcome, 'advanced');
  s = (await getStream(db, 'testnet', 's'))!;
  assert.deepEqual(
    [s.lastLedger, s.lastEventId, s.rpcCursor, s.coveredLedger],
    [16, 'e4', 'cur-D', 30],
  );
  // Stalled: the RPC hands back the cursor it was given and nothing else.
  const r5 = await commitEventPage(db, {
    network: 'testnet',
    stream: 's',
    events: [],
    expectedPrevious: { lastLedger: 16, lastEventId: 'e4', rpcCursor: 'cur-D' },
    requestedCursor: 'cur-D',
    lastLedger: 16,
    lastEventId: 'e4',
    rpcCursor: 'cur-D',
    coveredLedger: 31,
  });
  assert.equal(r5.outcome, 'stalled');
  assert.equal((await getStream(db, 'testnet', 's'))!.coveredLedger, 30);
  // A stale worker holding the previous cursor is refused and stores nothing.
  const before = await count(db);
  assert.equal(
    await code(() =>
      commitEventPage(db, {
        network: 'testnet',
        stream: 's',
        events: [ev('zz', 40)],
        expectedPrevious: { lastLedger: 16, lastEventId: 'e4', rpcCursor: 'cur-C' },
        requestedCursor: 'cur-C',
        lastLedger: 40,
        lastEventId: 'zz',
        rpcCursor: 'cur-Z',
      }),
    ),
    'CURSOR_CONFLICT',
  );
  assert.equal(await count(db), before);
  // The database refuses moving coverage backwards or dropping the cursor without a gap.
  await assert.rejects(
    db.query(`update indexer_cursors set covered_ledger = 5 where stream = 's'`),
    /backwards/,
  );
  await assert.rejects(
    db.query(`update indexer_cursors set rpc_cursor = null where stream = 's'`),
    /never dropped/,
  );
  await assert.rejects(
    db.query(`update indexer_cursors set start_ledger = 1 where stream = 's'`),
    /fixed/,
  );
  await db.close();
});

test('legacy checkpoints (before 0008) are replayed by ledger; duplicates never double-count', async () => {
  const db = await fresh();
  // A Prompt 12-style checkpoint: last event id, no continuation.
  await commitEventPage(db, {
    network: 'testnet',
    stream: 'legacy',
    events: [ev('l1', 50), ev('l2', 50)],
    expectedPrevious: null,
    lastLedger: 50,
    lastEventId: 'l2',
  });
  assert.deepEqual(await getCursor(db, 'testnet', 'legacy'), { lastLedger: 50, lastEventId: 'l2' });
  // The new adapter rescans from the checkpoint ledger: the stored events come back as duplicates.
  const r = await commitEventPage(db, {
    network: 'testnet',
    stream: 'legacy',
    events: [ev('l1', 50), ev('l2', 50), ev('l3', 51)],
    expectedPrevious: { lastLedger: 50, lastEventId: 'l2', rpcCursor: null },
    requestedStartLedger: 50,
    lastLedger: 51,
    lastEventId: 'l3',
    rpcCursor: 'cur-1',
    coveredLedger: 55,
  });
  assert.deepEqual([r.outcome, r.inserted, r.duplicates], ['advanced', 1, 2]);
  const s = (await getStream(db, 'testnet', 'legacy'))!;
  assert.deepEqual(
    [s.lastLedger, s.lastEventId, s.rpcCursor, s.coveredLedger],
    [51, 'l3', 'cur-1', 55],
  );
  // A rescan that only re-reads stored events of the checkpoint ledger keeps the position.
  await commitEventPage(db, {
    network: 'testnet',
    stream: 'legacy2',
    events: [ev('m1', 60), ev('m2', 60)],
    expectedPrevious: null,
    lastLedger: 60,
    lastEventId: 'm2',
  });
  const r2 = await commitEventPage(db, {
    network: 'testnet',
    stream: 'legacy2',
    events: [ev('m1', 60)],
    expectedPrevious: { lastLedger: 60, lastEventId: 'm2', rpcCursor: null },
    requestedStartLedger: 60,
    lastLedger: 60,
    lastEventId: 'm1',
    rpcCursor: 'cur-2',
  });
  assert.equal(r2.outcome, 'advanced'); // the continuation was stored
  assert.deepEqual(await getCursor(db, 'testnet', 'legacy2'), {
    lastLedger: 60,
    lastEventId: 'm2',
  });
  await db.close();
});

test('retention: a start before the oldest ledger, or an expired cursor, is a recorded gap', async () => {
  const db = await fresh();
  const s = await openStream(db, {
    network: 'testnet',
    stream: 'g',
    startLedger: 100,
    oldestAvailable: 400,
  });
  assert.equal(s.gapBeforeLedger, 400);
  assert.equal(s.lastLedger, 400);
  assert.equal(s.startLedger, 100);
  // Re-opening changes nothing.
  assert.deepEqual(
    await openStream(db, { network: 'testnet', stream: 'g', startLedger: 50, oldestAvailable: 1 }),
    await getStream(db, 'testnet', 'g'),
  );
  await commitEventPage(db, {
    network: 'testnet',
    stream: 'g',
    events: [ev('g1', 410)],
    expectedPrevious: { lastLedger: 400, lastEventId: null, rpcCursor: null },
    requestedStartLedger: 400,
    lastLedger: 410,
    lastEventId: 'g1',
    rpcCursor: 'cur-g',
    coveredLedger: 420,
  });
  // Later the cursor falls out of retention: restart at the oldest retained ledger, gap recorded.
  await recordStreamGap(db, { network: 'testnet', stream: 'g', gapBeforeLedger: 900 });
  const after = (await getStream(db, 'testnet', 'g'))!;
  assert.deepEqual(
    [
      after.lastLedger,
      after.lastEventId,
      after.rpcCursor,
      after.gapBeforeLedger,
      after.coveredLedger,
    ],
    [900, null, null, 900, 420],
  );
  const gaps = await db.query<{ details: Record<string, unknown> }>(
    `select details from audit_log where action = 'indexer.history_gap'`,
  );
  assert.deepEqual(
    gaps.map((g) => g.details),
    [{ gapBeforeLedger: 900, firstMissingLedger: 421 }],
  );
  assert.equal(missingHistory(after), true);
  await db.close();
});

test('retention: a limit the stream has already read past is not a gap (F13)', async () => {
  const db = await fresh();
  const open = { network: 'testnet', stream: 'h', startLedger: 6_399_955 } as const;
  const s = await openStream(db, { ...open, oldestAvailable: 6_278_996 });
  assert.equal(s.gapBeforeLedger, null);
  const cur = { lastLedger: 6_399_955, lastEventId: null, rpcCursor: null };
  await commitEventPage(db, {
    network: 'testnet',
    stream: 'h',
    events: [],
    expectedPrevious: cur,
    requestedStartLedger: 6_399_955,
    lastLedger: 6_399_955,
    lastEventId: null,
    rpcCursor: 'cur-h',
    coveredLedger: 6_400_579,
  });
  const before = await getStream(db, 'testnet', 'h');
  for (const oldest of [6_279_620, 6_400_580])
    assert.equal(
      await recordStreamGap(db, { network: 'testnet', stream: 'h', gapBeforeLedger: oldest }),
      false,
    );
  assert.deepEqual(await getStream(db, 'testnet', 'h'), before);
  // One ledger further, exactly one ledger is lost: recorded.
  assert.equal(
    await recordStreamGap(db, { network: 'testnet', stream: 'h', gapBeforeLedger: 6_400_581 }),
    true,
  );
  assert.equal(
    await recordStreamGap(db, { network: 'testnet', stream: 'none', gapBeforeLedger: 5 }),
    false,
  );
  // How a flag reads, whatever wrote it. An unknown start fails closed.
  const reads = (startLedger: number | null, gapBeforeLedger: number | null) =>
    missingHistory({ startLedger, gapBeforeLedger });
  assert.equal(reads(6_399_955, 6_279_620), false);
  assert.equal(reads(100, 100), false);
  assert.equal(reads(100, 101), true);
  assert.equal(reads(null, 5), true);
  assert.equal(reads(100, null), false);
  await db.close();
});
