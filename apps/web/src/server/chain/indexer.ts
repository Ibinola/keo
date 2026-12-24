// Resumable contribution indexer (Prompt 16, D15, D16, D25, D41, D51). One stream per active pot,
// starting at the pot's registry creation ledger, plus one stream for the approved factory's
// `created` events. Each page is committed with its checkpoint, the RPC continuation and the
// derived credits in one database transaction (commitEventPage). The local server is the single
// PGlite owner, so the worker runs in that process (worker.ts); concurrent passes are refused by
// the checkpoint compare-and-set, never by guessing.
import { Address, scValToNative, xdr, nativeToScVal } from '@stellar/stellar-sdk';
import {
  activePots,
  commitEventPage,
  getStream,
  nextLedger,
  openStream,
  recordStreamGap,
  type FactoryCreatedEvent,
  type IndexedEvent,
  type StreamState,
} from '@keo/db';
import { KeoError, NUMERIC_39_MAX } from '@keo/shared';
import type { EventFilter, EventsPage, EventsRequest, RpcEvent } from './rpc';
import type { ChainDeps } from './sponsor';

export const PAGE_LIMIT = 100;
/** Pages read per stream per pass: a bound, so one busy pot cannot starve the others. */
export const MAX_PAGES_PER_PASS = 20;
export const FACTORY_STREAM = 'factory';
export const potStream = (pot: string) => `pot:${pot}`;

const sym = (s: string) => nativeToScVal(s, { type: 'symbol' }).toXDR('base64');
const addr = (a: string) => new Address(a).toScVal().toXDR('base64');

/** Transfers of ANY token to the plain pot address (W payments carry the plain C in `to`), and the pot's releases. */
export function potFilters(pot: string): EventFilter[] {
  return [
    {
      topics: [
        [sym('transfer'), '*', addr(pot), '*'], // Stellar asset contracts (SEP-41 + asset string)
        [sym('transfer'), '*', addr(pot)], // other tokens: kept apart as other assets
      ],
    },
    { contractIds: [pot], topics: [[sym('released'), '*']] },
  ];
}

export const factoryFilters = (factory: string): EventFilter[] => [
  { contractIds: [factory], topics: [[sym('created'), '*', '*', '*']] },
];

// ---------------------------------------------------------------- normalisation

const native = (v: xdr.ScVal) => scValToNative(v) as unknown;
const scType = (v: xdr.ScVal): string => v.type;

/** Reads amount and to_muxed_id from a transfer's data (plain i128 or a map, CAP-67). */
function transferData(v: xdr.ScVal): { amount: bigint | null; muxed: bigint | null } {
  if (scType(v) === 'scvI128') return { amount: native(v) as bigint, muxed: null };
  if (scType(v) !== 'scvMap') return { amount: null, muxed: null };
  let amount: bigint | null = null;
  let muxed: bigint | null = null;
  for (const e of (v.type === 'scvMap' ? v.map : null) ?? []) {
    const k = native(e.key);
    if (k === 'amount' && scType(e.val) === 'scvI128') amount = native(e.val) as bigint;
    // Only a u64 is a Keo member number; any other kind (text, bytes) is Unassigned (D16).
    if (k === 'to_muxed_id' && scType(e.val) === 'scvU64') muxed = native(e.val) as bigint;
  }
  return { amount, muxed };
}

const validAmount = (a: bigint | null): a is bigint => a !== null && a >= 0n && a <= NUMERIC_39_MAX;

export type Normalised =
  | { kind: 'event'; event: IndexedEvent }
  | { kind: 'created'; created: FactoryCreatedEvent }
  | { kind: 'skip'; reason: string };

