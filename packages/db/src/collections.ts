import {
  KeoError,
  transition,
  assertTermsEditable,
  assertRecipientEditable,
  deriveTermsV2,
  assertTermsMatchSource,
  canonicalTermsAny,
  termsHashAnyHex,
  verifyCanonicalText,
  resolveRole,
  projectCollection,
  computeAccounting,
  toTransport,
  type Asset,
  type CollectionEvent,
  type CollectionState,
  type CollectionType,
  type CollectionView,
  type DisplayCurrency,
  type NormalizedTransfer,
  type RateSnapshot,
  type TermsDoc,
  type TermsSource,
  type TermsV2,
  type AccountingInput,
  ROUNDING_POLICY,
} from '@keo/shared/server';
import { audit, big, bigOrNull, num, one, type Db } from './util';

// ---------------------------------------------------------------- reference data
export async function ensureAsset(
  db: Db,
  a: Asset,
  kind: 'circle-usdc' | 'keotest',
): Promise<string> {
  const r = await db.query<{ id: string }>(
    `insert into assets(network, kind, code, issuer, contract_id, decimals) values ($1,$2,$3,$4,$5,$6)
     on conflict (network, code, issuer, contract_id) do update set decimals = assets.decimals returning id`,
    [a.network, kind, a.code, a.issuer, a.contractId, a.decimals],
  );
  return one(r).id;
}

export async function ensureFactory(
  db: Db,
  network: 'testnet',
  contractId: string,
  potWasmHash: string,
): Promise<string> {
  const r = await db.query<{ id: string }>(
    `insert into factories(network, contract_id, pot_wasm_hash) values ($1,$2,$3)
     on conflict (network, contract_id) do update set pot_wasm_hash = factories.pot_wasm_hash returning id`,
    [network, contractId, potWasmHash],
  );
  return one(r).id;
}

export async function saveRate(db: Db, r: RateSnapshot): Promise<string> {
  const rows = await db.query<{ id: string }>(
    `insert into rate_snapshots(currency, per_unit_micro, source, label, rounding_policy, captured_at)
     values ($1,$2,$3,$4,$5,$6) returning id`,
    [r.currency, r.perUnitMicro.toString(), r.source, r.label, r.rounding, r.capturedAt],
  );
  return one(rows).id;
}

export async function createUser(
  db: Db,
  u: {
    displayName: string;
    displayCurrency?: DisplayCurrency;
    synthetic?: boolean;
    demoSessionId?: string | null;
  },
): Promise<string> {
  const rows = await db.query<{ id: string }>(
    `insert into users(display_name, display_currency, is_synthetic, demo_session_id) values ($1,$2,$3,$4) returning id`,
    [u.displayName, u.displayCurrency ?? 'NGN', u.synthetic ?? false, u.demoSessionId ?? null],
  );
  return one(rows).id;
}

/** A viewer's own display preference. Never touches any collection. */
export async function setDisplayCurrency(
  db: Db,
  userId: string,
  c: DisplayCurrency,
): Promise<void> {
  await db.query('update users set display_currency = $2 where id = $1', [userId, c]);
}

// ---------------------------------------------------------------- collections
export interface DraftInput {
  organizerId: string;
  recipientId?: string | null;
  title: string;
  type: CollectionType;
  assetId: string;
  factoryId: string;
  amountBase: bigint | null;
  goalBase: bigint | null;
  expectedMembers: number;
  deadlineUnix: number;
  enteredMinor: bigint | null;
  enteredCurrency: DisplayCurrency;
  rateId: string;
  synthetic?: boolean;
  demoSessionId?: string | null;
}

export async function createDraft(db: Db, d: DraftInput): Promise<string> {
  const rows = await db.query<{ id: string }>(
    `insert into collections(organizer_id, recipient_id, title, type, network, asset_id, factory_id,
       settlement_amount_base, goal_base, expected_members, deadline_unix, entered_amount_minor,
       entered_currency, rate_snapshot_id, is_synthetic, demo_session_id)
     values ($1,$2,$3,$4,'testnet',$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) returning id`,
    [
      d.organizerId,
      d.recipientId ?? null,
      d.title,
      d.type,
      d.assetId,
      d.factoryId,
      d.amountBase === null ? null : toTransport(d.amountBase),
      d.goalBase === null ? null : toTransport(d.goalBase),
      d.expectedMembers,
      d.deadlineUnix,
      d.enteredMinor === null ? null : d.enteredMinor.toString(),
      d.enteredCurrency,
      d.rateId,
      d.synthetic ?? false,
      d.demoSessionId ?? null,
    ],
  );
  const id = one(rows).id;
  await audit(db, {
    actorUserId: d.organizerId,
    action: 'collection.draft_created',
    subjectType: 'collection',
    subjectId: id,
  });
  return id;
}

