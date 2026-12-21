import {
  CIRCLE_TESTNET_USDC,
  DEMO_RATES_PER_UNIT,
  makeRate,
  parseMinor,
  requiredBaseFromEntered,
  formatDecimal,
  randomHex32,
  KeoError,
  WEDDING_RATE,
  type DisplayCurrency,
} from '@keo/shared/server';
import {
  openTestDatabase,
  migrate,
  createUser,
  ensureAsset,
  ensureFactory,
  saveRate,
  createDraft,
  createRequest,
  applyEvent,
  FACTORY_CONTRACT,
  POT_WASM_HASH,
  type Db,
} from '../src/index';

export async function fresh(): Promise<Db> {
  const db = await openTestDatabase();
  await migrate(db);
  return db;
}

export const code = async (f: () => Promise<unknown> | unknown): Promise<string | null> => {
  try {
    await f();
  } catch (e) {
    return e instanceof KeoError ? e.code : `db:${(e as Error).message.slice(0, 120)}`;
  }
  return null;
};

export const rejects = async (f: () => Promise<unknown>, re: RegExp): Promise<boolean> => {
  try {
    await f();
  } catch (e) {
    return re.test((e as Error).message);
  }
  return false;
};

export const DEADLINE = 1_800_000_000;
const META = {
  source: 'demo',
  label: 'Demo rate',
  capturedAt: '2026-12-16T00:00:00.000Z',
} as const;

export async function base(db: Db) {
  const assetId = await ensureAsset(db, CIRCLE_TESTNET_USDC, 'circle-usdc');
  const factoryId = await ensureFactory(db, 'testnet', FACTORY_CONTRACT, POT_WASM_HASH);
  const rateId = await saveRate(db, WEDDING_RATE);
  const organizer = await createUser(db, { displayName: 'Dorcas' });
  const recipient = await createUser(db, { displayName: 'Nafiu' });
  return { assetId, factoryId, rateId, organizer, recipient };
}

export async function draft(
  db: Db,
  b: Awaited<ReturnType<typeof base>>,
  o: {
    self?: boolean;
    title?: string;
    type?: 'fixed' | 'minimum' | 'flexible';
    currency?: DisplayCurrency;
    entered?: string; // typed amount, e.g. "2,000"
    rate?: string; // per settlement unit, e.g. "0.80"
    amountBase?: bigint | null;
    enteredMinor?: bigint;
    rateId?: string;
    goalBase?: bigint | null;
    demoSessionId?: string | null;
  } = {},
) {
  const type = o.type ?? 'minimum';
  const currency = o.currency ?? 'NGN';
  const rateId =
    o.rateId ??
    (o.rate || o.currency
      ? await saveRate(db, makeRate(currency, o.rate ?? DEMO_RATES_PER_UNIT[currency], META))
      : b.rateId);
  const rateRow = (
    await db.query<{ per_unit_micro: string }>(
      'select per_unit_micro::text from rate_snapshots where id = $1',
      [rateId],
    )
  )[0]!;
  const rate = makeRate(currency, formatDecimal(BigInt(rateRow.per_unit_micro), 6, 0), META);
  const enteredMinor =
    o.enteredMinor ?? (type === 'flexible' ? 0n : parseMinor(o.entered ?? '2,000'));
  const amountBase =
    o.amountBase !== undefined
      ? o.amountBase
      : type === 'flexible'
        ? null
        : requiredBaseFromEntered(enteredMinor, rate, 7);
  return createDraft(db, {
    organizerId: b.organizer,
    recipientId: o.self ? b.organizer : null,
    title: o.title ?? 'Test collection',
    type,
    assetId: b.assetId,
    factoryId: b.factoryId,
    amountBase,
    goalBase: o.goalBase ?? null,
    expectedMembers: 5,
    deadlineUnix: DEADLINE,
    enteredMinor,
    enteredCurrency: currency,
    rateId,
    demoSessionId: o.demoSessionId ?? null,
  });
}

/** Only the two random values come from the caller; everything else is derived from the database. */
export const termsFor = () => ({ salt: randomHex32(), blinding: randomHex32() });

/**
 * Test fixture: a request driven to `confirmed` through the state machine (no chain), so chain
 * evidence exists exactly as migration 0007 requires. Only for tests.
 */
export async function confirmedRequest(
  db: Db,
  p: {
    actor: string;
    operation: string;
    hash: string;
    intent?: Record<string, unknown>;
    collectionId?: string;
    offerDigest?: string;
    assetId?: string;
    amountBase?: bigint;
  },
) {
  const { request } = await createRequest(db, {
    actorUserId: p.actor,
    idempotencyKey: `${p.operation}-${p.hash.slice(0, 16)}`,
    operation: p.operation,
    network: 'testnet',
    intent: JSON.stringify(p.intent ?? { test: 'confirmed', hash: p.hash }),
    collectionId: p.collectionId ?? null,
    offerDigest: p.offerDigest ?? null,
    assetId: p.assetId ?? null,
    amountBase: p.amountBase ?? null,
  });
  const at = Math.floor(Date.now() / 1000);
  await applyEvent(db, request.id, { type: 'request_authorization' });
  await applyEvent(db, request.id, {
    type: 'signed',
    envelope: 'AAAA',
    hash: p.hash,
    maxTime: at + 60,
    at,
  });
  await applyEvent(db, request.id, { type: 'send_started' });
  await applyEvent(db, request.id, { type: 'send_accepted' });
  await applyEvent(db, request.id, {
    type: 'reconciled',
    evidence: { kind: 'found', success: true, ledger: 100, feeCharged: 1n },
  });
  return request.id;
}

export const confirmedCreate = (db: Db, collectionId: string, actor: string, hash: string) =>
  confirmedRequest(db, { actor, operation: 'factory.create', hash, collectionId });
