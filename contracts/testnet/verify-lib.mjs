// Pure validation rules for `npm run verify:deployment` (Prompt 10). No network, no SDK, no keys:
// every function takes plain data and returns plain data, so the rules are tested offline
// (test/verify.test.mjs). Network reads live in verify.mjs.
//
// Statuses are kept apart on purpose. Unavailable evidence is never reported as verified.
//   verified    the independent source agrees with the recorded or expected value
//   changed     a live value differs from the recorded run in a way the contracts allow
//   failed      a source contradicts the record or an invariant
//   unavailable no source could answer (history expired, archived entry, network error)
//   info        context only (storage lifetime, fee totals, source version)
import * as E3 from '../../experiments/e3/lib.mjs';

export const VERIFIED = 'verified';
export const CHANGED = 'changed';
export const FAILED = 'failed';
export const UNAVAILABLE = 'unavailable';
export const INFO = 'info';

export const result = (group, name, status, detail = '') => ({ group, name, status, detail });

/** Leaves as strings: bytes as hex, bigint and numbers as decimal strings. For comparisons only. */
export function plain(v) {
  if (v instanceof Uint8Array) return Buffer.from(v).toString('hex');
  if (typeof v === 'bigint' || typeof v === 'number') return String(v);
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === 'object')
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((k) => [k, plain(v[k])]),
    );
  return v;
}

/** Field names whose values differ between `expected` and `actual` (both compared via `plain`). */
export function diffFields(expected, actual) {
  const e = plain(expected);
  const a = plain(actual ?? {});
  return Object.keys(e).filter((k) => JSON.stringify(e[k]) !== JSON.stringify(a[k]));
}

/** Decimal string with at most `decimals` places to integer base units. No floats. */
export function toBaseUnits(s, decimals = 7) {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(s));
  if (!m || (m[3] ?? '').length > decimals)
    throw new Error(`not an amount with at most ${decimals} decimals: ${s}`);
  const v = BigInt(m[2]) * 10n ** BigInt(decimals) + BigInt((m[3] ?? '').padEnd(decimals, '0'));
  return m[1] ? -v : v;
}

/** Integer base units to a fixed decimal string. */
export function formatUnits(v, decimals = 7) {
  const n = BigInt(v);
  const abs = n < 0n ? -n : n;
  const s = abs.toString().padStart(decimals + 1, '0');
  return `${n < 0n ? '-' : ''}${s.slice(0, -decimals)}.${s.slice(-decimals)}`;
}

/** Fees per run, never merged silently: each run keeps its own total; `combined` is separate. */
export function feeTotals(runs) {
  const per = runs.map(({ id, status, txs }) => ({
    id,
    status,
    count: txs.length,
    stroops: txs.reduce((s, t) => s + BigInt(t.feeCharged), 0n),
  }));
  return {
    runs: per,
    combined: {
      count: per.reduce((s, r) => s + r.count, 0),
      stroops: per.reduce((s, r) => s + r.stroops, 0n),
    },
  };
}

/**
 * One recorded transaction against RPC and Horizon. Each source is null (not queried),
 * `{ error }`, or its answer:
 *   rpc:     { status: 'SUCCESS' | 'FAILED' | 'NOT_FOUND', ledger, feeCharged, oldestLedger }
 *   horizon: { found: false, elderLedger } | { found: true, successful, ledger, feeCharged }
 * Absence counts against the record only where the source holds history for that ledger.
 */
export function checkTransaction(rec, rpc, horizon) {
  const name = `${rec.run} · ${rec.label} ${rec.hash.slice(0, 8)}`;
  const confirmed = [];
  const problems = [];
  const gaps = [];
  const compare = (src, ok, ledger, fee) => {
    if (!ok) problems.push(`${src} reports it unsuccessful`);
    if (Number(ledger) !== Number(rec.ledger)) problems.push(`${src} ledger ${ledger}`);
    if (String(fee) !== String(rec.feeCharged)) problems.push(`${src} fee ${fee}`);
    if (ok && Number(ledger) === Number(rec.ledger) && String(fee) === String(rec.feeCharged))
      confirmed.push(src);
  };
  if (!rpc) gaps.push('rpc not queried');
  else if (rpc.error) gaps.push(`rpc error: ${rpc.error}`);
  else if (rpc.status === 'NOT_FOUND') {
    if (rpc.oldestLedger != null && Number(rpc.oldestLedger) <= Number(rec.ledger))
      problems.push('rpc holds this ledger but not the transaction');
    else gaps.push('outside rpc retention');
  } else compare('rpc', rpc.status === 'SUCCESS', rpc.ledger, rpc.feeCharged);
  if (!horizon) gaps.push('horizon not queried');
  else if (horizon.error) gaps.push(`horizon error: ${horizon.error}`);
  else if (!horizon.found) {
    if (horizon.elderLedger != null && Number(horizon.elderLedger) <= Number(rec.ledger))
      problems.push('horizon holds this ledger but not the transaction');
    else gaps.push('outside horizon history');
  } else compare('horizon', horizon.successful === true, horizon.ledger, horizon.feeCharged);
  if (problems.length) return result('transactions', name, FAILED, problems.join('; '));
  if (!confirmed.length) return result('transactions', name, UNAVAILABLE, gaps.join('; '));
  return result(
    'transactions',
    name,
    VERIFIED,
    `ledger ${rec.ledger}, fee ${rec.feeCharged} stroops (${confirmed.join(', ')})`,
  );
}