/** Turns one RPC event into a stored row. Unreadable or irrelevant events are skipped, never invented. */
export function normalise(
  e: RpcEvent,
  ctx: { pot?: string; factory: string; token: string; asset: string },
): Normalised {
  if (!e.successful) return { kind: 'skip', reason: 'failed call' };
  const name = e.topics[0] && scType(e.topics[0]) === 'scvSymbol' ? native(e.topics[0]) : null;
  const base = { eventId: e.id, ledger: e.ledger, txHash: e.txHash, closedAt: e.closedAt };
  try {
    if (name === 'transfer' && ctx.pot && e.contractId) {
      const to = native(e.topics[2]!) as string;
      if (to !== ctx.pot) return { kind: 'skip', reason: 'not to this pot' };
      const from = native(e.topics[1]!) as string;
      const asset =
        e.topics[3] && scType(e.topics[3]) === 'scvString' ? String(native(e.topics[3])) : '';
      const d = transferData(e.value);
      if (!validAmount(d.amount)) return { kind: 'skip', reason: 'unreadable amount' };
      return {
        kind: 'event',
        event: {
          ...base,
          name: 'transfer',
          potAddress: ctx.pot,
          tokenContractId: e.contractId,
          asset: asset.slice(0, 200),
          muxedId: d.muxed,
          amountBase: d.amount,
          fromAddress: typeof from === 'string' ? from : null,
        },
      };
    }
    if (name === 'released' && ctx.pot && e.contractId === ctx.pot) {
      const data = native(e.value) as Record<string, unknown>;
      const amount = typeof data?.amount === 'bigint' ? data.amount : null;
      if (!validAmount(amount)) return { kind: 'skip', reason: 'unreadable release' };
      return {
        kind: 'event',
        event: {
          ...base,
          name: 'released',
          potAddress: ctx.pot,
          tokenContractId: ctx.token,
          asset: ctx.asset,
          muxedId: null,
          amountBase: amount,
          fromAddress: null,
        },
      };
    }
    if (name === 'created' && e.contractId === ctx.factory) {
      const [, pot, organizer, recipient] = e.topics.map((t) => native(t) as string);
      return {
        kind: 'created',
        created: {
          ...base,
          factory: ctx.factory,
          pot: pot!,
          organizer: organizer!,
          recipient: recipient!,
        },
      };
    }
  } catch {
    return { kind: 'skip', reason: 'undecodable' };
  }
  return { kind: 'skip', reason: 'other event' };
}

// ---------------------------------------------------------------- one stream

const RETENTION =
  /start(Ledger)?\s*must be|ledger range|cursor.*(out of|before|older)|oldest ledger|retention/i;

/** The retained range a refusing node states itself, e.g. "… the ledger range: 6283362 - 6404321". */
function statedRange(message: string): { oldestLedger: number; latestLedger: number } | null {
  const m = /ledger range:?\s*(\d{1,10})\s*-\s*(\d{1,10})/i.exec(message);
  return m ? { oldestLedger: Number(m[1]), latestLedger: Number(m[2]) } : null;
}

/** getEvents with bounded retries and exponential backoff (500 ms, 1 s, 2 s). */
async function fetchPage(deps: ChainDeps, req: EventsRequest): Promise<EventsPage> {
  let last: unknown;
  for (let i = 0; i < 3; i++) {
    try {
      return await deps.rpc.getEvents(req);
    } catch (e) {
      last = e;
      if (RETENTION.test(String((e as Error)?.message ?? e))) throw e; // not transient
      await deps.sleep(500 * 2 ** i);
    }
  }
  throw new KeoError('CHAIN_UNAVAILABLE', String((last as Error)?.message ?? last).slice(0, 120));
}

/**
 * The last ledger a getEvents response is known to have scanned, from its paging cursor. Stellar RPC
 * cursors are `<TOID>-<index>` with the ledger in the TOID's top 32 bits, and one request scans at
 * most a bounded window (10,000 ledgers on Testnet, Prompt 16 live probe), so a short page does NOT
 * mean the RPC reached its latest ledger. A scan-end cursor is TOID(L) - 1 (through L - 1); an
 * event cursor sits inside its ledger, so only the previous ledger counts as covered. Unknown
 * cursor shapes cover nothing: coverage is never guessed.
 */
export function cursorCoverage(cursor: string | null | undefined): number | null {
  const m = cursor ? /^(\d{1,19})-(\d{1,10})$/.exec(cursor) : null;
  if (!m) return null;
  const ledger = Number((BigInt(m[1]!) + 1n) >> 32n) - 1;
  return ledger > 0 ? ledger : null;
}

