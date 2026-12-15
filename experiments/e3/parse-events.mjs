// E3 throwaway: rebuild per-member totals for one pot purely from Stellar RPC transfer events.
// It never reads the sending script's intended recipients. Usage:
//   node parse-events.mjs [--start <ledger>] [--known 1,2,3] [--save events.json] [--from-file events.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { rpc, nativeToScVal, scValToNative, Address } from '@stellar/stellar-sdk';

const RPC_URL = 'https://soroban-testnet.stellar.org';
const TOKEN = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA'; // Circle testnet USDC asset contract
const ASSET = 'USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5'; // SEP-11 string in topic 4
const POT = 'CBDZN4JTFPKX6TA5PDNLS3TVFXBJGCTS55V5OKMETVT3LLVF2PFU5AXM'; // E1 bare pot
const DEFAULT_START = 6269892; // E1 pot deployment ledger

const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : d;
};
const known = new Set((arg('known', '1,2,3') ?? '').split(',').filter(Boolean).map(BigInt));
const kind = (v) => v?.constructor?.name; // SDK 17.4 ScVal classes: ScValI128, ScValU64, ScValMap, ...

// Fetch every `transfer` event whose `to` topic is the pot, paging with the RPC cursor.
async function fetchEvents({ start, tokenOnly }) {
  const server = new rpc.Server(RPC_URL);
  const topics = [
    [
      nativeToScVal('transfer', { type: 'symbol' }).toXDR('base64'),
      '*',
      Address.fromString(POT).toScVal().toXDR('base64'),
      '*',
    ],
  ];
  const filter = { type: 'contract', topics, ...(tokenOnly ? { contractIds: [TOKEN] } : {}) };
  const out = [];
  let req = { startLedger: start, filters: [filter], limit: 100 };
  for (;;) {
    const r = await server.getEvents(req);
    out.push(...r.events);
    if (r.events.length < 100) break;
    req = { cursor: r.cursor, filters: [filter], limit: 100 };
  }
  return out;
}

// Normalise one RPC event into a plain record. Everything comes from the event itself.
function normalise(e) {
  const [name, from, to, asset] = e.topic.map((t) => scValToNative(t));
  let amount;
  let muxed = null; // { type, value }
  if (kind(e.value) === 'ScValI128') amount = scValToNative(e.value);
  else if (kind(e.value) === 'ScValMap') {
    for (const { key, val } of e.value.value) {
      const k = scValToNative(key);
      if (k === 'amount') amount = scValToNative(val);
      if (k === 'to_muxed_id') muxed = { type: kind(val), value: scValToNative(val) };
    }
  }
  return {
    id: e.id, // "<TOID>-<event index>": unique per event; the idempotency key
    eventIndex: Number(e.id.split('-')[1]),
    ledger: e.ledger,
    closedAt: e.ledgerClosedAt,
    txHash: e.txHash,
    contractId: String(e.contractId),
    name,
    from,
    to,
    asset,
    amount: String(amount),
    muxed: muxed && { type: muxed.type, value: String(muxed.value) },
  };
}

// Classify a normalised event for this pot. Pure function: same input, same output.
function classify(ev) {
  if (ev.name !== 'transfer' || ev.to !== POT)
    return { bucket: 'ignored', reason: 'not a transfer to this pot' };
  if (ev.contractId !== TOKEN || ev.asset !== ASSET)
    return { bucket: 'foreign-asset', reason: `asset ${ev.asset}` };
  if (!ev.muxed)
    return { bucket: 'unassigned', reason: 'direct transfer to the plain pot address' };
  if (ev.muxed.type !== 'ScValU64')
    return { bucket: 'unassigned', reason: `non-numeric muxed id (${ev.muxed.type})` };
  const member = BigInt(ev.muxed.value);
  if (!known.has(member))
    return { bucket: 'unknown-member', reason: `member ${member} not registered` };
  return { bucket: 'member', member: String(member) };
}

// Idempotent accumulation keyed by event id.
function accumulate(events, state = { seen: new Set(), members: {}, other: {}, payments: 0 }) {
  for (const ev of events) {
    if (state.seen.has(ev.id)) continue;
    state.seen.add(ev.id);
    const c = classify(ev);
    if (c.bucket === 'ignored') continue;
    const amt = BigInt(ev.amount);
    if (c.bucket === 'member') {
      const m = (state.members[c.member] ??= { total: 0n, payments: 0 });
      m.total += amt;
      m.payments += 1;
    } else {
      const o = (state.other[c.bucket] ??= { total: 0n, payments: 0 });
      o.total += amt;
      o.payments += 1;
    }
    state.payments += 1;
  }
  return state;
}

const fmt = (n) => `${n} base units (${(Number(n) / 1e7).toFixed(7)} USDC)`;
const report = (label, s) => {
  console.log(`\n${label}: ${s.seen.size} unique events, ${s.payments} counted payments`);
  for (const [m, v] of Object.entries(s.members))
    console.log(`  member ${m}: ${v.payments} payment(s), ${fmt(v.total)}`);
  for (const [b, v] of Object.entries(s.other))
    console.log(`  ${b}: ${v.payments} payment(s), ${fmt(v.total)}`);
  const all = [...Object.values(s.members), ...Object.values(s.other)].reduce(
    (a, v) => a + v.total,
    0n,
  );
  console.log(`  total into pot: ${fmt(all)}`);
};

const fromFile = arg('from-file');
const events = fromFile
  ? JSON.parse(readFileSync(fromFile, 'utf8'))
  : (await fetchEvents({ start: Number(arg('start', DEFAULT_START)), tokenOnly: true })).map(
      normalise,
    );
if (arg('save')) writeFileSync(arg('save'), JSON.stringify(events, null, 2) + '\n');

console.log(`source: ${fromFile ?? RPC_URL}; known members: ${[...known].join(',') || 'none'}`);
for (const ev of events) {
  const c = classify(ev);
  console.log(
    `  ${ev.ledger} ${ev.txHash.slice(0, 12)}… ev#${ev.eventIndex} from ${ev.from.slice(0, 6)}… amount ${ev.amount} muxed ${ev.muxed ? `${ev.muxed.type}:${ev.muxed.value}` : '-'} -> ${c.bucket}${c.member ? ' ' + c.member : ''}`,
  );
}
const once = accumulate(events);
report('single pass', once);
const replay = accumulate([...events, ...events, ...events.slice().reverse()]);
report('replayed three times (same events, any order)', replay);
const same =
  JSON.stringify(once.members, (k, v) => (typeof v === 'bigint' ? v.toString() : v)) ===
  JSON.stringify(replay.members, (k, v) => (typeof v === 'bigint' ? v.toString() : v));
console.log(`\nreplay changes totals: ${same ? 'no' : 'YES (bug)'}`);

if (!fromFile && process.argv.includes('--any-asset')) {
  const any = (
    await fetchEvents({ start: Number(arg('start', DEFAULT_START)), tokenOnly: false })
  ).map(normalise);
  console.log(
    `\nany-asset query (no contractIds filter): ${any.length} transfer event(s) to the pot from ${new Set(any.map((e) => e.contractId)).size} token contract(s)`,
  );
}