/**
 * Live pot state against the end of the recorded run. Later payments and releases are allowed;
 * a lower released total or payout count, or totals that disagree with each other, are not.
 */
export function checkLiveState(label, recorded, current) {
  const r = {
    released: BigInt(recorded.released),
    payouts: BigInt(recorded.payouts),
    balance: BigInt(recorded.balance),
  };
  const c = {
    released: BigInt(current.released),
    payouts: BigInt(current.payouts),
    balance: BigInt(current.balance),
  };
  const now = `released ${c.released}, payouts ${c.payouts}, balance ${c.balance}`;
  const name = `pot ${label} state and balance`;
  if (
    c.released < r.released ||
    c.payouts < r.payouts ||
    c.balance < 0n ||
    c.released > r.released !== c.payouts > r.payouts ||
    c.released > 0n !== c.payouts > 0n
  )
    return result('live', name, FAILED, `${now}; recorded ${JSON.stringify(plain(r))}`);
  if (c.released === r.released && c.payouts === r.payouts && c.balance === r.balance)
    return result('live', name, VERIFIED, `${now}, unchanged since the recorded run`);
  return result(
    'live',
    name,
    CHANGED,
    `${now}; recorded released ${r.released}, payouts ${r.payouts}, balance ${r.balance} (later activity is allowed)`,
  );
}

/** Horizon `asset_balance_changes` of one operation, as plain transfers in base units. */
export function horizonTransfers(opId, changes) {
  return (changes ?? [])
    .filter((c) => c.type === 'transfer')
    .map((c, i) => ({
      id: `${opId}:${i}`,
      asset: c.asset_type === 'native' ? 'native' : `${c.asset_code}:${c.asset_issuer}`,
      from: c.from,
      to: c.to,
      amount: String(toBaseUnits(c.amount)),
      muxedId: c.destination_muxed_id ?? null,
    }));
}

/**
 * Rebuilds a pot's payments with the E3 accounting rules (member numbers, unassigned, foreign
 * assets, replay-safe by id) and its payouts, from transfers in recorded transactions only.
 */
export function reconcilePot(transfers, { pot, recipient, token, asset, known }) {
  const unique = [...new Map(transfers.map((t) => [t.id, t])).values()];
  const events = unique
    .filter((t) => t.to === pot)
    .map((t) => ({
      id: t.id,
      name: 'transfer',
      contractId: t.asset === asset ? token : `asset ${t.asset}`,
      asset: t.asset,
      to: t.to,
      amount: t.amount,
      muxed: t.muxedId == null ? null : { type: 'ScValU64', value: String(t.muxedId) },
    }));
  const summary = E3.summarize(E3.accumulate(events, known, { token, asset, pot }));
  const out = unique.filter((t) => t.from === pot && t.asset === asset);
  return {
    summary,
    paidOut: String(out.reduce((s, t) => s + BigInt(t.amount), 0n)),
    payouts: out.length,
    toOthers: out.filter((t) => t.to !== recipient).length,
  };
}

/** Storage lifetime of a ledger entry, assuming about 5 s per ledger. */
/**
 * A pot rebuilt from its recorded transactions agrees with the end of the run: the same payouts,
 * none to anyone but the recipient, and payments in minus payouts equal to the balance it was
 * left holding (a pot need not be emptied: late or unreleased funds stay in it).
 */
export function matchesRecordedEnd(rc, end) {
  return (
    rc.paidOut === end.released &&
    rc.payouts === end.payouts &&
    rc.toOthers === 0 &&
    BigInt(rc.summary.settlement.total) - BigInt(rc.paidOut) === BigInt(end.balance)
  );
}

export function ttl(liveUntil, latest) {
  if (liveUntil == null) return { level: 'missing', days: null };
  const days = ((Number(liveUntil) - Number(latest)) * 5) / 86_400;
  return { level: days <= 0 ? 'archived' : days < 30 ? 'low' : 'ok', days: Math.floor(days) };
}

/** Live-state baseline of a pot that has received nothing: no payments, no payouts. */
export const EMPTY_END = Object.freeze({
  released: '0',
  payouts: 0,
  balance: '0',
  summary: {
    uniqueEvents: 0,
    settlement: {
      payments: 0,
      total: '0',
      members: {},
      unknownMembers: {},
      unassigned: { payments: 0, total: '0' },
    },
    foreignAssets: [],
  },
});

