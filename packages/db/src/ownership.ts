// Account-bound drafts, collection ownership and account-based membership (Prompt 14).
// Every read and write takes the VERIFIED account id from the session; nothing here accepts a
// role, member number or owner from the caller. Unknown and unauthorized look the same (NOT_FOUND).
import {
  BALANCE_CURRENT_SECONDS,
  KeoError,
  projectForRoles,
  resolveRoleSet,
  hasAnyRole,
  type AccountCollectionView,
  type Asset,
  type BalanceCheck,
  type CollectionState,
  type CollectionType,
  type DisplayCurrency,
  type RateSnapshot,
  type RoleSet,
} from '@keo/shared/server';
import { audit, num, one, type Db } from './util';
import {
  createDraft,
  ensureAsset,
  ensureFactory,
  freezeTerms,
  getCollection,
  loadAccounting,
  saveRate,
} from './collections';
import { addMember } from './members';
import type { InvitationStatus } from './chain';

type Raw = Record<string, unknown>;
export const MAX_ACCOUNT_DRAFTS = 50;
const DRAFT_ID_RE = /^[a-z0-9]{6,24}$/;
const CODE_RE = /^[a-z0-9]{12,24}$/;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// ---------------------------------------------------------------- drafts

export interface AccountDraftRow {
  draftId: string;
  revision: number;
  body: Record<string, unknown>;
  collectionId: string | null;
}

const mapDraft = (r: Raw): AccountDraftRow => ({
  draftId: r.draft_id as string,
  revision: num(r.revision),
  body: r.body as Record<string, unknown>,
  collectionId: (r.collection_id as string | null) ?? null,
});

export async function listAccountDrafts(db: Db, ownerId: string): Promise<AccountDraftRow[]> {
  return (
    await db.query<Raw>(
      `select draft_id, revision, body, collection_id from account_drafts where owner_id = $1 order by updated_at desc`,
      [ownerId],
    )
  ).map(mapDraft);
}

export async function getAccountDraft(
  db: Db,
  ownerId: string,
  draftId: string,
): Promise<AccountDraftRow | null> {
  if (!DRAFT_ID_RE.test(draftId)) return null;
  const r = (
    await db.query<Raw>(
      `select draft_id, revision, body, collection_id from account_drafts where owner_id = $1 and draft_id = $2`,
      [ownerId, draftId],
    )
  )[0];
  return r ? mapDraft(r) : null;
}

/** Idempotent: repeating the same create (a retried request) returns the stored draft. */
export async function createAccountDraft(
  db: Db,
  ownerId: string,
  draftId: string,
  body: Record<string, unknown>,
): Promise<AccountDraftRow> {
  if (!DRAFT_ID_RE.test(draftId)) throw new KeoError('NOT_FOUND');
  return db.transaction(async (tx) => {
    // Serialise per owner so the draft limit holds under concurrent creates.
    await tx.query('select id from users where id = $1 for update', [ownerId]);
    const existing = await getAccountDraft(tx, ownerId, draftId);
    if (existing) return existing;
    const count = num(
      one(
        await tx.query<{ n: unknown }>(
          'select count(*) as n from account_drafts where owner_id = $1',
          [ownerId],
        ),
      ).n,
    );
    if (count >= MAX_ACCOUNT_DRAFTS) throw new KeoError('CONFLICT', 'draft limit reached');
    const r = one(
      await tx.query<Raw>(
        `insert into account_drafts(owner_id, draft_id, revision, body) values ($1,$2,1,$3)
         returning draft_id, revision, body, collection_id`,
        [ownerId, draftId, JSON.stringify({ ...body, revision: 1 })],
      ),
    );
    return mapDraft(r);
  });
}

