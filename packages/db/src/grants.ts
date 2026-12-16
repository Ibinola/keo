import {
  KeoError,
  checkReservation,
  releasesReservation,
  TX_STATUSES,
  toTransport,
  type TreasuryPosition,
} from '@keo/shared';
import { audit, big, one, type Db } from './util';

export async function createTreasury(
  db: Db,
  p: {
    assetId: string;
    address: string;
    observedBase: bigint;
    floorBase: bigint;
    perWalletBase: bigint;
    demoSessionId?: string | null;
  },
): Promise<string> {
  const r = await db.query<{ id: string }>(
    `insert into treasury_accounts(network, asset_id, address, observed_base, observed_at, floor_base, per_wallet_base, demo_session_id)
     values ('testnet',$1,$2,$3,now(),$4,$5,$6) returning id`,
    [
      p.assetId,
      p.address,
      toTransport(p.observedBase),
      toTransport(p.floorBase),
      toTransport(p.perWalletBase),
      p.demoSessionId ?? null,
    ],
  );
  return one(r).id;
}

type Raw = Record<string, unknown>;
const position = (t: Raw): TreasuryPosition => ({
  observedBase: big(t.observed_base),
  floorBase: big(t.floor_base),
  committedBase: big(t.committed_base),
});

/** Atomic reservation: row lock, per-wallet uniqueness, per-wallet limit and treasury floor. */
export async function reserveGrant(
  db: Db,
  treasuryId: string,
  walletAddress: string,
  amountBase: bigint,
): Promise<string> {
  return db.transaction(async (tx) => {
    const t = one(
      await tx.query<Raw>(
        'select observed_base::text, floor_base::text, committed_base::text, per_wallet_base::text from treasury_accounts where id = $1 for update',
        [treasuryId],
      ),
    );
    const existing = await tx.query(
      "select 1 from treasury_grants where treasury_id = $1 and wallet_address = $2 and status <> 'failed'",
      [treasuryId, walletAddress],
    );
    checkReservation(position(t), amountBase, {
      perWalletBase: big(t.per_wallet_base),
      walletAlreadyReserved: existing.length > 0,
    });
    const g = one(
      await tx.query<{ id: string }>(
        'insert into treasury_grants(treasury_id, wallet_address, amount_base) values ($1,$2,$3) returning id',
        [treasuryId, walletAddress, toTransport(amountBase)],
      ),
    );
    await tx.query(
      'update treasury_accounts set committed_base = committed_base + $2 where id = $1',
      [treasuryId, toTransport(amountBase)],
    );
    await audit(tx, {
      action: 'grant.reserved',
      subjectType: 'treasury',
      subjectId: treasuryId,
      details: { grantId: g.id, amount: amountBase.toString() },
    });
    return g.id;
  });
}

/** The only transaction operation a treasury grant may be linked to. */
export const GRANT_OPERATION = 'grant.send';

/** Locks and validates that a request is THIS grant's own: operation, network, asset, amount, wallet, session. */
async function lockedLinkedRequest(tx: Db, g: Raw, requestId: string): Promise<Raw> {
  const r = (
    await tx.query<Raw>(
      `select id, status, operation, network, asset_id, amount_base::text as amount_base, intent, demo_session_id
         from transaction_requests where id = $1 for update`,
      [requestId],
    )
  )[0];
  const t = one(
    await tx.query<Raw>(
      'select network, asset_id, demo_session_id from treasury_accounts where id = $1',
      [g.treasury_id],
    ),
  );
  let wallet: unknown;
  try {
    wallet = (JSON.parse((r?.intent as string) ?? '{}') as { wallet?: unknown }).wallet;
  } catch {
    wallet = undefined;
  }
  if (
    !r ||
    r.operation !== GRANT_OPERATION ||
    r.network !== t.network ||
    r.asset_id !== t.asset_id ||
    r.amount_base !== g.amount_base ||
    wallet !== g.wallet_address ||
    (r.demo_session_id ?? null) !== (t.demo_session_id ?? null)
  )
    throw new KeoError('CONFLICT', 'transaction request does not belong to this grant');
  return r;
}