/**
 * One pot's expected facts, all resolved from its own accepted offer: organizer, recipient and
 * settlement token are per pot, never shared across pots or taken from another pot's offer.
 */
export function potExpectation(label, address, offer, createdLedger, end = EMPTY_END) {
  const { expires_at: _e, ...rest } = offer;
  return {
    label,
    address,
    organizer: offer.organizer,
    recipient: offer.recipient,
    token: offer.token,
    record: { ...rest, created_ledger: createdLedger },
    end,
  };
}

/**
 * Expected deployment facts, derived from the manifest entry and its evidence files
 * (`files[name]` is the parsed file listed under `evidence[name]`). Pots come from the 09B
 * acceptance layout (`potA`/`offerA`, `potB`/`offerB`) and from any later file's `pots` array.
 */
export function expectations(manifestEntry, files) {
  const { deployment } = files;
  const pots = [];
  const legacy = files.acceptance;
  for (const L of ['A', 'B']) {
    const address = legacy?.[`pot${L}`];
    if (!address) continue;
    const created = legacy.txs.find((t) => t.value === address);
    pots.push(
      potExpectation(L, address, legacy[`offer${L}`], created.ledger, legacy.reconciliation[L]),
    );
  }
  for (const [name, f] of Object.entries(files)) {
    if (name === 'acceptance' || name === 'deployment') continue;
    for (const p of f.pots ?? [])
      pots.push(potExpectation(p.label, p.address, p.offer, p.createdLedger, p.end ?? EMPTY_END));
  }
  const labels = pots.map((p) => p.label);
  if (new Set(labels).size !== labels.length) throw new Error(`duplicate pot labels: ${labels}`);
  const runs = manifestEntry.runs.map((r) => {
    const src = files[r.source];
    if (!src?.[r.txsField]) throw new Error(`run ${r.id}: no ${r.source}.${r.txsField}`);
    return {
      id: r.id,
      status: r.status,
      source: r.source,
      txs: src[r.txsField].map((t) => ({ ...t, run: r.id })),
    };
  });
  return {
    network: manifestEntry.network,
    factory: deployment.factory,
    release: deployment.release,
    token: deployment.token,
    pots,
    runs,
  };
}

/**
 * Evidence files of a manifest entry. Files marked `superseded` (kept unchanged because evidence
 * is never deleted or rewritten) are checked for integrity only, never used as expectations.
 */
export function loadEvidence(manifestEntry, readJson) {
  const files = {};
  const superseded = [];
  for (const [name, e] of Object.entries(manifestEntry.evidence)) {
    if (e.superseded) superseded.push(name);
    else files[name] = readJson(e.file);
  }
  return { files, superseded };
}

/**
 * Recorded smart-account authorization of one transaction against its envelope on Horizon:
 * same fee payer, and per entry the same address, function, signer kind, verifier contract and
 * credential (short SHA-256 of the WebAuthn credential ID held in the signer key).
 */
export function checkAuthorization(rec, actual) {
  const name = `${rec.run} · ${rec.label} ${rec.hash.slice(0, 8)} authorization`;
  if (!actual) return result('authorization', name, UNAVAILABLE, 'envelope not readable');
  const pick = (a) =>
    a.map((e) => ({
      address: e.address,
      fn: e.fn,
      signers: (e.signers ?? []).map((x) => [x.kind, x.verifier, x.credentialSha ?? null]),
    }));
  const want = JSON.stringify(pick(rec.auth));
  const got = JSON.stringify(pick(actual.auth));
  const problems = [];
  if (want !== got) problems.push(`envelope auth ${got}`);
  if (rec.feeAccount && actual.feeAccount !== rec.feeAccount)
    problems.push(`fee account ${actual.feeAccount}`);
  if (problems.length) return result('authorization', name, FAILED, problems.join('; '));
  const e = rec.auth[0];
  return result(
    'authorization',
    name,
    VERIFIED,
    `${e.address.slice(0, 8)}… signed ${e.fn} with ${e.signers.length} ${e.signers[0]?.kind ?? ''} signer (credential ${e.signers[0]?.credentialSha ?? '?'}); fee paid by ${actual.feeAccount.slice(0, 8)}…`,
  );
}

/** Counts per status and the exit code: 1 if anything failed, 2 if only unavailable remains. */
export function summarize(results) {
  const counts = Object.fromEntries(
    [VERIFIED, CHANGED, FAILED, UNAVAILABLE, INFO].map((s) => [s, 0]),
  );
  for (const r of results) counts[r.status] += 1;
  return { counts, exitCode: counts[FAILED] ? 1 : counts[UNAVAILABLE] ? 2 : 0 };
}