/** Optimistic write: refused if another tab or device saved first, or once terms are locked. */
export async function saveAccountDraft(
  db: Db,
  ownerId: string,
  draftId: string,
  body: Record<string, unknown>,
  expectedRevision: number,
): Promise<AccountDraftRow> {
  return db.transaction(async (tx) => {
    const cur = (
      await tx.query<Raw>(
        `select revision, collection_id from account_drafts where owner_id = $1 and draft_id = $2 for update`,
        [ownerId, draftId],
      )
    )[0];
    if (!cur) throw new KeoError('NOT_FOUND');
    if (cur.collection_id) throw new KeoError('TERMS_LOCKED');
    if (num(cur.revision) !== expectedRevision)
      throw new KeoError('CONFLICT', 'draft changed elsewhere');
    const next = expectedRevision + 1;
    return mapDraft(
      one(
        await tx.query<Raw>(
          `update account_drafts set body = $3, revision = $4, updated_at = now()
            where owner_id = $1 and draft_id = $2 returning draft_id, revision, body, collection_id`,
          [ownerId, draftId, JSON.stringify({ ...body, revision: next }), next],
        ),
      ),
    );
  });
}

/** Only an unlocked draft can be discarded. Deleting someone else's draft is a silent no-op. */
export async function deleteAccountDraft(db: Db, ownerId: string, draftId: string): Promise<void> {
  const r = await db.query<Raw>(
    `select collection_id from account_drafts where owner_id = $1 and draft_id = $2`,
    [ownerId, draftId],
  );
  if (r[0]?.collection_id) throw new KeoError('TERMS_LOCKED');
  await db.query(
    `delete from account_drafts where owner_id = $1 and draft_id = $2 and collection_id is null`,
    [ownerId, draftId],
  );
}

export interface LockInput {
  ownerId: string;
  draftId: string;
  expectedRevision: number;
  title: string;
  type: CollectionType;
  asset: Asset;
  factory: { contractId: string; potWasmHash: string };
  amountBase: bigint | null;
  goalBase: bigint | null;
  expectedMembers: number;
  deadlineUnix: number;
  enteredMinor: bigint | null;
  enteredCurrency: DisplayCurrency;
  rate: RateSnapshot;
  salt: string;
  blinding: string;
  publicCode: string;
  /** D32 self-collection: the organizer is also the recipient (no invitation, own acceptance). */
  selfCollection?: boolean;
  /** The draft body to store once locked (state and frozen-terms summary). */
  lockedBody: (termsHash: string, collectionId: string) => object;
}

/**
 * Turns an account's draft into a real collection RECORD owned by that account, with frozen
 * Terms V2 derived and re-verified from stored rows (freezeTerms). One transaction; repeating
 * it after success returns the same collection (no duplicate). This is off-chain only: no
 * invitation is sent, nothing is signed, no contract is called, the collection is not active.
 * A self-collection (D32) binds the organizer as recipient and stays a draft with frozen terms.
 */
