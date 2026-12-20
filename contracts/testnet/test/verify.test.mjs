// Offline tests for the read-only deployment verifier and the evidence file rules (Prompt 10).
// No network and no SDK: run with `npm run test:deployment`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as V from '../verify-lib.mjs';
import { runId, uniqueRunId, evidenceName, createRunWriter } from '../evidence-files.mjs';

const here = (p) => new URL(p, import.meta.url);
const load = (p) => JSON.parse(readFileSync(here(p), 'utf8'));
const manifest = load('../deployments.json');
const active = manifest.deployments.findLast((d) => d.status === 'active');
const { files } = V.loadEvidence(active, (f) => load(`../${f}`));
const { deployment, acceptance } = files;
const X = V.expectations(active, files);

const rec = { run: 'r', label: 'pay', hash: 'ab'.repeat(32), ledger: 100, feeCharged: '6718' };
const ok = { status: 'SUCCESS', ledger: 100, feeCharged: 6718 };
const hz = { found: true, successful: true, ledger: 100, feeCharged: '6718' };

test('amounts are exact integer base units', () => {
  assert.equal(V.toBaseUnits('0.1500000'), 1_500_000n);
  assert.equal(V.toBaseUnits('51.6328067'), 516_328_067n);
  assert.equal(V.toBaseUnits('3'), 30_000_000n);
  assert.equal(V.toBaseUnits('-0.0000001'), -1n);
  assert.throws(() => V.toBaseUnits('0.00000001'), /at most 7 decimals/);
  assert.throws(() => V.toBaseUnits('1e3'));
  assert.equal(V.formatUnits(516_328_067n), '51.6328067');
  assert.equal(V.formatUnits(300n), '0.0000300');
  assert.equal(V.formatUnits(-1n), '-0.0000001');
});

test('fees stay separate per run; the combined total is reported apart', () => {
  const f = V.feeTotals(X.runs);
  const by = Object.fromEntries(f.runs.map((r) => [r.id, r]));
  assert.equal(by['deploy-2026-12-16'].stroops, 849_619_285n);
  assert.equal(by['acceptance-2026-12-16-interrupted'].stroops, 300n);
  assert.equal(by['acceptance-2026-12-16-interrupted'].status, 'interrupted');
  assert.equal(by['acceptance-2026-12-16'].stroops, 516_328_067n);
  assert.equal(by['acceptance-2026-12-16'].count, 20);
  assert.equal(by['passkey-2026-12-16'].stroops, 852_740n, 'two sponsored wallet deployments');
  assert.equal(by['passkey-2026-12-16-factory'].stroops, 14_111_595n);
  assert.equal(by['passkey-2026-12-16-factory'].count, 4);
  assert.equal(by['app-2026-12-17'].stroops, 32_320_295n);
  assert.equal(by['app-2026-12-20-abandoned'].stroops, 4_153_164n);
  assert.equal(by['app-2026-12-20'].stroops, 49_688_957n);
  assert.equal(by['app-2026-12-20'].count, 13);
  assert.equal(f.combined.count, 57);
  assert.equal(
    f.combined.stroops,
    849_619_285n +
      300n +
      516_328_067n +
      852_740n +
      14_111_595n +
      32_320_295n +
      4_153_164n +
      49_688_957n,
  );
  // The historical file's own total covers its complete run only.
  assert.equal(BigInt(acceptance.feesTotalStroops), by['acceptance-2026-12-16'].stroops);
});

test('a transaction is verified only when a source confirms success, ledger and fee', () => {
  assert.equal(V.checkTransaction(rec, ok, hz).status, V.VERIFIED);
  const viaHorizon = V.checkTransaction(rec, { status: 'NOT_FOUND', oldestLedger: 500 }, hz);
  assert.equal(viaHorizon.status, V.VERIFIED);
  assert.match(viaHorizon.detail, /\(horizon\)/);
});

test('expired history and network errors are unavailable, never verified', () => {
  const r = V.checkTransaction(
    rec,
    { status: 'NOT_FOUND', oldestLedger: 500 },
    { error: 'fetch failed' },
  );
  assert.equal(r.status, V.UNAVAILABLE);
  assert.match(r.detail, /outside rpc retention; horizon error/);
  assert.equal(V.checkTransaction(rec, null, null).status, V.UNAVAILABLE);
  assert.equal(
    V.checkTransaction(rec, { error: 'timeout' }, { found: false, elderLedger: 200 }).status,
    V.UNAVAILABLE,
  );
});

