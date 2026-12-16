import {
  KeoError,
  transition,
  assertTermsEditable,
  assertRecipientEditable,
  canonicalTerms,
  termsHashHex,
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
  type TermsV1,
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
  enteredMinor: bigint;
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
      d.enteredMinor.toString(),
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

/**
 * Freezes the terms: verifies the document against the stored columns, stores the exact canonical
 * text (the database re-checks its SHA-256) and moves the collection out of draft.
 */
export async function freezeTerms(
  db: Db,
  collectionId: string,
  doc: TermsV1,
  next: 'send_invitation' | 'submit_acceptance',
  actorUserId: string,
): Promise<{ termsHash: string; state: CollectionState }> {
  return db.transaction(async (tx) => {
    const c = await getCollection(tx, collectionId, true);
    assertTermsEditable(c.state);
    const asset = one(
      await tx.query<{ contract_id: string }>('select contract_id from assets where id = $1', [
        c.assetId,
      ]),
    );
    const factory = one(
      await tx.query<{ contract_id: string }>('select contract_id from factories where id = $1', [
        c.factoryId,
      ]),
    );
    const matches =
      doc.type === c.type &&
      doc.amount_base === (c.amountBase ?? 0n).toString() &&
      doc.goal_base === (c.goalBase ?? 0n).toString() &&
      doc.expected_members === String(c.expectedMembers) &&
      doc.deadline === String(c.deadlineUnix) &&
      doc.title.normalize('NFC') === c.title.normalize('NFC') &&
      doc.token === asset.contract_id &&
      doc.factory === factory.contract_id;
    if (!matches) throw new KeoError('INVALID_TERMS', 'terms document does not match the draft');
    const canonical = canonicalTerms(doc);
    const hash = termsHashHex(doc);
    const state = transition(c.state, { type: next }, { selfCollection: c.isSelfCollection });
    const snap = one(
      await tx.query<{ id: string }>(
        `insert into terms_snapshots(collection_id, version, canonical, terms_hash) values ($1,'1',$2,$3) returning id`,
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
      details: { termsHash: hash, state },
    });
    return { termsHash: hash, state };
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

/** Stored terms are re-verified against the commitment before they are ever returned. */
export async function getVerifiedTerms(db: Db, collectionId: string): Promise<TermsV1> {
  const c = await getCollection(db, collectionId);
  if (!c.termsHash) throw new KeoError('NOT_FOUND');
  const snap = one(
    await db.query<{ canonical: string }>(
      'select canonical from terms_snapshots where collection_id = $1 and terms_hash = $2',
      [collectionId, c.termsHash],
    ),
  );
  const doc = JSON.parse(snap.canonical) as TermsV1;
  if (termsHashHex(doc) !== c.termsHash) throw new KeoError('TERMS_MISMATCH');
  return doc;
}

// ---------------------------------------------------------------- accounting from rows
export async function loadAccountingInput(db: Db, collectionId: string): Promise<AccountingInput> {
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
  const events = await db.query<Raw>(
    `select event_id, name, pot_address, token_contract_id, asset, muxed_id::text as muxed_id, amount::text as amount
       from chain_events where collection_id = $1 order by closed_at nulls last, id`,
    [collectionId],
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
