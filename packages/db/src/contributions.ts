// Guided contributions (Prompt 16, D51): attempts, crediting from indexed events, pot verification
// and reconciliation records, and receipts. Migration 0008 enforces the credit rule again: an
// attempt is credited only by the indexed event of its own confirmed transaction, exact details.
import { KeoError, toTransport } from '@keo/shared';
import { audit, big, bigOrNull, num, one, type Db } from './util';

type Raw = Record<string, unknown>;

// ---------------------------------------------------------------- crediting (derived state)

/**
 * Credits every unresolved attempt whose transaction is confirmed and whose own event is indexed
 * (same hash, pot, member number, amount, payer, token), and resolves attempts whose request ended
 * without reaching the network. Runs inside the indexer's page transaction and after a request
 * settles. Idempotent: an event credits at most one attempt; a credit is never undone.
 * Returns how many attempts were credited.
 */
export async function creditAttempts(db: Db): Promise<number> {
  await db.query(
    `update contribution_attempts a set resolved_at = now()
       from transaction_requests r
      where r.id = a.request_id and a.resolved_at is null and r.status in ('failed','expired','cancelled')`,
  );
  const rows = await db.query<{ attempt: string; event: string }>(
    `select a.id as attempt, e.id as event
       from contribution_attempts a
       join transaction_requests r on r.id = a.request_id and r.status = 'confirmed'
       join collections c on c.id = a.collection_id
       join assets t on t.id = c.asset_id
       join chain_events e on e.network = r.network and e.tx_hash = r.tx_hash and e.name = 'transfer'
        and not e.is_synthetic and e.collection_id = a.collection_id and e.pot_address = a.pot_address
        and e.muxed_id = a.member_number::numeric and e.amount = a.amount_base
        and e.from_address = a.payer and e.token_contract_id = t.contract_id
      where a.credited_event is null and a.resolved_at is null
        and not exists (select 1 from contribution_attempts x where x.credited_event = e.id)
      order by a.created_at, e.event_id`,
  );
  const used = new Set<string>();
  let credited = 0;
  for (const r of rows) {
    if (used.has(r.event)) continue;
    used.add(r.event);
    const u = await db.query(
      `update contribution_attempts set credited_event = $2, credited_at = now(), resolved_at = now()
        where id = $1 and credited_event is null returning id`,
      [r.attempt, r.event],
    );
    credited += u.length;
  }
  return credited;
}

/**
 * A confirmed payment whose ledger the indexer has covered but whose exact event never appeared:
 * resolved as unmatched (the organizer reviews it). Nothing is credited and nothing is guessed.
 */
export async function resolveUnmatched(db: Db, attemptId: string): Promise<void> {
  await db.query(
    `update contribution_attempts set resolved_at = now() where id = $1 and resolved_at is null and credited_event is null`,
    [attemptId],
  );
  await audit(db, {
    action: 'contribution.unmatched',
    subjectType: 'contribution',
    subjectId: attemptId,
  });
}

// ---------------------------------------------------------------- attempts

export interface ContributionAttempt {
  id: string;
  collectionId: string;
  memberId: string;
  userId: string;
  requestId: string;
  payer: string;
  potAddress: string;
  destination: string;
  memberNumber: string;
  amountBase: bigint;
  creditedEventId: string | null;
  creditedAt: string | null;
  resolvedAt: string | null;
  createdAt: string;
}

const ATTEMPT_COLS = `a.id, a.collection_id, a.member_id, a.user_id, a.request_id, a.payer, a.pot_address, a.destination,
  a.member_number, a.amount_base::text as amount_base, e.event_id as credited_event_id, a.credited_at, a.resolved_at, a.created_at`;
const ts = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
const toAttempt = (r: Raw): ContributionAttempt => ({
  id: r.id as string,
  collectionId: r.collection_id as string,
  memberId: r.member_id as string,
  userId: r.user_id as string,
  requestId: r.request_id as string,
  payer: r.payer as string,
  potAddress: r.pot_address as string,
  destination: r.destination as string,
  memberNumber: String(r.member_number),
  amountBase: big(r.amount_base),
  creditedEventId: (r.credited_event_id as string | null) ?? null,
  creditedAt: ts(r.credited_at),
  resolvedAt: ts(r.resolved_at),
  createdAt: ts(r.created_at)!,
});