test('contradictions fail even when another source confirms', () => {
  const fail = (r, h) => assert.equal(V.checkTransaction(rec, r, h).status, V.FAILED);
  fail({ ...ok, status: 'FAILED' }, hz);
  fail(ok, { ...hz, ledger: 101 });
  fail(ok, { ...hz, feeCharged: '6719' });
  fail(ok, { ...hz, successful: false });
  // Missing where the source holds that ledger's history is a contradiction, not a gap.
  fail({ status: 'NOT_FOUND', oldestLedger: 50 }, null);
  fail(null, { found: false, elderLedger: 50 });
});

test('live state: unchanged verifies, later activity is allowed, regressions fail', () => {
  const end = { released: '3500000', payouts: 2, balance: '0' };
  const live = (c) => V.checkLiveState('A', end, { ...end, ...c }).status;
  assert.equal(live({}), V.VERIFIED);
  assert.equal(live({ balance: 10n }), V.CHANGED, 'a later payment');
  assert.equal(live({ released: 3_600_000n, payouts: 3 }), V.CHANGED, 'a later release');
  assert.equal(live({ released: 3_400_000n }), V.FAILED, 'released total fell');
  assert.equal(live({ payouts: 1 }), V.FAILED, 'payout count fell');
  assert.equal(live({ released: 3_600_000n }), V.FAILED, 'more released without a payout');
  assert.equal(live({ payouts: 3 }), V.FAILED, 'a payout without an amount');
  assert.equal(
    V.checkLiveState(
      'B',
      { released: 0, payouts: 0, balance: 0 },
      { released: 0, payouts: 1, balance: 0 },
    ).status,
    V.FAILED,
  );
});

test('reconciliation classifies payments and flags payouts to anyone but the recipient', () => {
  const pot = 'CPOT';
  const asset = 'USDC:GISSUER';
  const usdc = {
    asset_type: 'credit_alphanum4',
    asset_code: 'USDC',
    asset_issuer: 'GISSUER',
    type: 'transfer',
  };
  const t = [
    ...V.horizonTransfers('1', [
      { ...usdc, from: 'GM1', to: pot, amount: '0.1500000', destination_muxed_id: '1' },
    ]),
    ...V.horizonTransfers('2', [
      { ...usdc, from: 'GM2', to: pot, amount: '0.1000000', destination_muxed_id: '2' },
    ]),
    ...V.horizonTransfers('3', [{ ...usdc, from: 'GX', to: pot, amount: '0.0500000' }]),
    ...V.horizonTransfers('4', [
      { ...usdc, from: 'GM9', to: pot, amount: '0.0100000', destination_muxed_id: '9' },
    ]),
    ...V.horizonTransfers('5', [
      { asset_type: 'native', type: 'transfer', from: 'GX', to: pot, amount: '5' },
    ]),
    ...V.horizonTransfers('6', [{ ...usdc, from: pot, to: 'GREC', amount: '0.3100000' }]),
    ...V.horizonTransfers('7', null),
  ];
  const opts = { pot, recipient: 'GREC', token: 'CUSDC', asset, known: new Set(['1', '2']) };
  const r = V.reconcilePot([...t, ...t], opts); // every transfer twice: replay-safe by id
  assert.equal(r.summary.settlement.total, '3100000');
  assert.equal(r.summary.settlement.payments, 4);
  assert.deepEqual(r.summary.settlement.members, {
    1: { payments: 1, total: '1500000' },
    2: { payments: 1, total: '1000000' },
  });
  assert.deepEqual(r.summary.settlement.unassigned, { payments: 1, total: '500000' });
  assert.deepEqual(r.summary.settlement.unknownMembers, { 9: { payments: 1, total: '100000' } });
  assert.equal(r.summary.foreignAssets.length, 1, 'native XLM is never added to the USDC total');
  assert.equal(r.paidOut, '3100000');
  assert.equal(r.payouts, 1, 'a replayed payout is counted once');
  assert.equal(r.toOthers, 0);
  const stolen = V.horizonTransfers('8', [{ ...usdc, from: pot, to: 'GTHIEF', amount: '0.01' }]);
  assert.equal(V.reconcilePot([...t, ...stolen], opts).toOthers, 1);
});