export async function lockAccountDraft(
  db: Db,
  p: LockInput,
): Promise<{
  collectionId: string;
  termsHash: string;
  state: CollectionState;
  publicCode: string;
  created: boolean;
}> {
  if (!CODE_RE.test(p.publicCode)) throw new KeoError('INVALID_TERMS', 'public code');
  return db.transaction(async (tx) => {
    const cur = (
      await tx.query<Raw>(
        `select revision, collection_id from account_drafts where owner_id = $1 and draft_id = $2 for update`,
        [p.ownerId, p.draftId],
      )
    )[0];
    if (!cur) throw new KeoError('NOT_FOUND');
    if (cur.collection_id) {
      const c = await getCollection(tx, cur.collection_id as string);
      const code = one(
        await tx.query<{ public_code: string }>(
          'select public_code from collections where id = $1',
          [c.id],
        ),
      );
      return {
        collectionId: c.id,
        termsHash: c.termsHash ?? '',
        state: c.state,
        publicCode: code.public_code,
        created: false,
      };
    }
    if (num(cur.revision) !== p.expectedRevision)
      throw new KeoError('CONFLICT', 'draft changed elsewhere');
    const assetId = await ensureAsset(
      tx,
      p.asset,
      p.asset.code === 'KEOTEST' ? 'keotest' : 'circle-usdc',
    );
    const factoryId = await ensureFactory(
      tx,
      'testnet',
      p.factory.contractId,
      p.factory.potWasmHash,
    );
    const rateId = await saveRate(tx, p.rate);
    const collectionId = await createDraft(tx, {
      organizerId: p.ownerId,
      recipientId: p.selfCollection ? p.ownerId : null,
      title: p.title,
      type: p.type,
      assetId,
      factoryId,
      amountBase: p.amountBase,
      goalBase: p.goalBase,
      expectedMembers: p.expectedMembers,
      deadlineUnix: p.deadlineUnix,
      enteredMinor: p.enteredMinor,
      enteredCurrency: p.enteredCurrency,
      rateId,
    });
    await tx.query('update collections set public_code = $2 where id = $1', [
      collectionId,
      p.publicCode,
    ]);
    const frozen = await freezeTerms(
      tx,
      collectionId,
      { salt: p.salt, blinding: p.blinding },
      p.selfCollection ? 'none' : 'send_invitation',
      p.ownerId,
    );
    const next = num(cur.revision) + 1;
    await tx.query(
      `update account_drafts set collection_id = $3, revision = $4, body = $5, updated_at = now()
        where owner_id = $1 and draft_id = $2`,
      [
        p.ownerId,
        p.draftId,
        collectionId,
        next,
        JSON.stringify({ ...p.lockedBody(frozen.termsHash, collectionId), revision: next }),
      ],
    );
    return {
      collectionId,
      termsHash: frozen.termsHash,
      state: frozen.state,
      publicCode: p.publicCode,
      created: true,
    };
  });
}

// ---------------------------------------------------------------- collections and membership

export interface AccountCollectionSummary {
  cover?: string;
  id: string;
  title: string;
  state: CollectionState;
  type: CollectionType;
  publicCode: string | null;
  deadlineUnix: number;
  roles: RoleSet;
  /** Display names chosen by the people themselves; never proof of identity. */
  organizerName: string;
  /** Null until someone has joined as the recipient. */
  recipientName: string | null;
  /** Settlement money received and not yet sent on, in base units (totals only, no payer). */
  heldBase: bigint;
  /** Successful payouts of more than zero. */
  payouts: number;
  /** A step for this collection, or this account's own payment, was sent and is not settled. */
  pending: boolean;
  /**
   * The last comparison found that the records and the network balance do not agree, or a check
   * that could not finish saw a balance the index has not caught up with.
   */
  unmatched: boolean;
  /** How recently the balance was confirmed. Null for a collection that never opened. */
  check: BalanceCheck | null;
  /** The organizer paused new payments through Keo. Says nothing once the closing date passed. */
  paused: boolean;
  /**
   * The amount rule still lets this account pay something: false for a Fixed member who has paid in
   * full. Null for someone who has not joined. Closing, pausing and the checks are separate.
   */
  mayPay: boolean | null;
  /** This account's own preference; nobody else sees it. */
  archived: boolean;
  /** The latest recipient invitation. Organizer only. */
  invitation: InvitationStatus | null;
}

/**
 * Every real (non-synthetic) collection this account organizes, receives or belongs to, or just
 * the one asked for. Money comes from indexed events, exactly as the accounting counts it.
 */