/** Caught up: the scan reached the ledger before the RPC's latest (the latest is still closing). */
const atHead = (covered: number | null, latest: number) =>
  covered !== null && covered >= latest - 1;

export interface StreamPass {
  stream: string;
  pages: number;
  inserted: number;
  credited: number;
  coveredLedger: number | null;
  /** ahead: the node that answered is behind this stream; nothing is missing, read again later. */
  outcome: 'caught_up' | 'more' | 'stalled' | 'conflict' | 'gap' | 'ahead' | 'unavailable';
  /** Why a pass stopped on a conflict (a fixed reason, never a payload). */
  detail?: string;
}

/**
 * Reads pages for one stream until the RPC reports no more (a non-full page), the page bound, a
 * stalled cursor, a concurrent writer (CURSOR_CONFLICT) or a failure. Never moves a checkpoint
 * without a covering page; never skips a range: a retention gap is recorded, not papered over.
 */
export async function syncStream(
  deps: ChainDeps,
  stream: string,
  filters: EventFilter[],
  ctx: { pot?: string; factory: string; token: string; asset: string },
): Promise<StreamPass> {
  const pass: StreamPass = {
    stream,
    pages: 0,
    inserted: 0,
    credited: 0,
    coveredLedger: null,
    outcome: 'caught_up',
  };
  for (let n = 0; n < MAX_PAGES_PER_PASS; n++) {
    const s: StreamState | null = await getStream(deps.db, 'testnet', stream);
    if (!s) throw new KeoError('CURSOR_CONFLICT', 'stream not opened');
    pass.coveredLedger = s.coveredLedger;
    const req: EventsRequest = s.rpcCursor
      ? { cursor: s.rpcCursor, filters, limit: PAGE_LIMIT }
      : { startLedger: s.lastLedger, filters, limit: PAGE_LIMIT };
    let page: EventsPage;
    try {
      page = await fetchPage(deps, req);
    } catch (e) {
      const message = String((e as Error)?.message ?? e);
      if (RETENTION.test(message)) {
        // The RPC refuses a position on EITHER side of its range with the same words. Testnet's
        // public address is served by several nodes, and one a few ledgers behind the last answer
        // refuses a perfectly good continuation (F13). Only a position older than the node's oldest
        // ledger is lost history: that gap is recorded and the stream restarts at the oldest
        // retained ledger. The missing range stays visible (reconciliation reports it).
        const range = statedRange(message) ?? (await deps.rpc.network().catch(() => null));
        if (!range) return { ...pass, outcome: 'unavailable' };
        const recorded = await recordStreamGap(deps.db, {
          network: 'testnet',
          stream,
          gapBeforeLedger: range.oldestLedger,
        });
        if (recorded) return { ...pass, outcome: 'gap' };
        return { ...pass, outcome: nextLedger(s) > range.latestLedger ? 'ahead' : 'unavailable' };
      }
      return { ...pass, outcome: 'unavailable' };
    }
    const rows: IndexedEvent[] = [];
    const created: FactoryCreatedEvent[] = [];
    for (const e of page.events) {
      const r = normalise(e, ctx);
      if (r.kind === 'event') rows.push(r.event);
      else if (r.kind === 'created') created.push(r.created);
    }
    // Events from before the checkpoint ledger can only come from a rescan; the commit refuses
    // them, so a rescan starts exactly at the checkpoint ledger and sees none.
    const all = [...rows, ...created].sort(
      (a, b) => a.ledger - b.ledger || (a.eventId < b.eventId ? -1 : 1),
    );
    const last = all[all.length - 1];
    const lastLedger = last ? Math.max(last.ledger, s.lastLedger) : s.lastLedger;
    const lastRow = [...rows].reverse().find((r) => r.ledger === lastLedger);
    const full = page.events.length >= PAGE_LIMIT;
    const scanned = cursorCoverage(page.cursor);
    // A full page ends at an event (more may follow in its ledger): it moves the position only.
    const covered = full || scanned === null ? null : Math.min(scanned, page.latestLedger);
    try {
      const r = await commitEventPage(deps.db, {
        network: 'testnet',
        stream,
        events: rows.sort((a, b) => a.ledger - b.ledger || (a.eventId < b.eventId ? -1 : 1)),
        created,
        expectedPrevious: {
          lastLedger: s.lastLedger,
          lastEventId: s.lastEventId,
          rpcCursor: s.rpcCursor,
        },
        requestedCursor: req.cursor ?? null,
        requestedStartLedger: req.cursor ? null : req.startLedger,
        lastLedger,
        lastEventId: lastRow ? lastRow.eventId : lastLedger === s.lastLedger ? s.lastEventId : null,
        rpcCursor: page.cursor || null,
        // Only what the cursor proves was scanned, never beyond the RPC's latest ledger.
        coveredLedger: covered,
      });
      pass.pages += 1;
      pass.inserted += r.inserted;
      pass.credited += r.credited;
      // The same cursor back with nothing new is normal at the head (no new ledger yet); anywhere
      // else it is a stalled RPC, reported and never papered over.
      if (r.outcome === 'stalled') {
        const now = (await getStream(deps.db, 'testnet', stream))?.coveredLedger ?? null;
        pass.coveredLedger = now;
        return { ...pass, outcome: atHead(now, page.latestLedger) ? 'caught_up' : 'stalled' };
      }
    } catch (e) {
      if (e instanceof KeoError && e.code === 'CURSOR_CONFLICT')
        return { ...pass, outcome: 'conflict', detail: e.detail ?? e.message };
      throw e;
    }
    pass.coveredLedger = (await getStream(deps.db, 'testnet', stream))?.coveredLedger ?? null;
    // A short page may still end before the head (bounded scan window): keep reading.
    if (!full && atHead(pass.coveredLedger, page.latestLedger)) return pass;
  }
  return { ...pass, outcome: 'more' };
}