test('storage lifetime levels', () => {
  assert.deepEqual(V.ttl(null, 10), { level: 'missing', days: null });
  assert.equal(V.ttl(100, 200).level, 'archived');
  assert.equal(V.ttl(100 + 17_280 * 10, 100).level, 'low');
  assert.deepEqual(V.ttl(100 + 17_280 * 180, 100), { level: 'ok', days: 180 });
});

test('exit code: failures 1, unavailable-only 2, otherwise 0', () => {
  const r = (status) => V.result('g', 'n', status);
  assert.equal(V.summarize([r(V.VERIFIED), r(V.CHANGED), r(V.INFO)]).exitCode, 0);
  assert.equal(V.summarize([r(V.VERIFIED), r(V.UNAVAILABLE)]).exitCode, 2);
  assert.equal(V.summarize([r(V.UNAVAILABLE), r(V.FAILED)]).exitCode, 1);
  assert.equal(V.summarize([r(V.UNAVAILABLE)]).counts.unavailable, 1);
});

test('expectations come from the recorded evidence', () => {
  assert.equal(X.factory, 'CBQJTPETDOARXJJMPGR6WLHH4FYO5ASCUCUZ3QKH23CTW4U4JOWWMTZ4');
  assert.deepEqual(
    X.pots.map((p) => [p.label, p.address, p.record.created_ledger]),
    [
      ['A', 'CDLEQ3X5WPPQEZ6UJXZHYUNB2OUD7AAVKRNRDH4IF5NB6FBS5STHE26B', 6277403],
      ['B', 'CB3TXI2VMDH74335KBMODL5AZ7ROSWFFVDVSYLPUTB274SAYKBO32XFH', 6277417],
      ['P11', 'CDSAT4QDYWTDWHZNWDIT5WCKVXWY7SNZ2MQMDLW5VALFXOFORYXWDTOV', 6278767],
      ['P15', 'CB5MGZGTBJYYXZJ3J5ZEHGFJPNXMK4WLRO342LO6EH2FB7ZWVSWSI6G5', 6296078],
      ['P15-self', 'CB6MALST664OOX6KGCDBJW5XQCNBS562ZU7FU2PX3LS5J7H4ZEVXUT5S', 6296082],
      ['P16-fixed', 'CA5TTNYIQRQNIKYK4LEEJC3DEN3JFNY6J3KNEAAE5VIRHDE7N7QXUA3F', 6347014],
      ['P16-minimum', 'CBKMQIDTNP5XB2QAHEDDNV5OKUADT6Z2V3BSXSDHVCQN7TJ7FUH7DN6P', 6347898],
    ],
  );
  assert.equal('expires_at' in X.pots[0].record, false);
  assert.deepEqual(V.diffFields(X.pots[0].record, acceptance.potARecord), []);
  assert.deepEqual(V.diffFields({ a: 1n, b: Buffer.from('ff', 'hex') }, { a: '1', b: 'ff' }), []);
  assert.deepEqual(V.diffFields({ a: 1n }, { a: 2 }), ['a']);
});

test('recorded evidence files are unchanged (any edit must be visible in deployments.json)', () => {
  for (const d of manifest.deployments)
    for (const { file, sha256 } of Object.values(d.evidence)) {
      const got = createHash('sha256')
        .update(readFileSync(here(`../${file}`)))
        .digest('hex');
      assert.equal(got, sha256, file);
    }
});

test('the deployed release is preserved apart from the current build manifest', () => {
  const current = Object.fromEntries(
    readFileSync(here('../../release.sha256'), 'utf8')
      .trim()
      .split('\n')
      .map((l) => l.split(/\s+/))
      .map(([h, f]) => [f.replace(/^keo_|\.wasm$/g, ''), h]),
  );
  // A contract change updates release.sha256; it must then add a new deployments.json entry and
  // leave this deployment's recorded hashes alone.
  if (current.factory !== X.release.factory || current.pot !== X.release.pot)
    assert.ok(
      manifest.deployments.some(
        (d) => d.status !== 'active' && d.release?.factory === current.factory,
      ),
      'release.sha256 changed without a new deployments.json entry',
    );
  assert.equal(
    X.release.factory,
    'e818826658460d01826377ccd4754ceae3d140465dc21201a141354f9eb8d5a5',
  );
  assert.equal(X.release.pot, '3d54961efd9312e25e32bb7ac60a503a06eb3ce129b0a4badc6b2bd329b48200');
});