export async function listAccountCollections(
  db: Db,
  accountId: string,
  onlyId: string | null = null,
): Promise<AccountCollectionSummary[]> {
  const rows = await db.query<Raw>(
    `select c.id, c.title, c.state, c.type, c.public_code, c.deadline_unix, c.organizer_id, c.recipient_id,
            (select d.body->'input'->>'cover' from account_drafts d
              where d.collection_id=c.id and d.owner_id=c.organizer_id limit 1) as cover,
            m.member_number, c.settlement_amount_base::text as asked, o.display_name as organizer_name, r.display_name as recipient_name,
            money.held::text as held, money.payouts, money.mine::text as mine, ar.archived_at,
            exists (select 1 from contribution_pauses cp where cp.collection_id = c.id) as paused,
            (select rr.outcome from reconciliation_runs rr
              where rr.collection_id = c.id and rr.outcome in ('reconciled','mismatch','history_gap')
              order by rr.checked_at desc, rr.id limit 1) as compared,
            last.outcome as last_outcome,
            (last.outcome = 'lag' and last.onchain_balance_base <> last.projected_balance_base
              and coalesce((select k.covered_ledger from indexer_cursors k
                             where k.network = 'testnet' and k.stream = 'pot:' || c.pot_address), 0)
                  < last.balance_ledger) as uncounted,
            good.at as confirmed_at,
            good.at > now() - make_interval(secs => $3) as recent,
            exists (select 1 from pot_verifications v where v.collection_id = c.id
                     and v.status <> 'verified' and v.checked_at > good.at) as failed_since,
            (exists (select 1 from transaction_requests q
                      where q.collection_id = c.id and q.status in ('submitting','submitted','uncertain')
                        and (q.operation like 'factory.%' or q.operation = 'pot.release' or q.actor_user_id = $1))
              or exists (select 1 from contribution_attempts t join transaction_requests q on q.id = t.request_id
                          where t.collection_id = c.id and t.user_id = $1 and t.resolved_at is null
                            and q.status = 'confirmed')) as pending,
            case when c.organizer_id = $1 then (
              select case when i.declined_at is not null then 'declined' when i.consumed_at is not null and c.recipient_id is not null then 'used'
                          when i.consumed_at is not null or i.revoked_at is not null then 'revoked' when least(i.expires_at, c.deadline_at) <= now() then 'expired'
                          else 'open' end
                from invitations i where i.collection_id = c.id and i.kind = 'recipient'
               order by i.created_at desc limit 1) end as invitation
       from collections c
       join assets a on a.id = c.asset_id
       join users o on o.id = c.organizer_id
       left join users r on r.id = c.recipient_id
       left join members m on m.collection_id = c.id and m.user_id = $1
       left join collection_archives ar on ar.collection_id = c.id and ar.user_id = $1
       left join lateral (
         select rr.outcome, rr.onchain_balance_base, rr.projected_balance_base, rr.balance_ledger
           from reconciliation_runs rr where rr.collection_id = c.id and rr.outcome is not null
          order by rr.checked_at desc, rr.id limit 1) last on true
       left join lateral (
         select max(rr.checked_at) as at from reconciliation_runs rr
          where rr.collection_id = c.id and rr.outcome = 'reconciled') good on true
       cross join lateral (
         select coalesce(sum(case e.name when 'transfer' then e.amount else -e.amount end), 0) as held,
                count(*) filter (where e.name = 'released' and e.amount > 0) as payouts,
                coalesce(sum(e.amount) filter (where e.name = 'transfer' and e.muxed_id = m.member_number), 0) as mine
           from chain_events e
          where e.collection_id = c.id and e.token_contract_id = a.contract_id) money
      where not c.is_synthetic and (c.organizer_id = $1 or c.recipient_id = $1 or m.user_id = $1)
        and ($2::uuid is null or c.id = $2)
      order by c.created_at desc`,
    [accountId, onlyId, BALANCE_CURRENT_SECONDS],
  );
  return rows.map((r) => ({
    id: r.id as string,
    title: r.title as string,
    ...(typeof r.cover === 'string' ? { cover: r.cover } : {}),
    state: r.state as CollectionState,
    type: r.type as CollectionType,
    publicCode: (r.public_code as string | null) ?? null,
    deadlineUnix: num(r.deadline_unix),
    roles: {
      organizer: r.organizer_id === accountId,
      recipient: r.recipient_id === accountId,
      memberNumber:
        r.member_number === null || r.member_number === undefined ? null : String(r.member_number),
    },
    organizerName: r.organizer_name as string,
    recipientName: (r.recipient_name as string | null) ?? null,
    heldBase: BigInt(String(r.held)),
    payouts: num(r.payouts),
    pending:
      r.pending === true ||
      ['acceptance_pending', 'revocation_pending', 'activation_pending'].includes(
        r.state as string,
      ),
    unmatched: r.compared === 'mismatch' || r.compared === 'history_gap' || r.uncounted === true,
    check:
      r.state !== 'active'
        ? null
        : {
            state:
              r.last_outcome !== 'reconciled' || r.failed_since === true
                ? 'unconfirmed'
                : r.recent === true
                  ? 'current'
                  : 'old',
            at: r.confirmed_at ? new Date(r.confirmed_at as string).toISOString() : null,
          },
    paused: r.paused === true,
    mayPay:
      r.member_number === null || r.member_number === undefined
        ? null
        : r.type !== 'fixed' || BigInt(String(r.mine)) < BigInt(String(r.asked)),
    archived: r.archived_at !== null,
    invitation: (r.invitation as InvitationStatus | null) ?? null,
  }));
}

