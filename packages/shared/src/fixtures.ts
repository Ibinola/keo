// SYNTHETIC development fixture: the Nafiu wedding scenario from docs/hackathon.md. These rows
// are made up for tests and local demos. They are NOT blockchain evidence: event ids carry the
// `synthetic:` prefix and no transaction hash exists for them. Every figure shown from them is
// computed from the rows (accounting.ts), never hardcoded.
import { contributionBaseFromEntered, demoRate, requiredBaseFromEntered } from './currency';
import { CIRCLE_TESTNET_USDC, parseDecimal } from './money';
import { sep11, type AccountingTerms, type MemberRef, type NormalizedTransfer } from './accounting';

export const SYNTHETIC_MARKER = 'synthetic';
export const WEDDING_POT = 'SYNTHETIC-POT-NOT-A-CONTRACT';
export const WEDDING_CAPTURED_AT = '2026-12-16T00:00:00.000Z';

export const WEDDING_MEMBERS: readonly MemberRef[] = [
  'Dorcas',
  'Benard',
  'Assad',
  'Yusuf',
  'Segun',
  'Kunle',
  'Damilola',
  'Emeka',
  'Tobi',
  'Chidi',
  'Ngozi',
  'Aisha',
  'Funke',
  'Halima',
  'Ifeoma',
  'Zainab',
  'Uche',
  'Ibrahim',
  'Obinna',
  'Hauwa',
].map((name, i) => ({ memberNumber: String(i + 1), name }));

const n = (name: string) => String(WEDDING_MEMBERS.findIndex((m) => m.name === name) + 1);

/** [member name, naira paid in one payment]. Yusuf pays twice (2,000 then 3,000). Hauwa never pays. */
const ROWS: readonly [string, number][] = [
  ['Benard', 2000],
  ['Assad', 10000],
  ['Yusuf', 2000],
  ['Yusuf', 3000],
  ['Segun', 4000],
  ['Dorcas', 3000],
  ['Kunle', 3000],
  ['Damilola', 3000],
  ['Emeka', 2500],
  ['Tobi', 2500],
  ['Chidi', 2000],
  ['Ngozi', 2000],
  ['Aisha', 2000],
  ['Funke', 2000],
  ['Halima', 2000],
  ['Ifeoma', 2000],
  ['Zainab', 2000],
  ['Uche', 2000],
  ['Ibrahim', 2000],
  ['Obinna', 1000],
];

export const WEDDING_RATE = demoRate('NGN', WEDDING_CAPTURED_AT);
const DECIMALS = CIRCLE_TESTNET_USDC.decimals;

export const WEDDING_TERMS: AccountingTerms = {
  type: 'minimum',
  asset: CIRCLE_TESTNET_USDC,
  amountBase: requiredBaseFromEntered(parseDecimal('2000', 2), WEDDING_RATE, DECIMALS),
  goalBase: null,
  expectedMembers: 20,
};

export const WEDDING_PAYMENTS = ROWS.map(([name, naira], i) => ({
  eventId: `${SYNTHETIC_MARKER}:wedding:${String(i + 1).padStart(4, '0')}`,
  memberNumber: n(name),
  enteredNairaMinor: BigInt(naira) * 100n,
  amountBase: contributionBaseFromEntered(BigInt(naira) * 100n, WEDDING_RATE, DECIMALS),
}));

export const weddingTransfers = (): NormalizedTransfer[] =>
  WEDDING_PAYMENTS.map((p) => ({
    id: p.eventId,
    name: 'transfer',
    to: WEDDING_POT,
    contractId: CIRCLE_TESTNET_USDC.contractId,
    asset: sep11(CIRCLE_TESTNET_USDC),
    muxed: { type: 'ScValU64', value: p.memberNumber },
    amount: p.amountBase,
  }));