test('run evidence: unique names, no overwrite, no writes after completion', () => {
  const id = runId(new Date('2026-12-16T08:43:53.087Z'));
  assert.equal(id, '20261216T084353Z');
  assert.equal(evidenceName('acceptance', id), 'acceptance-20261216T084353Z.json');
  assert.throws(() => evidenceName('../x', id));
  assert.throws(() => evidenceName('acceptance', 'latest'));
  const dir = mkdtempSync(join(tmpdir(), 'keo-evidence-'));
  const w = createRunWriter(dir, 'acceptance', id);
  w.write({ txs: [1] });
  assert.equal(JSON.parse(readFileSync(w.file, 'utf8')).status, 'running');
  w.complete({ txs: [1, 2] });
  const saved = JSON.parse(readFileSync(w.file, 'utf8'));
  assert.deepEqual([saved.status, saved.runId, saved.txs], ['complete', id, [1, 2]]);
  assert.throws(() => w.write({ txs: [] }), /already complete/);
  assert.throws(() => createRunWriter(dir, 'acceptance', id), /never overwritten/);
  writeFileSync(join(dir, evidenceName('deployment', id)), '{}');
  assert.throws(() => createRunWriter(dir, 'deployment', id), /never overwritten/);
});

test('run evidence: exclusive reservation, collision-resistant ids, atomic writes', () => {
  const d = new Date('2026-12-16T08:43:53.087Z');
  assert.equal(uniqueRunId(d, 'a1b2c3'), '20261216T084353Z-a1b2c3');
  assert.match(uniqueRunId(d), /^20261216T084353Z-[0-9a-f]{6}$/);
  assert.notEqual(uniqueRunId(d), uniqueRunId(d), 'same second, different ids');
  assert.equal(
    evidenceName('passkey', '20261216T084353Z-a1b2c3'),
    'passkey-20261216T084353Z-a1b2c3.json',
  );
  assert.throws(() => evidenceName('passkey', '20261216T084353Z-XYZ'));
  const dir = mkdtempSync(join(tmpdir(), 'keo-evidence-'));
  const id = uniqueRunId(d);
  const w = createRunWriter(dir, 'passkey', id);
  assert.equal(readFileSync(w.file, 'utf8'), '', 'the name is reserved before any data exists');
  assert.throws(() => createRunWriter(dir, 'passkey', id), /never overwritten/);
  w.write({ step: 1 });
  w.write({ step: 2 });
  assert.equal(JSON.parse(readFileSync(w.file, 'utf8')).step, 2);
  assert.deepEqual(
    readdirSync(dir).filter((f) => f.endsWith('.tmp')),
    [],
    'no temporary files left behind',
  );
  // A file replaced by someone else (or completed elsewhere) is never written over.
  writeFileSync(w.file, JSON.stringify({ runId: id, status: 'complete' }));
  assert.throws(() => w.write({ step: 3 }), /refusing to overwrite/);
  assert.equal(JSON.parse(readFileSync(w.file, 'utf8')).status, 'complete');
});