/** One collection's summary for someone with a role in it; anyone else gets NOT_FOUND. */
export async function accountCollectionSummary(
  db: Db,
  collectionId: string,
  accountId: string,
): Promise<AccountCollectionSummary> {
  if (!UUID_RE.test(collectionId)) throw new KeoError('NOT_FOUND');
  return one(await listAccountCollections(db, accountId, collectionId));
}

async function rolesFor(db: Db, collectionId: string, accountId: string | null): Promise<RoleSet> {
  const c = await getCollection(db, collectionId);
  const members = await db.query<Raw>(
    'select user_id, member_number from members where collection_id = $1 and user_id is not null',
    [collectionId],
  );
  return resolveRoleSet({
    userId: accountId,
    organizerId: c.organizerId,
    recipientId: c.recipientId,
    members: members.map((m) => ({
      userId: m.user_id as string,
      memberNumber: String(m.member_number),
    })),
  });
}

/** Refuses anyone without a role in this collection, as if it did not exist. */
export async function assertCollectionRole(
  db: Db,
  collectionId: string,
  accountId: string,
): Promise<void> {
  if (!UUID_RE.test(collectionId)) throw new KeoError('NOT_FOUND');
  if (!hasAnyRole(await rolesFor(db, collectionId, accountId))) throw new KeoError('NOT_FOUND');
}

export interface AccountCollectionDetail {
  cover?: string;
  id: string;
  title: string;
  state: CollectionState;
  type: CollectionType;
  publicCode: string | null;
  deadlineUnix: number;
  termsHash: string | null;
  /**
   * What a contributor needs before paying (D59): who organizes, who receives and the agreed
   * amount. Shown to anyone allowed to open the collection; never any individual contribution.
   */
  organizerName: string;
  /** Null until someone has joined as the recipient. */
  recipientName: string | null;
  /** The organizer is also the recipient (D32). */
  selfCollection: boolean;
  amountBase: bigint | null;
  goalBase: bigint | null;
  /**
   * What the organizer typed when the terms were locked, and the kind and time of the rate used
   * then. Fixed with the terms: later rates never change it. Null when no amount was asked.
   */
  entered: {
    minor: bigint;
    currency: DisplayCurrency;
    source: RateSnapshot['source'];
    ratedAt: string;
  } | null;
  expectedMembers: number;
  /** The organizer paused new payments through Keo. Says nothing once the closing date passed. */
  paused: boolean;
  view: AccountCollectionView;
}

