import {
  CIRCLE_TESTNET_USDC,
  demoRate,
  buildTermsV1,
  randomHex32,
  KeoError,
  WEDDING_RATE,
} from '@keo/shared/server';
import {
  openPglite,
  migrate,
  createUser,
  ensureAsset,
  ensureFactory,
  saveRate,
  createDraft,
  FACTORY_CONTRACT,
  POT_WASM_HASH,
  type Db,
} from '../src/index';

export async function fresh(): Promise<Db> {
  const db = await openPglite();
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
  o: { self?: boolean; title?: string } = {},
) {
  return createDraft(db, {
    organizerId: b.organizer,
    recipientId: o.self ? b.organizer : null,
    title: o.title ?? 'Test collection',
    type: 'minimum',
    assetId: b.assetId,
    factoryId: b.factoryId,
    amountBase: 12_500_000n,
    goalBase: null,
    expectedMembers: 5,
    deadlineUnix: DEADLINE,
    enteredMinor: 200_000n,
    enteredCurrency: 'NGN',
    rateId: b.rateId,
  });
}

export const termsFor = (title = 'Test collection') =>
  buildTermsV1({
    network: 'Test SDF Network ; September 2015',
    factory: FACTORY_CONTRACT,
    token: CIRCLE_TESTNET_USDC.contractId,
    type: 'minimum',
    amountBase: 12_500_000n,
    enteredWhole: 2000n,
    enteredCurrency: 'NGN',
    rate: demoRate('NGN', '2026-12-16T00:00:00.000Z'),
    expectedMembers: 5,
    goalBase: 0n,
    deadline: DEADLINE,
    title,
    salt: randomHex32(),
    blinding: randomHex32(),
  });