test('each pot is verified against its own recipient, organizer and asset', () => {
  const offer = (recipient, organizer) => ({
    organizer,
    recipient,
    token: 'CUSDC',
    deadline: 10n,
    terms_hash: 'aa'.repeat(32),
    salt: 'bb'.repeat(32),
    expires_at: 5n,
  });
  const manifestEntry = {
    network: 'n',
    runs: [
      { id: 'd', status: 'complete', source: 'deployment', txsField: 'transactions' },
      { id: 'p', status: 'complete', source: 'passkey', txsField: 'txs' },
    ],
  };
  const synthetic = {
    deployment: { factory: 'CF', release: {}, token: { contract: 'CUSDC' }, transactions: [] },
    passkey: {
      txs: [{ label: 'create', hash: 'cc'.repeat(32), ledger: 7, feeCharged: '1', value: 'CP1' }],
      pots: [
        { label: 'P1', address: 'CP1', offer: offer('CREC1', 'CORG'), createdLedger: 7 },
        { label: 'P2', address: 'CP2', offer: offer('CREC2', 'CREC2'), createdLedger: 8 },
      ],
    },
  };
  const Y = V.expectations(manifestEntry, synthetic);
  assert.deepEqual(
    Y.pots.map((p) => [p.label, p.recipient, p.organizer, p.token, p.record.created_ledger]),
    [
      ['P1', 'CREC1', 'CORG', 'CUSDC', 7],
      ['P2', 'CREC2', 'CREC2', 'CUSDC', 8],
    ],
  );
  assert.equal('expires_at' in Y.pots[1].record, false);
  assert.deepEqual(Y.pots[0].end, V.EMPTY_END, 'a pot without recorded activity expects none');
  assert.deepEqual(
    Y.runs.map((r) => r.txs.length),
    [0, 1],
  );
  // A payout from P1 to P2's recipient is a payout to someone else, not to P1's recipient.
  const usdc = {
    asset_type: 'credit_alphanum4',
    asset_code: 'USDC',
    asset_issuer: 'GI',
    type: 'transfer',
  };
  const t = V.horizonTransfers('9', [{ ...usdc, from: 'CP1', to: 'CREC2', amount: '0.01' }]);
  const opts = (p) => ({
    pot: p.address,
    recipient: p.recipient,
    token: p.token,
    asset: 'USDC:GI',
    known: new Set(),
  });
  assert.equal(V.reconcilePot(t, opts(Y.pots[0])).toOthers, 1);
  assert.equal(V.reconcilePot(t, opts(Y.pots[1])).payouts, 0);
  // Duplicate labels and missing run sources are refused rather than guessed.
  assert.throws(() =>
    V.expectations(manifestEntry, {
      ...synthetic,
      passkey: {
        ...synthetic.passkey,
        pots: [synthetic.passkey.pots[0], synthetic.passkey.pots[0]],
      },
    }),
  );
  assert.throws(() => V.expectations(manifestEntry, { deployment: synthetic.deployment }));
});

test('Prompt 11 evidence: passkey pot per its own offer; superseded files never set expectations', () => {
  const p = X.pots.find((x) => x.label === 'P11');
  assert.equal(p.organizer, 'CDGAEZA2INMSTLTWYJA7YKKM7QT54XCFZR744CAXRXONLGDZIEUX4W7F');
  assert.equal(p.recipient, 'CBNUCIJQG6QMSE3XMND5HYSVDEA23H2I23IO7NYGL334WCIFYAYNCEX7');
  assert.notEqual(p.recipient, X.pots[0].recipient, 'different recipient from the 09B pots');
  assert.deepEqual(p.end, V.EMPTY_END);
  const { superseded } = V.loadEvidence(active, (f) => load(`../${f}`));
  assert.deepEqual(superseded, ['passkeyrecoveryFirst', 'passkeyrecoverySecond']);
  const factoryRun = X.runs.find((r) => r.id === 'passkey-2026-12-16-factory');
  assert.deepEqual(
    factoryRun.txs.map((t) => [t.op, t.hash.slice(0, 8), t.originalStatus]),
    [
      ['accept', 'c0afcf80', 'uncertain'],
      ['create', 'd2cefd1c', 'uncertain'],
      ['accept', '08569712', 'uncertain'],
      ['revoke', '16039d0a', 'uncertain'],
    ],
  );
  for (const t of factoryRun.txs) assert.match(t.hash, /^[0-9a-f]{64}$/);
  const passkey = files.passkey;
  assert.equal(passkey.status, 'running', 'original run file left as the harness wrote it');
  assert.equal(files.passkeyrecovery.original.sha256, active.evidence.passkey.sha256);
  assert.deepEqual(files.passkeyrecovery.summary.failed, []);
});