async function detail(db: Db, id: string, roles: RoleSet): Promise<AccountCollectionDetail> {
  const c = await getCollection(db, id);
  const facts = one(
    await db.query<{
      cover: string | null;
      public_code: string | null;
      organizer_name: string;
      recipient_name: string | null;
      paused: boolean;
      entered_minor: string | null;
      entered_currency: DisplayCurrency;
      rate_source: RateSnapshot['source'];
      rated_at: string | Date;
    }>(
      `select exists (select 1 from contribution_pauses cp where cp.collection_id = c.id) as paused, c.public_code, o.display_name as organizer_name, r.display_name as recipient_name, d.body->'input'->>'cover' as cover,
              c.entered_amount_minor::text as entered_minor, c.entered_currency, rs.source as rate_source, rs.captured_at as rated_at
         from collections c join users o on o.id = c.organizer_id
         join rate_snapshots rs on rs.id = c.rate_snapshot_id
         left join users r on r.id = c.recipient_id
         left join account_drafts d on d.collection_id=c.id and d.owner_id=c.organizer_id
        where c.id = $1`,
      [id],
    ),
  );
  return {
    id,
    title: c.title,
    state: c.state,
    type: c.type,
    publicCode: facts.public_code,
    ...(facts.cover ? { cover: facts.cover } : {}),
    deadlineUnix: c.deadlineUnix,
    termsHash: c.termsHash,
    organizerName: facts.organizer_name,
    recipientName: facts.recipient_name,
    selfCollection: c.recipientId === c.organizerId,
    amountBase: c.amountBase,
    goalBase: c.goalBase,
    entered:
      facts.entered_minor === null
        ? null
        : {
            minor: BigInt(facts.entered_minor),
            currency: facts.entered_currency,
            source: facts.rate_source,
            ratedAt: new Date(facts.rated_at).toISOString(),
          },
    expectedMembers: c.expectedMembers,
    paused: facts.paused,
    view: projectForRoles(roles, await loadAccounting(db, id)),
  };
}

/** The collection as THIS account may see it. No role: NOT_FOUND (existence is not revealed). */
export async function getAccountCollection(
  db: Db,
  collectionId: string,
  accountId: string,
): Promise<AccountCollectionDetail> {
  if (!UUID_RE.test(collectionId)) throw new KeoError('NOT_FOUND');
  const row = (
    await db.query<Raw>('select is_synthetic from collections where id = $1', [collectionId])
  )[0];
  if (!row || row.is_synthetic) throw new KeoError('NOT_FOUND');
  const roles = await rolesFor(db, collectionId, accountId);
  if (!hasAnyRole(roles)) throw new KeoError('NOT_FOUND');
  return detail(db, collectionId, roles);
}

/**
 * The contribution-link view (/c/<code>). Anyone may see an ACTIVE collection's aggregate
 * totals; an account with a role sees its combined permitted view at any state. Otherwise
 * NOT_FOUND, so a code for a collection that is not yet open reveals nothing.
 */
export async function getCollectionByCode(
  db: Db,
  code: string,
  accountId: string | null,
): Promise<AccountCollectionDetail> {
  if (!CODE_RE.test(code)) throw new KeoError('NOT_FOUND');
  const r = (
    await db.query<Raw>(
      'select id, state from collections where public_code = $1 and not is_synthetic',
      [code],
    )
  )[0];
  if (!r) throw new KeoError('NOT_FOUND');
  const roles = await rolesFor(db, r.id as string, accountId);
  if (!hasAnyRole(roles) && r.state !== 'active') throw new KeoError('NOT_FOUND');
  return detail(db, r.id as string, roles);
}

/**
 * Account-based membership. The member is derived from the signed-in account, never from a name,
 * URL, form field or stored client mapping. Repeated or concurrent joins by the same account
 * return the same member number (collection row lock plus a unique index). The organizer may
 * join their own collection as a contributor; they are never added automatically. Membership
 * opens only when the collection is active (live activation arrives with the sponsor milestone).
 */
/** Angle brackets or C0 control characters (checked by code point, not a control-char regex). */
function hasControlOrAngle(s: string): boolean {
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (c < 0x20 || c === 0x7f || ch === '<' || ch === '>') return true;
  }
  return false;
}

