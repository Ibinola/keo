// E3 throwaway: rebuild per-member totals for one pot purely from Stellar RPC transfer events.
// It never reads the sending script's intended recipients. Usage:
//   node parse-events.mjs [--start <ledger>] [--known 1,2,3] [--save events.json] [--from-file events.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { rpc, nativeToScVal, scValToNative, Address } from '@stellar/stellar-sdk';
import { TOKEN, ASSET, POT, classify, accumulate, summarize } from './lib.mjs';

const RPC_URL = 'https://soroban-testnet.stellar.org';
const DEFAULT_START = 6269892; // E1 pot deployment ledger

const arg = (name, d) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : d;
};
const known = new Set(
  (arg('known', '1,2,3') ?? '')
    .split(',')
    .filter(Boolean)
    .map((m) => String(BigInt(m))),
);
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

const fmt = (n) => `${n} base units (${(Number(BigInt(n)) / 1e7).toFixed(7)} USDC)`;
const report = (label, sum) => {
  const s = sum.settlement;
  console.log(
    `\n${label}: ${sum.uniqueEvents} unique events; settlement asset ${ASSET.split(':')[0]}: ${s.payments} payment(s), ${fmt(s.total)}`,
  );
  for (const [m, v] of Object.entries(s.members))
    console.log(`  member ${m}: ${v.payments} payment(s), ${fmt(v.total)}`);
  for (const [m, v] of Object.entries(s.unknownMembers))
    console.log(`  unknown member ${m}: ${v.payments} payment(s), ${fmt(v.total)}`);
  if (s.unassigned.payments)
    console.log(`  unassigned: ${s.unassigned.payments} payment(s), ${fmt(s.unassigned.total)}`);
  for (const f of sum.foreignAssets)
    console.log(
      `  other asset (not in settlement total): ${f.asset} via ${f.contractId}: ${f.payments} payment(s), raw amount ${f.rawAmount}`,
    );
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
  const c = classify(ev, known);
  console.log(
    `  ${ev.ledger} ${ev.txHash.slice(0, 12)}… ev#${ev.eventIndex} from ${ev.from.slice(0, 6)}… amount ${ev.amount} muxed ${ev.muxed ? `${ev.muxed.type}:${ev.muxed.value}` : '-'} -> ${c.bucket}${c.member ? ' ' + c.member : ''}`,
  );
}
const once = summarize(accumulate(events, known));
report('single pass', once);
const replay = summarize(accumulate([...events, ...events, ...events.slice().reverse()], known));
report('replayed three times (same events, any order)', replay);
console.log(
  `\nreplay changes any category, count or total: ${isDeepStrictEqual(once, replay) ? 'no' : 'YES (bug)'}`,
);

if (!fromFile && process.argv.includes('--any-asset')) {
  const any = (
    await fetchEvents({ start: Number(arg('start', DEFAULT_START)), tokenOnly: false })
  ).map(normalise);
  console.log(
    `\nany-asset query (no contractIds filter): ${any.length} transfer event(s) to the pot from ${new Set(any.map((e) => e.contractId)).size} token contract(s)`,
  );
}