export interface CollectionRow {
  id: string;
  organizerId: string;
  recipientId: string | null;
  state: CollectionState;
  type: CollectionType;
  title: string;
  assetId: string;
  factoryId: string;
  amountBase: bigint | null;
  goalBase: bigint | null;
  expectedMembers: number;
  deadlineUnix: number;
  termsHash: string | null;
  potAddress: string | null;
  isSelfCollection: boolean;
  demoSessionId: string | null;
}

const COLS = `id, organizer_id, recipient_id, state, type, title, asset_id, factory_id, settlement_amount_base,
  goal_base, expected_members, deadline_unix, terms_hash, pot_address, is_self_collection, demo_session_id`;
type Raw = Record<string, unknown>;
const map = (r: Raw): CollectionRow => ({
  id: r.id as string,
  organizerId: r.organizer_id as string,
  recipientId: (r.recipient_id as string | null) ?? null,
  state: r.state as CollectionState,
  type: r.type as CollectionType,
  title: r.title as string,
  assetId: r.asset_id as string,
  factoryId: r.factory_id as string,
  amountBase: bigOrNull(r.settlement_amount_base),
  goalBase: bigOrNull(r.goal_base),
  expectedMembers: num(r.expected_members),
  deadlineUnix: num(r.deadline_unix),
  termsHash: (r.terms_hash as string | null) ?? null,
  potAddress: (r.pot_address as string | null) ?? null,
  isSelfCollection: r.is_self_collection as boolean,
  demoSessionId: (r.demo_session_id as string | null) ?? null,
});

export async function getCollection(db: Db, id: string, lock = false): Promise<CollectionRow> {
  return map(
    one(
      await db.query<Raw>(
        `select ${COLS} from collections where id = $1 ${lock ? 'for update' : ''}`,
        [id],
      ),
    ),
  );
}

/** Draft-only edits. The database trigger refuses the same changes after the draft stage. */
export async function setRecipient(
  db: Db,
  collectionId: string,
  recipientId: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    const c = await getCollection(tx, collectionId, true);
    assertRecipientEditable(c.state);
    await tx.query('update collections set recipient_id = $2, updated_at = now() where id = $1', [
      collectionId,
      recipientId,
    ]);
  });
}

/** The persisted facts terms are derived from (and verified against), read inside the caller's transaction. */
async function loadTermsSource(db: Db, c: CollectionRow): Promise<TermsSource> {
  const r = one(
    await db.query<Raw>(
      `select col.network, col.entered_amount_minor::text as entered_minor, col.entered_currency,
              a.contract_id as token, a.decimals, f.contract_id as factory,
              rs.currency as rate_currency, rs.per_unit_micro::text as rate_micro, rs.source as rate_source,
              rs.label as rate_label, rs.rounding_policy, rs.captured_at
         from collections col
         join assets a on a.id = col.asset_id
         join factories f on f.id = col.factory_id
         join rate_snapshots rs on rs.id = col.rate_snapshot_id
        where col.id = $1`,
      [c.id],
    ),
  );
  return {
    network: r.network as 'testnet',
    type: c.type,
    title: c.title,
    amountBase: c.amountBase,
    goalBase: c.goalBase,
    expectedMembers: c.expectedMembers,
    deadlineUnix: c.deadlineUnix,
    tokenContract: r.token as string,
    tokenDecimals: num(r.decimals),
    factoryContract: r.factory as string,
    enteredMinor: bigOrNull(r.entered_minor),
    enteredCurrency: r.entered_currency as DisplayCurrency,
    rate: {
      currency: r.rate_currency as DisplayCurrency,
      perUnitMicro: big(r.rate_micro),
      source: r.rate_source as RateSnapshot['source'],
      label: r.rate_label as string,
      capturedAt: new Date(r.captured_at as string | Date).toISOString(),
      rounding: r.rounding_policy as RateSnapshot['rounding'],
    },
  };
}

/** Derives (never accepts) the v2 terms document for a collection from its persisted facts. */
export async function deriveStoredTerms(
  db: Db,
  collectionId: string,
  secrets: { salt: string; blinding: string },
): Promise<TermsV2> {
  const c = await getCollection(db, collectionId);
  return deriveTermsV2(await loadTermsSource(db, c), secrets);
}

/**
 * Freezes the terms. The document is DERIVED here, from the persisted collection, asset, factory
 * and rate-snapshot rows (Terms v2, D39): callers supply only the public deployment salt and the
 * private blinding value. A `proposed` document (for example one built by a client) is accepted
 * only if it equals the derived one field for field; any difference rejects the whole call and
 * changes nothing. The database re-derives the same fields again before storing the snapshot.
 */