export async function createAttempt(
  db: Db,
  p: {
    collectionId: string;
    memberId: string;
    userId: string;
    requestId: string;
    payer: string;
    potAddress: string;
    destination: string;
    memberNumber: number;
    amountBase: bigint;
  },
): Promise<string> {
  try {
    const r = one(
      await db.query<{ id: string }>(
        `insert into contribution_attempts(collection_id, member_id, user_id, request_id, payer, pot_address, destination,
           member_number, amount_base) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
        [
          p.collectionId,
          p.memberId,
          p.userId,
          p.requestId,
          p.payer,
          p.potAddress,
          p.destination,
          p.memberNumber,
          toTransport(p.amountBase),
        ],
      ),
    );
    return r.id;
  } catch (e) {
    if (/contribution_attempts_open_idx|duplicate key/.test(String((e as Error).message)))
      throw new KeoError('TRANSACTION_UNCERTAIN', 'an earlier payment is still open');
    throw e;
  }
}

export async function getAttemptByRequest(
  db: Db,
  requestId: string,
): Promise<ContributionAttempt | null> {
  const r = (
    await db.query<Raw>(
      `select ${ATTEMPT_COLS} from contribution_attempts a left join chain_events e on e.id = a.credited_event
        where a.request_id = $1`,
      [requestId],
    )
  )[0];
  return r ? toAttempt(r) : null;
}

/** The member's attempts, newest first (the account's own only). */
export async function listAttempts(
  db: Db,
  q: { collectionId: string; userId?: string; openOnly?: boolean },
): Promise<ContributionAttempt[]> {
  const rows = await db.query<Raw>(
    `select ${ATTEMPT_COLS} from contribution_attempts a left join chain_events e on e.id = a.credited_event
      where a.collection_id = $1 and ($2::uuid is null or a.user_id = $2)
        and (not $3::boolean or a.resolved_at is null)
      order by a.created_at desc, a.id`,
    [q.collectionId, q.userId ?? null, q.openOnly ?? false],
  );
  return rows.map(toAttempt);
}

/** The signed-in account's membership in a collection (null when it has not joined). */
export async function memberOf(
  db: Db,
  collectionId: string,
  userId: string,
): Promise<{ memberId: string; memberNumber: number; displayName: string } | null> {
  const r = (
    await db.query<Raw>(
      'select id, member_number, display_name from members where collection_id = $1 and user_id = $2',
      [collectionId, userId],
    )
  )[0];
  return r
    ? {
        memberId: r.id as string,
        memberNumber: num(r.member_number),
        displayName: r.display_name as string,
      }
    : null;
}

// ---------------------------------------------------------------- receipts

export interface PaymentReceipt {
  eventId: string;
  txHash: string;
  ledger: number;
  closedAt: string | null;
  amountBase: bigint;
  memberNumber: string | null;
  /** True when the payment came through Keo's guided flow (an attempt credited by this event). */
  guided: boolean;
}

/**
 * Settlement-asset payments credited to one member number, oldest first. Payments made outside Keo
 * to the same member address are included (and marked as not guided): a member number attributes
 * a payment to an address, never to a verified person.
 */
export async function memberReceipts(
  db: Db,
  collectionId: string,
  memberNumber: number,
): Promise<PaymentReceipt[]> {
  const rows = await db.query<Raw>(
    `select e.event_id, e.tx_hash, e.ledger, e.closed_at, e.amount::text as amount, e.muxed_id::text as muxed,
            exists (select 1 from contribution_attempts a where a.credited_event = e.id) as guided
       from chain_events e join collections c on c.id = e.collection_id join assets t on t.id = c.asset_id
      where e.collection_id = $1 and e.name = 'transfer' and e.muxed_id = $2::numeric and not e.is_synthetic
        and e.token_contract_id = t.contract_id
      order by e.ledger, e.event_id`,
    [collectionId, memberNumber],
  );
  return rows.map((r) => ({
    eventId: r.event_id as string,
    txHash: r.tx_hash as string,
    ledger: num(r.ledger),
    closedAt: ts(r.closed_at),
    amountBase: big(r.amount),
    memberNumber: (r.muxed as string | null) ?? null,
    guided: r.guided as boolean,
  }));
}

export interface PotEventRow {
  eventId: string;
  name: 'transfer' | 'released';
  txHash: string;
  ledger: number;
  closedAt: string | null;
  amountBase: bigint;
  token: string;
  asset: string;
  muxedId: string | null;
}

/** Every indexed event of a collection, for the organizer's exception list and reconciliation. */
export async function potEvents(db: Db, collectionId: string): Promise<PotEventRow[]> {
  const rows = await db.query<Raw>(
    `select event_id, name, tx_hash, ledger, closed_at, amount::text as amount, token_contract_id, asset, muxed_id::text as muxed
       from chain_events where collection_id = $1 and not is_synthetic order by ledger, event_id`,
    [collectionId],
  );
  return rows.map((r) => ({
    eventId: r.event_id as string,
    name: r.name as 'transfer' | 'released',
    txHash: r.tx_hash as string,
    ledger: num(r.ledger),
    closedAt: ts(r.closed_at),
    amountBase: big(r.amount),
    token: r.token_contract_id as string,
    asset: r.asset as string,
    muxedId: (r.muxed as string | null) ?? null,
  }));
}

// ---------------------------------------------------------------- pot verification

export type VerificationStatus = 'verified' | 'mismatch' | 'unavailable';

export interface PotVerification {
  status: VerificationStatus;
  checkedAt: string;
  ledger: number | null;
  reason: string | null;
  proof: Record<string, unknown>;
}

export async function recordPotVerification(
  db: Db,
  p: {
    collectionId: string;
    status: VerificationStatus;
    ledger: number | null;
    reason: string | null;
    proof: Record<string, unknown>;
  },
): Promise<void> {
  // The indexer retries an unverified pot every few seconds. The table is append-only, so a repeat
  // of the latest failure is recorded once per 10 minutes, not once per pass.
  const added = await db.query(
    `insert into pot_verifications(collection_id, status, ledger, reason, proof)
     select $1::uuid, $2::text, $3::bigint, $4::text, $5::jsonb
      where $2::text = 'verified' or not exists (
        select 1 from (select status, reason, checked_at from pot_verifications
                        where collection_id = $1::uuid order by checked_at desc limit 1) v
         where v.status = $2::text and v.reason = $4::text
           and v.checked_at > now() - interval '10 minutes')
     returning 1`,
    [
      p.collectionId,
      p.status,
      p.ledger,
      p.status === 'verified' ? null : (p.reason ?? 'unknown').slice(0, 200),
      JSON.stringify(p.proof),
    ],
  );
  if (p.status === 'mismatch' && added.length > 0)
    await audit(db, {
      action: 'pot.verification_mismatch',
      subjectType: 'collection',
      subjectId: p.collectionId,
      details: { reason: (p.reason ?? '').slice(0, 200) },
    });
}

export async function latestPotVerification(
  db: Db,
  collectionId: string,
): Promise<PotVerification | null> {
  const r = (
    await db.query<Raw>(
      `select status, checked_at, ledger, reason, proof from pot_verifications
        where collection_id = $1 order by checked_at desc, id limit 1`,
      [collectionId],
    )
  )[0];
  if (!r) return null;
  return {
    status: r.status as VerificationStatus,
    checkedAt: ts(r.checked_at)!,
    ledger: r.ledger === null ? null : num(r.ledger),
    reason: (r.reason as string | null) ?? null,
    proof: (typeof r.proof === 'string' ? JSON.parse(r.proof) : r.proof) as Record<string, unknown>,
  };
}

// ---------------------------------------------------------------- reconciliation

export type ReconcileOutcome = 'reconciled' | 'lag' | 'mismatch' | 'unavailable' | 'history_gap';

export interface ReconciliationRecord {
  outcome: ReconcileOutcome;
  checkedAt: string;
  onChainBalanceBase: bigint | null;
  projectedBase: bigint | null;
  balanceLedger: number | null;
  coveredLedger: number | null;
}

/**
 * Records one reconciliation. Balance and projection are both stored only when they were compared
 * at comparable coverage; a mismatch is recorded and audited, never "fixed" with an adjustment.
 */
export async function recordReconcileOutcome(
  db: Db,
  p: {
    collectionId: string;
    outcome: ReconcileOutcome;
    onChainBalanceBase: bigint | null;
    projectedBase: bigint | null;
    balanceLedger: number | null;
    coveredLedger: number | null;
  },
): Promise<void> {
  await db.query(
    `insert into reconciliation_runs(collection_id, onchain_balance_base, projected_balance_base, outcome, balance_ledger, covered_ledger)
     values ($1,$2,$3,$4,$5,$6)`,
    [
      p.collectionId,
      toTransport(p.onChainBalanceBase ?? 0n),
      toTransport(p.projectedBase ?? 0n),
      p.outcome,
      p.balanceLedger,
      p.coveredLedger,
    ],
  );
  if (p.outcome === 'mismatch')
    await audit(db, {
      action: 'reconciliation.mismatch',
      subjectType: 'collection',
      subjectId: p.collectionId,
      details: {
        onChain: String(p.onChainBalanceBase),
        projected: String(p.projectedBase),
        ledger: p.balanceLedger,
      },
    });
}

export async function latestReconciliation(
  db: Db,
  collectionId: string,
): Promise<ReconciliationRecord | null> {
  const r = (
    await db.query<Raw>(
      `select outcome, checked_at, onchain_balance_base::text as b, projected_balance_base::text as p,
              balance_ledger, covered_ledger
         from reconciliation_runs where collection_id = $1 and outcome is not null
        order by checked_at desc, id limit 1`,
      [collectionId],
    )
  )[0];
  if (!r) return null;
  const outcome = r.outcome as ReconcileOutcome;
  const compared = outcome === 'reconciled' || outcome === 'mismatch';
  return {
    outcome,
    checkedAt: ts(r.checked_at)!,
    onChainBalanceBase: compared ? bigOrNull(r.b) : null,
    projectedBase: compared ? bigOrNull(r.p) : null,
    balanceLedger: r.balance_ledger === null ? null : num(r.balance_ledger),
    coveredLedger: r.covered_ledger === null ? null : num(r.covered_ledger),
  };
}

/** Active collections with a pot: the pots the indexer follows. */
export async function activePots(
  db: Db,
): Promise<{ collectionId: string; potAddress: string; token: string }[]> {
  const rows = await db.query<Raw>(
    `select c.id, c.pot_address, a.contract_id from collections c join assets a on a.id = c.asset_id
      where c.state = 'active' and c.pot_address is not null and not c.is_synthetic order by c.activated_at, c.id`,
  );
  return rows.map((r) => ({
    collectionId: r.id as string,
    potAddress: r.pot_address as string,
    token: r.contract_id as string,
  }));
}