test('authorization: envelope must match the recorded signer, function, credential and fee payer', () => {
  const rec = {
    run: 'r',
    label: 'accept',
    hash: 'ab'.repeat(32),
    feeAccount: 'GSPONSOR',
    auth: [
      {
        address: 'CNAFIU',
        fn: 'accept',
        signers: [
          { kind: 'External', verifier: 'CVERIFY', credentialSha: '1111', proofBytes: 344 },
        ],
      },
    ],
  };
  const env = (o = {}) => ({
    feeAccount: 'GSPONSOR',
    auth: [{ ...rec.auth[0], signers: [{ ...rec.auth[0].signers[0] }], ...o }],
  });
  assert.equal(V.checkAuthorization(rec, env()).status, V.VERIFIED);
  assert.equal(V.checkAuthorization(rec, null).status, V.UNAVAILABLE);
  assert.equal(V.checkAuthorization(rec, env({ address: 'CDORCAS' })).status, V.FAILED);
  assert.equal(V.checkAuthorization(rec, env({ fn: 'create' })).status, V.FAILED);
  const otherKey = env();
  otherKey.auth[0].signers[0].credentialSha = '2222';
  assert.equal(V.checkAuthorization(rec, otherKey).status, V.FAILED, 'another passkey');
  assert.equal(V.checkAuthorization(rec, { ...env(), feeAccount: 'GUSER' }).status, V.FAILED);
});

test('app run ties each offer and passkey to its own participant', () => {
  const {
    wallets: [org, rec],
    pots: [pair, self],
    txs,
  } = files.app;
  assert.equal(txs.length, 8);
  assert.notEqual(org.address, rec.address);
  assert.deepEqual(
    [pair.offer.organizer, pair.offer.recipient, self.offer.organizer, self.offer.recipient],
    [org.address, rec.address, org.address, org.address],
  );
  assert.equal(txs[6].ledger, 6296080);
  assert.equal(new Set(txs.map((t) => t.feeAccount)).size, 1);
  for (const [i, w] of [rec, rec, rec, org, org, org].entries()) {
    const [a] = txs[i + 2].auth;
    assert.equal(a.address, w.address);
    assert.equal(a.fn, ['accept', 'revoke', 'accept', 'create', 'accept', 'create'][i]);
    assert.deepEqual(a.signers, [w.signer]);
  }
});

test('Prompt 16 evidence: contributions per member, one payout to the recipient, held balance', () => {
  const pot = 'CBKMQIDTNP5XB2QAHEDDNV5OKUADT6Z2V3BSXSDHVCQN7TJ7FUH7DN6P';
  const fixed = 'CA5TTNYIQRQNIKYK4LEEJC3DEN3JFNY6J3KNEAAE5VIRHDE7N7QXUA3F';
  const recipient = 'CAIVAHFHLIC346RGRO7ZK4MMKE35EYKVYVHW7NXLD4YK3V2J5AVIDRUC';
  const asset = 'USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
  const token = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA';
  const P = Object.fromEntries(X.pots.map((p) => [p.label, p]));
  assert.equal(P['P16-minimum'].recipient, recipient);
  assert.equal(
    P['P16-fixed'].recipient,
    'CCHSECSNQ242W7A6EM7VGCR3CHL4NBWRBP2UUFBLV6IB2LOZDDELHQYX',
  );
  const t = (id, from, to, amount, muxedId = null) => ({ id, asset, from, to, amount, muxedId });
  const flows = [
    t('a', recipient, pot, '15000000', '1'),
    t('b', 'CCSOZTQV54PI7UB2Z7VQ2J26AHCQLZWXC2SGACDWML5CXCXZWZ5HB7AB', pot, '10000000', '2'),
    t('c', pot, recipient, '25000000'),
    t('d', recipient, fixed, '10000000', '1'),
  ];
  const known = (p) => new Set(Object.keys(p.end.summary.settlement.members));
  const min = V.reconcilePot(flows, {
    pot,
    recipient,
    token,
    asset,
    known: known(P['P16-minimum']),
  });
  assert.equal(V.matchesRecordedEnd(min, P['P16-minimum'].end), true);
  const fx = { pot: fixed, recipient: P['P16-fixed'].recipient, token, asset };
  const held = V.reconcilePot(flows, { ...fx, known: known(P['P16-fixed']) });
  // Unreleased funds stay in the pot: 1.00 in, nothing out, 1.00 held.
  assert.equal(V.matchesRecordedEnd(held, P['P16-fixed'].end), true);
  // A payout to anyone else, or a held balance that disagrees, fails.
  const stolen = V.reconcilePot([...flows, t('e', fixed, recipient, '10000000')], {
    ...fx,
    known: known(P['P16-fixed']),
  });
  assert.equal(V.matchesRecordedEnd(stolen, P['P16-fixed'].end), false);
  assert.equal(V.matchesRecordedEnd(held, { ...P['P16-fixed'].end, balance: '0' }), false);
});