export async function freezeTerms(
  db: Db,
  collectionId: string,
  input: { salt: string; blinding: string; proposed?: Record<string, unknown> },
  // 'none': a self-collection (D32) keeps its draft state with frozen terms until its own
  // on-chain acceptance is submitted (no invitation exists for it).
  next: 'send_invitation' | 'submit_acceptance' | 'none',
  actorUserId: string,
): Promise<{ termsHash: string; state: CollectionState; doc: TermsV2 }> {
  return db.transaction(async (tx) => {
    const c = await getCollection(tx, collectionId, true);
    assertTermsEditable(c.state);
    const src = await loadTermsSource(tx, c);
    const doc = deriveTermsV2(src, { salt: input.salt, blinding: input.blinding });
    if (input.proposed) {
      if (canonicalTermsAny(input.proposed) !== canonicalTermsAny(doc))
        throw new KeoError('INVALID_TERMS', 'proposed terms differ from the collection');
    }
    const canonical = canonicalTermsAny(doc);
    const hash = termsHashAnyHex(doc);
    if (next === 'none' && !c.isSelfCollection)
      throw new KeoError('INVALID_TRANSITION', 'only a self-collection stays a draft');
    const state =
      next === 'none'
        ? c.state
        : transition(c.state, { type: next }, { selfCollection: c.isSelfCollection });
    const snap = one(
      await tx.query<{ id: string }>(
        `insert into terms_snapshots(collection_id, version, canonical, terms_hash) values ($1,'2',$2,$3) returning id`,
        [collectionId, canonical, hash],
      ),
    );
    await tx.query(
      `update collections set terms_snapshot_id = $2, terms_hash = $3, salt = $4, state = $5, updated_at = now() where id = $1`,
      [collectionId, snap.id, hash, doc.salt, state],
    );
    await audit(tx, {
      actorUserId,
      action: 'collection.terms_frozen',
      subjectType: 'collection',
      subjectId: collectionId,
      details: { termsHash: hash, state, version: '2' },
    });
    return { termsHash: hash, state, doc };
  });
}

/** Chain-confirmed events drive authoritative transitions; the row is locked so races serialise. */
export async function transitionCollection(
  db: Db,
  collectionId: string,
  event: CollectionEvent,
  opts: { actorUserId?: string | null; potAddress?: string; createdTxHash?: string } = {},
): Promise<CollectionState> {
  return db.transaction(async (tx) => {
    const c = await getCollection(tx, collectionId, true);
    const next = transition(c.state, event, { selfCollection: c.isSelfCollection });
    if (event.type === 'activation_confirmed') {
      if (!opts.potAddress || !opts.createdTxHash)
        throw new KeoError('INVALID_TRANSITION', 'activation needs the pot and its transaction');
      await tx.query(
        `update collections set state = $2, pot_address = $3, created_tx_hash = $4, activated_at = now(), updated_at = now() where id = $1`,
        [collectionId, next, opts.potAddress, opts.createdTxHash],
      );
    } else {
      await tx.query('update collections set state = $2, updated_at = now() where id = $1', [
        collectionId,
        next,
      ]);
    }
    await audit(tx, {
      actorUserId: opts.actorUserId ?? null,
      action: `collection.${event.type}`,
      subjectType: 'collection',
      subjectId: collectionId,
      details: { from: c.state, to: next },
    });
    return next;
  });
}

/**
 * Stored terms are re-verified before they are ever returned: the exact text must be canonical and
 * hash to the commitment (v1 and v2), and every economic field must still agree with the persisted
 * collection, asset, factory and rate snapshot. Any inconsistency is TERMS_MISMATCH.
 */
export async function getVerifiedTerms(db: Db, collectionId: string): Promise<TermsDoc> {
  const c = await getCollection(db, collectionId);
  if (!c.termsHash) throw new KeoError('NOT_FOUND');
  const snap = one(
    await db.query<{ canonical: string }>(
      'select canonical from terms_snapshots where collection_id = $1 and terms_hash = $2',
      [collectionId, c.termsHash],
    ),
  );
  const doc = verifyCanonicalText(snap.canonical, c.termsHash);
  assertTermsMatchSource(
    doc as unknown as Record<string, unknown>,
    await loadTermsSource(db, c),
    'TERMS_MISMATCH',
  );
  return doc;
}

// ---------------------------------------------------------------- accounting from rows
/**
 * Accounting rows for one collection. `maxLedger` limits events to those at or before a ledger, so a
 * projection can be compared with a balance read at that ledger (reconciliation, D51).
 */
