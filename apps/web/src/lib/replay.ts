// The recorded Testnet replay. The eight transactions, their order and the story text were
// prepared by Codex; the records are read unchanged from evidence/replay/verified.json, the only
// copy in the repository. Amounts, wallets, ledgers and times below all come from those records.
// This file never contacts the network: a recording is not a live check.
import { formatDecimal } from '@keo/shared';
import recorded from '../../../../evidence/replay/verified.json';

interface RecordedEvent {
  contract: string;
  topics: string[];
  data: unknown;
}

export interface RecordedTransaction {
  signer: string;
  name: string;
  hash: string;
  ledger: number;
  utc: string;
  contract: string;
  call: string;
  args: unknown[];
  events: RecordedEvent[];
}

export const RECORDS = recorded as RecordedTransaction[];

/** Keo's factory: the contract the recorded acceptance called. */
export const RECORDED_FACTORY = RECORDS[0]!.contract;

export const STORIES = [
  { title: 'Wedding', about: 'Agree, collect and pay out before closing' },
  { title: 'After closing', about: 'The recipient can trigger the payout' },
  { title: 'Late funds', about: 'Anyone can send later money, to the same person' },
] as const;

/** [story, record name, title, what happened, where the money or approval went] */
const SCRIPT = [
  [
    0,
    'A · Acceptance',
    'Nafiu accepts',
    'Dorcas chose Nafiu to receive the wedding collection. Nafiu’s wallet approved the terms before Dorcas could open it.',
    'Agreed recipient: Nafiu',
  ],
  [
    0,
    'A · Activation',
    'Dorcas opens the collection',
    'The opening event matches the terms Nafiu accepted. The collection contract fixes the destination for every payout.',
    'Wedding Support, Test A: recipient locked',
  ],
  [
    0,
    'A · Contribution',
    'Tunde contributes',
    'A personal payment address identifies Tunde as member 1. These addresses are new in Stellar’s Protocol 30. The transfer event includes that number, so Keo can match the payment.',
    'Tunde to Wedding Support',
  ],
  [
    0,
    'A · First payout',
    'Nafiu receives the full balance',
    'Before closing, Dorcas approved the first payout. The transfer went to the same wallet that accepted the terms. The collection balance fell to zero.',
    'Wedding Support to Nafiu',
  ],
  [
    1,
    'B1 · Contribution',
    'Dorcas funds a second collection',
    'This is a separate collection. Before its noon deadline, an unsigned check rejected Nafiu’s early payout attempt. That check has no transaction hash.',
    'Dorcas to Live test pot 2',
  ],
  [
    1,
    'B2 · First payout',
    'Nafiu releases the funds',
    'After the deadline on 22 December, Nafiu authorized the first payout. The collection emptied and Nafiu’s recorded balance rose from 1.00 to 2.00 test USDC.',
    'Live test pot 2 to Nafiu',
  ],
  [
    2,
    'C · Contribution',
    'A payment arrives after payout',
    'This third collection had already sent 2.50 test USDC. Tunde paid through member address 2. The contribution went into the collection.',
    'Tunde to Live minimum pot',
  ],
  [
    2,
    'C · Second payout',
    'Tunde triggers a second payout',
    'The first payout had already unlocked later releases. Tunde could trigger the transfer, but only Dorcas could receive it. Total released reached 3.50 test USDC.',
    'Live minimum pot to Dorcas',
  ],
] as const;

export interface ReplayStep {
  story: number;
  name: string;
  title: string;
  body: string;
  path: string;
  /** Exact transferred amount, or null when the transaction moved no money. */
  amount: string | null;
  hash: string;
  ledger: number;
  when: string;
  wallet: string;
  contract: string;
  call: string;
  /** Facts read from the events, in the order they matter. */
  facts: { term: string; detail: string }[];
  /** The decoded events, for reading. */
  events: string;
}

const usdc = (base: string) => `${formatDecimal(BigInt(base), 7, 2)} test USDC`;

/** Byte arrays were exported as {"0":94,"1":0,...}; show them as hexadecimal. */
function readable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(readable);
  if (value === null || typeof value !== 'object') return value;
  const entries = Object.entries(value);
  if (entries.length > 0 && entries.every(([k, v], i) => k === String(i) && typeof v === 'number'))
    return entries.map(([, v]) => (v as number).toString(16).padStart(2, '0')).join('');
  return Object.fromEntries(entries.map(([k, v]) => [k, readable(v)]));
}

function factsOf(r: RecordedTransaction): { amount: string | null; facts: ReplayStep['facts'] } {
  const transfer = r.events.find((e) => e.topics[0] === 'transfer');
  const released = r.events.find((e) => e.topics[0] === 'released');
  const facts: ReplayStep['facts'] = [];
  if (!transfer) return { amount: null, facts };
  const data = transfer.data as string | { amount: string; to_muxed_id: string };
  if (typeof data !== 'string') facts.push({ term: 'Member number', detail: data.to_muxed_id });
  if (released) {
    const d = released.data as { payouts: number; total: string };
    facts.push(
      { term: 'Payout number', detail: String(d.payouts) },
      { term: 'Total paid out', detail: usdc(d.total) },
    );
  }
  return { amount: usdc(typeof data === 'string' ? data : data.amount), facts };
}

/** The step in the address (1-based), or the first when it is missing or not a step. */
export function stepIndex(raw: string | string[] | undefined, count: number): number {
  const n = typeof raw === 'string' && /^\d{1,3}$/.test(raw) ? Number(raw) : 1;
  return n >= 1 && n <= count ? n - 1 : 0;
}

export function replaySteps(): ReplayStep[] {
  return SCRIPT.map(([story, name, title, body, path]) => {
    const r = RECORDS.find((x) => x.name === name);
    if (!r) throw new Error(`no recorded transaction called ${name}`);
    return {
      story,
      name,
      title,
      body,
      path,
      ...factsOf(r),
      hash: r.hash,
      ledger: r.ledger,
      when: `${new Date(r.utc).toLocaleString('en-GB', {
        timeZone: 'Africa/Lagos',
        dateStyle: 'medium',
        timeStyle: 'short',
      })} WAT`,
      wallet: r.signer,
      contract: r.contract,
      call: r.call,
      events: JSON.stringify(readable(r.events), null, 2),
    };
  });
}
