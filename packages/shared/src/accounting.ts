// Pure contribution accounting for Fixed, Minimum and Flexible collections (K09, K11, K18).
// The transfer classification is extracted from the validated E3 experiment
// (experiments/e3/lib.mjs); test/e3-parity.test.ts proves both give identical buckets.
// App validation (guided payments) and on-chain enforcement are different things: the contract
// never enforces the type rules, so external transfers are classified, never rejected.
import { KeoError } from './errors';
import { addBase, assertBaseUnits, minimumGuidedContribution, ratioBps, type Asset } from './money';

export type CollectionType = 'fixed' | 'minimum' | 'flexible';

export interface AccountingTerms {
  readonly type: CollectionType;
  readonly asset: Asset;
  /** Fixed: the exact amount per member. Minimum: the minimum per member. Flexible: null. */
  readonly amountBase: bigint | null;
  /** Informational only. Never prevents release. */
  readonly goalBase: bigint | null;
  readonly expectedMembers: number;
}

export interface MemberRef {
  /** Unique within the collection; the muxed id a payment carries. Decimal string. */
  readonly memberNumber: string;
  readonly name: string;
}

/** E3's normalised transfer event. `id` is the unique RPC event id. */
export interface NormalizedTransfer {
  readonly id: string;
  readonly name: string;
  readonly to: string;
  readonly contractId: string;
  /** SEP-11 string, e.g. `USDC:GBBD…`. */
  readonly asset: string;
  readonly muxed: { type: string; value: string | number | bigint } | null;
  readonly amount: string | bigint;
}

export type TransferBucket =
  | { bucket: 'ignored' }
  | { bucket: 'foreign-asset' }
  | { bucket: 'unassigned'; reason: string }
  | { bucket: 'unknown-member'; member: string }
  | { bucket: 'member'; member: string };

export const sep11 = (a: Asset): string => `${a.code}:${a.issuer}`;

/** Same decision tree as E3 `classify`. */
export function classifyTransfer(
  ev: NormalizedTransfer,
  known: ReadonlySet<string>,
  ctx: { asset: Asset; pot: string },
): TransferBucket {
  if (ev.name !== 'transfer' || ev.to !== ctx.pot) return { bucket: 'ignored' };
  if (ev.contractId !== ctx.asset.contractId || ev.asset !== sep11(ctx.asset))
    return { bucket: 'foreign-asset' };
  if (!ev.muxed)
    return { bucket: 'unassigned', reason: 'direct transfer to the plain pot address' };
  if (ev.muxed.type !== 'ScValU64')
    return { bucket: 'unassigned', reason: `non-numeric muxed id (${ev.muxed.type})` };
  const member = String(BigInt(ev.muxed.value));
  if (!known.has(member)) return { bucket: 'unknown-member', member };
  return { bucket: 'member', member };
}

export type MemberStatus =
  | 'awaiting' // nothing paid yet (Flexible: "not yet contributed", never a debt)
  | 'partial' // Fixed: paid less than the amount
  | 'complete' // Fixed: exact. Minimum: reached the minimum
  | 'excessive' // Fixed: paid more than the amount (kept, no automatic refund)
  | 'below-minimum' // Minimum: paid something, less than the minimum
  | 'contributed'; // Flexible: paid any amount

export function memberStatus(terms: AccountingTerms, paid: bigint): MemberStatus {
  const a = terms.amountBase;
  switch (terms.type) {
    case 'fixed':
      if (a === null) throw new KeoError('INVALID_TERMS', 'fixed needs an amount');
      return paid === 0n
        ? 'awaiting'
        : paid < a
          ? 'partial'
          : paid === a
            ? 'complete'
            : 'excessive';
    case 'minimum':
      if (a === null) throw new KeoError('INVALID_TERMS', 'minimum needs an amount');
      return paid === 0n ? 'awaiting' : paid < a ? 'below-minimum' : 'complete';
    case 'flexible':
      return paid === 0n ? 'awaiting' : 'contributed';
  }
}

/** Fixed and Minimum members owe something; Flexible members never owe a debt. */
export function outstandingBase(terms: AccountingTerms, paid: bigint): bigint | null {
  if (terms.type === 'flexible' || terms.amountBase === null) return null;
  return paid >= terms.amountBase ? 0n : terms.amountBase - paid;
}

export interface MemberAccount {
  memberNumber: string;
  name: string;
  paidBase: bigint;
  payments: number;
  status: MemberStatus;
  /** null for Flexible. */
  outstandingBase: bigint | null;
  /** Fixed only: paid above the amount. Preserved, never assumed refundable. */
  overpaidBase: bigint;
}