const FLOW_COLUMNS =
  'event_id, name, pot_address, token_contract_id, asset, muxed_id::text as muxed_id, amount::text as amount';

/** Indexed events as accounting input: payments in (transfers) and positive payouts (released). */
function flowsFromEvents(events: Raw[]): {
  transfers: NormalizedTransfer[];
  releases: { id: string; amountBase: bigint }[];
} {
  const transfers: NormalizedTransfer[] = events
    .filter((e) => e.name === 'transfer')
    .map((e) => ({
      id: e.event_id as string,
      name: 'transfer',
      to: e.pot_address as string,
      contractId: e.token_contract_id as string,
      asset: e.asset as string,
      muxed: e.muxed_id === null ? null : { type: 'ScValU64', value: String(e.muxed_id) },
      amount: big(e.amount),
    }));
  const releases = events
    .filter((e) => e.name === 'released' && big(e.amount) > 0n)
    .map((e) => ({ id: e.event_id as string, amountBase: big(e.amount) }));
  return { transfers, releases };
}

/**
 * The same flows for a pot that has no collection row (read-only probes): every indexed event of
 * the pot, mapped exactly as for a collection, so payouts are never counted as payments in.
 */
export async function loadPotFlows(db: Db, network: 'testnet', pot: string) {
  return flowsFromEvents(
    await db.query<Raw>(
      `select ${FLOW_COLUMNS} from chain_events where network = $1 and pot_address = $2
        order by closed_at nulls last, id`,
      [network, pot],
    ),
  );
}

export async function loadAccountingInput(
  db: Db,
  collectionId: string,
  opts: { maxLedger?: number } = {},
): Promise<AccountingInput> {
  const c = await getCollection(db, collectionId);
  const a = one(
    await db.query<Raw>(
      'select kind, code, issuer, contract_id, decimals, network from assets where id = $1',
      [c.assetId],
    ),
  );
  const members = await db.query<Raw>(
    'select member_number, display_name from members where collection_id = $1 order by member_number',
    [collectionId],
  );
  const { transfers, releases } = flowsFromEvents(
    await db.query<Raw>(
      `select ${FLOW_COLUMNS} from chain_events
        where collection_id = $1 and ($2::bigint is null or ledger <= $2)
        order by closed_at nulls last, id`,
      [collectionId, opts.maxLedger ?? null],
    ),
  );
  const asset: Asset = {
    key: `${a.network}:${a.code}:${a.issuer}:${a.contract_id}`,
    network: 'testnet',
    code: a.code as string,
    issuer: a.issuer as string,
    contractId: a.contract_id as string,
    decimals: num(a.decimals),
  };
  const pot = c.potAddress ?? '';
  return {
    terms: {
      type: c.type,
      asset,
      amountBase: c.amountBase,
      goalBase: c.goalBase,
      expectedMembers: c.expectedMembers,
    },
    pot,
    members: members.map((m) => ({
      memberNumber: String(m.member_number),
      name: m.display_name as string,
    })),
    transfers,
    releases,
  };
}

export async function loadAccounting(db: Db, collectionId: string) {
  return computeAccounting(await loadAccountingInput(db, collectionId));
}

/**
 * Server-side access boundary. Roles come from stored facts, never from the caller; demo data is
 * visible only inside its own session; non-participants see only active collections' aggregates.
 */
export async function getCollectionView(
  db: Db,
  collectionId: string,
  viewerUserId: string | null,
  scope: { demoSessionId?: string | null } = {},
): Promise<CollectionView> {
  const c = await getCollection(db, collectionId).catch(() => {
    throw new KeoError('NOT_FOUND');
  });
  if ((scope.demoSessionId ?? null) !== c.demoSessionId) throw new KeoError('NOT_FOUND');
  const memberRows = await db.query<Raw>(
    'select member_number, user_id from members where collection_id = $1',
    [collectionId],
  );
  const role = resolveRole({
    userId: viewerUserId,
    organizerId: c.organizerId,
    recipientId: c.recipientId ?? '',
    memberUserIds: memberRows
      .map((m) => m.user_id as string | null)
      .filter((u): u is string => !!u),
  });
  if (role === 'public' && c.state !== 'active') throw new KeoError('NOT_FOUND'); // do not leak existence
  const mine = memberRows.find((m) => viewerUserId !== null && m.user_id === viewerUserId);
  const acc = await loadAccounting(db, collectionId);
  return projectCollection(role, acc, mine ? String(mine.member_number) : null);
}

export const ROUNDING = ROUNDING_POLICY;
