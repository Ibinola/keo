// Pure accounting for E3: no network, no SDK. Imported by parse-events.mjs and the tests.

export const TOKEN = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA'; // Circle testnet USDC asset contract
export const ASSET = 'USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5'; // SEP-11 string in topic 4
export const POT = 'CBDZN4JTFPKX6TA5PDNLS3TVFXBJGCTS55V5OKMETVT3LLVF2PFU5AXM'; // E1 bare pot

// Classify one normalised event for a pot. Pure: same input, same output.
export function classify(ev, known, { token = TOKEN, asset = ASSET, pot = POT } = {}) {
  if (ev.name !== 'transfer' || ev.to !== pot) return { bucket: 'ignored' };
  if (ev.contractId !== token || ev.asset !== asset) return { bucket: 'foreign-asset' };
  if (!ev.muxed)
    return { bucket: 'unassigned', reason: 'direct transfer to the plain pot address' };
  if (ev.muxed.type !== 'ScValU64')
    return { bucket: 'unassigned', reason: `non-numeric muxed id (${ev.muxed.type})` };
  const member = String(BigInt(ev.muxed.value));
  if (!known.has(member)) return { bucket: 'unknown-member', member };
  return { bucket: 'member', member };
}

const add = (slot, amount) => {
  slot.total += amount;
  slot.payments += 1;
};
const slot = () => ({ total: 0n, payments: 0 });

// Idempotent accumulation keyed by RPC event id. Settlement-asset buckets and foreign assets are kept apart.
export function accumulate(events, known, opts, state) {
  state ??= { seen: new Set(), members: {}, unknownMembers: {}, unassigned: slot(), foreign: {} };
  for (const ev of events) {
    if (state.seen.has(ev.id)) continue;
    state.seen.add(ev.id);
    const c = classify(ev, known, opts);
    const amount = BigInt(ev.amount);
    if (c.bucket === 'member') add((state.members[c.member] ??= slot()), amount);
    else if (c.bucket === 'unknown-member')
      add((state.unknownMembers[c.member] ??= slot()), amount);
    else if (c.bucket === 'unassigned') add(state.unassigned, amount);
    else if (c.bucket === 'foreign-asset') {
      const key = `${ev.contractId} ${ev.asset}`;
      add(
        (state.foreign[key] ??= { contractId: ev.contractId, asset: ev.asset, ...slot() }),
        amount,
      );
    }
  }
  return state;
}

// Plain, comparable snapshot of every accounting category (amounts as base-unit strings).
export function summarize(state) {
  const plain = (o) =>
    Object.fromEntries(
      Object.entries(o)
        .sort(([a], [b]) => (BigInt(a) < BigInt(b) ? -1 : 1))
        .map(([k, v]) => [k, { payments: v.payments, total: String(v.total) }]),
    );
  const settled = [
    ...Object.values(state.members),
    ...Object.values(state.unknownMembers),
    state.unassigned,
  ];
  return {
    uniqueEvents: state.seen.size,
    settlement: {
      payments: settled.reduce((a, v) => a + v.payments, 0),
      total: String(settled.reduce((a, v) => a + v.total, 0n)),
      members: plain(state.members),
      unknownMembers: plain(state.unknownMembers),
      unassigned: { payments: state.unassigned.payments, total: String(state.unassigned.total) },
    },
    foreignAssets: Object.values(state.foreign)
      .map((f) => ({
        contractId: f.contractId,
        asset: f.asset,
        payments: f.payments,
        rawAmount: String(f.total),
      }))
      .sort((a, b) => (a.contractId + a.asset < b.contractId + b.asset ? -1 : 1)),
  };
}