export interface Accounting {
  type: CollectionType;
  assetKey: string;
  /** Unique settlement-asset transfers to the pot (members, unknown members, unassigned). */
  transactionCount: number;
  /** Transfers attributed to a registered member. */
  memberPaymentCount: number;
  registeredMembers: number;
  expectedMembers: number;
  /** Registered members with at least one attributed payment. */
  contributorCount: number;
  /** Members who satisfy the type's rule; null for Flexible (no rule). */
  meetingRuleCount: number | null;
  statusCounts: Record<MemberStatus, number>;
  members: MemberAccount[];
  unknownMembers: { memberNumber: string; payments: number; totalBase: bigint }[];
  unassigned: { payments: number; totalBase: bigint };
  foreignAssets: { contractId: string; asset: string; payments: number; rawAmount: bigint }[];
  /** Everything of the settlement asset received by the pot, whoever it is attributed to. */
  collectedBase: bigint;
  releasedBase: bigint;
  /** collected − released: a projection. The authoritative balance is read from the chain. */
  heldBase: bigint;
  onChainBalanceBase: bigint | null;
  /** True when a supplied on-chain balance differs from the projection (indexer lag or error). */
  balanceDiffers: boolean;
  /** Releases exceed collections: the projection is inconsistent and must not be trusted. */
  inconsistent: boolean;
  baselineBase: bigint | null;
  goalBase: bigint | null;
  /** Informational: collected / goal in basis points, may exceed 10000. Never gates release. */
  goalProgressBps: number | null;
  /** Members meeting the rule / expected members. */
  ruleCompletionBps: number | null;
  /** Contributors / expected members. */
  participationBps: number;
  duplicatesIgnored: number;
}

export interface AccountingInput {
  terms: AccountingTerms;
  pot: string;
  members: readonly MemberRef[];
  transfers: readonly NormalizedTransfer[];
  /** Confirmed positive payouts, each counted once by `id`. */
  releases?: readonly { id: string; amountBase: bigint }[];
  onChainBalanceBase?: bigint;
}

const emptyCounts = (): Record<MemberStatus, number> => ({
  awaiting: 0,
  partial: 0,
  complete: 0,
  excessive: 0,
  'below-minimum': 0,
  contributed: 0,
});