const GRANT_SELECT =
  'select id, treasury_id, wallet_address, amount_base::text as amount_base, status, transaction_request_id from treasury_grants where id = $1 for update';

/** Links a grant to its own transaction request (validated and locked); one request per grant. */
export async function attachRequest(db: Db, grantId: string, requestId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const g = one(await tx.query<Raw>(GRANT_SELECT, [grantId]));
    if (g.status !== 'reserved' || g.transaction_request_id)
      throw new KeoError('CONFLICT', 'grant is not awaiting a transaction');
    await lockedLinkedRequest(tx, g, requestId);
    await tx.query(
      "update treasury_grants set transaction_request_id = $2, status = 'submitted' where id = $1",
      [grantId, requestId],
    );
  });
}

/**
 * Settles a grant, validating against the linked request under row locks (grant first, then
 * request; request events lock only the request, so there is no cycle):
 *  - confirmed: only when the grant's own linked request is confirmed;
 *  - failed: an unsubmitted reservation may be released; a submitted one only when its request
 *    provably failed, expired or was cancelled. Uncertain never releases;
 *  - uncertain: only while the linked request may still land.
 * Final grants cannot be settled again, so committed balances are adjusted exactly once.
 */
export async function settleGrant(
  db: Db,
  grantId: string,
  outcome: 'confirmed' | 'failed' | 'uncertain',
): Promise<void> {
  await db.transaction(async (tx) => {
    const g = one(await tx.query<Raw>(GRANT_SELECT, [grantId]));
    if (g.status === 'confirmed' || g.status === 'failed')
      throw new KeoError('CONFLICT', 'grant already settled');
    const linked = g.transaction_request_id as string | null;
    const r = linked ? await lockedLinkedRequest(tx, g, linked) : null;
    const status = r?.status as (typeof TX_STATUSES)[number] | undefined;
    if (outcome === 'confirmed') {
      if (!r || status !== 'confirmed') throw new KeoError('TRANSACTION_UNCERTAIN');
    } else if (outcome === 'failed') {
      if (r && !releasesReservation(status as (typeof TX_STATUSES)[number]))
        throw new KeoError('TRANSACTION_UNCERTAIN');
    } else if (!r || !['submitting', 'submitted', 'uncertain'].includes(status as string)) {
      throw new KeoError('TRANSACTION_STATE', 'uncertain needs a live linked transaction');
    }
    await tx.query('select 1 from treasury_accounts where id = $1 for update', [g.treasury_id]);
    await tx.query('update treasury_grants set status = $2, settled_at = now() where id = $1', [
      grantId,
      outcome,
    ]);
    if (outcome === 'failed')
      await tx.query(
        'update treasury_accounts set committed_base = committed_base - $2 where id = $1',
        [g.treasury_id, g.amount_base],
      );
    await audit(tx, {
      action: `grant.${outcome}`,
      subjectType: 'treasury',
      subjectId: g.treasury_id as string,
      details: { grantId },
    });
  });
}

/**
 * A fresh chain balance reading. Reserved, in-flight and confirmed-after-the-reading grants stay
 * committed; earlier confirmed ones are already reflected in the balance.
 */
export async function recordObservation(
  db: Db,
  treasuryId: string,
  balanceBase: bigint,
  readAt: Date,
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.query('select 1 from treasury_accounts where id = $1 for update', [treasuryId]);
    const s = one(
      await tx.query<{ s: string }>(
        `select coalesce(sum(amount_base),0)::text as s from treasury_grants where treasury_id = $1
         and (status in ('reserved','submitted','uncertain') or (status = 'confirmed' and settled_at >= $2))`,
        [treasuryId, readAt.toISOString()],
      ),
    );
    await tx.query(
      'update treasury_accounts set observed_base = $2, observed_at = $3, committed_base = $4 where id = $1',
      [treasuryId, toTransport(balanceBase), readAt.toISOString(), s.s],
    );
  });
}

export async function getTreasury(db: Db, id: string) {
  const t = one(
    await db.query<Raw>(
      'select observed_base::text, floor_base::text, committed_base::text from treasury_accounts where id = $1',
      [id],
    ),
  );
  return position(t);
}