// ---------------------------------------------------------------- all streams

/** Opens a pot's stream at its registry creation ledger (from verification), once. */
export async function ensurePotStream(
  deps: ChainDeps,
  pot: string,
  createdLedger: number,
): Promise<StreamState> {
  const existing = await getStream(deps.db, 'testnet', potStream(pot));
  if (existing) return existing;
  const range = await deps.rpc.network();
  return openStream(deps.db, {
    network: 'testnet',
    stream: potStream(pot),
    startLedger: createdLedger,
    oldestAvailable: range.oldestLedger,
  });
}

/** One pass over the factory stream and every opened pot stream. */
export async function syncAll(deps: ChainDeps): Promise<StreamPass[]> {
  const k = deps.config.constants;
  const ctx = { factory: k.factory, token: k.token, asset: k.tokenAsset };
  const out: StreamPass[] = [];
  if (await getStream(deps.db, 'testnet', FACTORY_STREAM))
    out.push(await syncStream(deps, FACTORY_STREAM, factoryFilters(k.factory), ctx));
  for (const p of await activePots(deps.db)) {
    if (!(await getStream(deps.db, 'testnet', potStream(p.potAddress)))) continue; // opened after verification
    out.push(
      await syncStream(deps, potStream(p.potAddress), potFilters(p.potAddress), {
        ...ctx,
        pot: p.potAddress,
      }),
    );
  }
  return out;
}

/** Syncs one pot (after a payment, or before reconciliation). */
export function syncPot(deps: ChainDeps, pot: string): Promise<StreamPass> {
  const k = deps.config.constants;
  return syncStream(deps, potStream(pot), potFilters(pot), {
    pot,
    factory: k.factory,
    token: k.token,
    asset: k.tokenAsset,
  });
}

/** Opens the factory stream at a ledger (the deployment ledger, or the oldest the RPC holds). */
export async function ensureFactoryStream(
  deps: ChainDeps,
  fromLedger: number,
): Promise<StreamState> {
  const range = await deps.rpc.network();
  return openStream(deps.db, {
    network: 'testnet',
    stream: FACTORY_STREAM,
    startLedger: fromLedger,
    oldestAvailable: range.oldestLedger,
  });
}