export async function joinCollection(
  db: Db,
  p: { code: string; accountId: string; displayName?: string | null },
  now: () => Date = () => new Date(),
): Promise<{ collectionId: string; memberNumber: number; created: boolean }> {
  if (!CODE_RE.test(p.code)) throw new KeoError('NOT_FOUND');
  // An optional name for this collection only; the account's own name otherwise.
  const chosen = p.displayName == null ? null : p.displayName.normalize('NFC').trim();
  if (chosen !== null && (chosen.length < 1 || chosen.length > 60 || hasControlOrAngle(chosen)))
    throw new KeoError('INVALID_NAME');
  return db.transaction(async (tx) => {
    const r = (
      await tx.query<Raw>(
        'select id, state, deadline_unix from collections where public_code = $1 and not is_synthetic for update',
        [p.code],
      )
    )[0];
    if (!r) throw new KeoError('NOT_FOUND');
    const roles = await rolesFor(tx, r.id as string, p.accountId);
    if (r.state !== 'active') {
      if (!hasAnyRole(roles)) throw new KeoError('NOT_FOUND');
      throw new KeoError('INVALID_TRANSITION', 'collection is not open for contributions');
    }
    // Nobody new once it has closed (D77), by the time read after the row is locked. Someone who
    // already joined still gets the same member back.
    if (roles.memberNumber === null && now().getTime() >= num(r.deadline_unix) * 1000)
      throw new KeoError('COLLECTION_CLOSED');
    const name = one(
      await tx.query<{ display_name: string }>(
        'select display_name from users where id = $1 and webauthn_user_handle is not null',
        [p.accountId],
      ),
    ).display_name;
    const j = await addMember(tx, {
      collectionId: r.id as string,
      userId: p.accountId,
      displayName: chosen ?? name,
      actorUserId: p.accountId,
    });
    if (!j.created)
      await audit(tx, {
        actorUserId: p.accountId,
        action: 'member.rejoin_reused',
        subjectType: 'collection',
        subjectId: r.id as string,
        details: { memberNumber: j.memberNumber },
      });
    return { collectionId: r.id as string, memberNumber: j.memberNumber, created: j.created };
  });
}

// ---------------------------------------------------------------- activity

export interface AccountActivityRow {
  eventId: string;
  kind: 'payment' | 'payout';
  collectionId: string;
  title: string;
  recipientName: string | null;
  /** A payout whose fixed recipient is this account: money it received. */
  received: boolean;
  amountBase: bigint;
  txHash: string;
  closedAt: string | null;
}

/**
 * What this account may already see in each collection, newest first: payments credited to its own
 * member number, and payouts of collections it organizes, receives or belongs to. Other members'
 * payments are never listed here.
 */
export async function listAccountActivity(
  db: Db,
  accountId: string,
  limit = 50,
): Promise<AccountActivityRow[]> {
  const rows = await db.query<Raw>(
    `select e.event_id, e.name, c.id, c.title, r.display_name as recipient_name,
            (e.name = 'released' and c.recipient_id = $1) as received, e.amount::text as amount, e.tx_hash, e.closed_at
       from collections c
       join chain_events e on e.collection_id = c.id and not e.is_synthetic
       join assets t on t.id = c.asset_id and t.contract_id = e.token_contract_id
       left join users r on r.id = c.recipient_id
       left join members m on m.collection_id = c.id and m.user_id = $1
      where not c.is_synthetic
        and ((e.name = 'transfer' and m.member_number is not null and e.muxed_id = m.member_number)
          or (e.name = 'released'
              and (c.organizer_id = $1 or c.recipient_id = $1 or m.user_id is not null)))
      order by e.ledger desc, e.event_id desc
      limit $2`,
    [accountId, limit],
  );
  return rows.map((r) => ({
    eventId: r.event_id as string,
    kind: r.name === 'released' ? 'payout' : 'payment',
    collectionId: r.id as string,
    title: r.title as string,
    recipientName: (r.recipient_name as string | null) ?? null,
    received: r.received === true,
    amountBase: BigInt(r.amount as string),
    txHash: r.tx_hash as string,
    closedAt:
      r.closed_at === null
        ? null
        : r.closed_at instanceof Date
          ? r.closed_at.toISOString()
          : String(r.closed_at),
  }));
}