/** Rebuilds every figure from the rows. Idempotent by event id; assets never mix. */
export function computeAccounting(input: AccountingInput): Accounting {
  const { terms, pot } = input;
  const known = new Set(input.members.map((m) => m.memberNumber));
  if (known.size !== input.members.length)
    throw new KeoError('INVALID_TERMS', 'duplicate member number');

  const seen = new Set<string>();
  let duplicates = 0;
  const paid = new Map<string, { total: bigint; payments: number }>();
  const unknown = new Map<string, { total: bigint; payments: number }>();
  const foreign = new Map<
    string,
    { contractId: string; asset: string; payments: number; raw: bigint }
  >();
  const unassigned = { payments: 0, totalBase: 0n };
  let collected = 0n;
  let transactionCount = 0;
  let memberPaymentCount = 0;

  for (const ev of input.transfers) {
    if (seen.has(ev.id)) {
      duplicates += 1;
      continue;
    }
    seen.add(ev.id);
    const c = classifyTransfer(ev, known, { asset: terms.asset, pot });
    if (c.bucket === 'ignored') continue;
    const amount = BigInt(ev.amount);
    if (c.bucket === 'foreign-asset') {
      // Raw units of a different asset: kept apart, never summed with the settlement asset.
      const key = `${ev.contractId} ${ev.asset}`;
      const f = foreign.get(key) ?? {
        contractId: ev.contractId,
        asset: ev.asset,
        payments: 0,
        raw: 0n,
      };
      f.payments += 1;
      f.raw += amount;
      foreign.set(key, f);
      continue;
    }
    assertBaseUnits(amount, 'transfer');
    collected = addBase(collected, amount);
    transactionCount += 1;
    if (c.bucket === 'unassigned') {
      unassigned.payments += 1;
      unassigned.totalBase += amount;
    } else {
      const bucket = c.bucket === 'member' ? paid : unknown;
      const slot = bucket.get(c.member) ?? { total: 0n, payments: 0 };
      slot.total += amount;
      slot.payments += 1;
      bucket.set(c.member, slot);
      if (c.bucket === 'member') memberPaymentCount += 1;
    }
  }

  const statusCounts = emptyCounts();
  const members: MemberAccount[] = input.members.map((m) => {
    const p = paid.get(m.memberNumber) ?? { total: 0n, payments: 0 };
    const status = memberStatus(terms, p.total);
    statusCounts[status] += 1;
    return {
      memberNumber: m.memberNumber,
      name: m.name,
      paidBase: p.total,
      payments: p.payments,
      status,
      outstandingBase: outstandingBase(terms, p.total),
      overpaidBase:
        terms.type === 'fixed' && terms.amountBase !== null && p.total > terms.amountBase
          ? p.total - terms.amountBase
          : 0n,
    };
  });

  const contributorCount = members.filter((m) => m.payments > 0).length;
  const meeting =
    terms.type === 'flexible'
      ? null
      : members.filter((m) => m.status === 'complete' || m.status === 'excessive').length;

  const releasedIds = new Set<string>();
  let released = 0n;
  for (const r of input.releases ?? []) {
    if (releasedIds.has(r.id)) continue; // never double-count a payout event
    releasedIds.add(r.id);
    released = addBase(released, r.amountBase);
  }
  const inconsistent = released > collected;
  const held = inconsistent ? 0n : collected - released;
  const onChain = input.onChainBalanceBase ?? null;

  const baseline =
    terms.type === 'flexible' || terms.amountBase === null
      ? null
      : terms.amountBase * BigInt(terms.expectedMembers);

  return {
    type: terms.type,
    assetKey: terms.asset.key,
    transactionCount,
    memberPaymentCount,
    registeredMembers: input.members.length,
    expectedMembers: terms.expectedMembers,
    contributorCount,
    meetingRuleCount: meeting,
    statusCounts,
    members,
    unknownMembers: [...unknown.entries()]
      .sort(([a], [b]) => (BigInt(a) < BigInt(b) ? -1 : 1))
      .map(([memberNumber, v]) => ({ memberNumber, payments: v.payments, totalBase: v.total })),
    unassigned,
    foreignAssets: [...foreign.values()]
      .sort((a, b) => (a.contractId + a.asset < b.contractId + b.asset ? -1 : 1))
      .map((f) => ({
        contractId: f.contractId,
        asset: f.asset,
        payments: f.payments,
        rawAmount: f.raw,
      })),
    collectedBase: collected,
    releasedBase: released,
    heldBase: held,
    onChainBalanceBase: onChain,
    balanceDiffers: onChain !== null && onChain !== held,
    inconsistent,
    baselineBase: baseline,
    goalBase: terms.goalBase,
    goalProgressBps: terms.goalBase ? ratioBps(collected, terms.goalBase) : null,
    ruleCompletionBps:
      meeting === null ? null : ratioBps(BigInt(meeting), BigInt(terms.expectedMembers)),
    participationBps: ratioBps(BigInt(contributorCount), BigInt(terms.expectedMembers)),
    duplicatesIgnored: duplicates,
  };
}

/** Bounds of an in-app (guided) contribution for one member, given what they already paid. */
export function guidedContributionBounds(
  terms: AccountingTerms,
  alreadyPaid: bigint,
): { minBase: bigint; maxBase: bigint | null; allowed: boolean } {
  const floor = minimumGuidedContribution(terms.asset.decimals);
  const out = outstandingBase(terms, alreadyPaid);
  switch (terms.type) {
    case 'fixed': // exactly what is still outstanding; nothing once complete
      return out === 0n || out === null
        ? { minBase: 0n, maxBase: 0n, allowed: false }
        : { minBase: out, maxBase: out, allowed: true };
    case 'minimum': // at least what reaches the minimum; higher is fine
      return { minBase: out && out > 0n ? out : floor, maxBase: null, allowed: true };
    case 'flexible': // K09: any amount from 0.01
      return { minBase: floor, maxBase: null, allowed: true };
  }
}

export function validateGuidedContribution(
  terms: AccountingTerms,
  alreadyPaid: bigint,
  amount: bigint,
): bigint {
  assertBaseUnits(amount);
  const b = guidedContributionBounds(terms, alreadyPaid);
  if (!b.allowed) throw new KeoError('CONTRIBUTION_TOO_HIGH', 'nothing outstanding');
  if (amount < b.minBase) throw new KeoError('CONTRIBUTION_TOO_LOW');
  if (b.maxBase !== null && amount > b.maxBase) throw new KeoError('CONTRIBUTION_TOO_HIGH');
  return amount;
}
