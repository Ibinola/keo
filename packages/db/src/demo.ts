import {
  CIRCLE_TESTNET_USDC,
  WEDDING_MEMBERS,
  WEDDING_PAYMENTS,
  WEDDING_RATE,
  WEDDING_TERMS,
  buildTermsV1,
  randomHex32,
  sep11,
  canonicalTerms,
  termsHashHex,
  type Network,
} from '@keo/shared/server';
import { audit, one, type Db } from './util';
import {
  createDraft,
  createUser,
  ensureAsset,
  ensureFactory,
  saveRate,
  getCollection,
} from './collections';
import { addMember } from './members';

/** The deployed Prompt 10 factory and its pinned pot wasm (docs/deployment.md). Reference data only. */
export const FACTORY_CONTRACT = 'CBQJTPETDOARXJJMPGR6WLHH4FYO5ASCUCUZ3QKH23CTW4U4JOWWMTZ4';
/** sha256 of keo_pot.wasm, from contracts/release.sha256 (D29). */
export const POT_WASM_HASH = '3d54961efd9312e25e32bb7ac60a503a06eb3ce129b0a4badc6b2bd329b48200';

export interface DemoSeed {
  sessionId: string;
  collectionId: string;
  organizerId: string;
  recipientId: string;
}

/**
 * Creates an isolated, SYNTHETIC demo session holding its own copy of the Nafiu wedding scenario.
 * The rows are made up: no transaction hash, no real pot, never evidence. Everything is scoped by
 * the session id, and deleting the session removes it all.
 */
export async function createDemoSession(
  db: Db,
  p: { label: string; ttlHours?: number; now?: Date },
): Promise<DemoSeed> {
  const now = p.now ?? new Date();
  const expires = new Date(now.getTime() + (p.ttlHours ?? 24) * 3_600_000);
  return db.transaction(async (tx) => {
    const s = one(
      await tx.query<{ id: string }>(
        `insert into demo_sessions(label, seed_name, created_at, expires_at) values ($1,'wedding',$2,$3) returning id`,
        [p.label, now.toISOString(), expires.toISOString()],
      ),
    );
    const sessionId = s.id;
    const organizerId = await createUser(tx, {
      displayName: 'Dorcas',
      synthetic: true,
      demoSessionId: sessionId,
    });
    const recipientId = await createUser(tx, {
      displayName: 'Nafiu',
      synthetic: true,
      demoSessionId: sessionId,
    });
    const assetId = await ensureAsset(tx, CIRCLE_TESTNET_USDC, 'circle-usdc');
    const factoryId = await ensureFactory(
      tx,
      'testnet' satisfies Network,
      FACTORY_CONTRACT,
      POT_WASM_HASH,
    );
    const rateId = await saveRate(tx, WEDDING_RATE);
    const deadline = Math.floor(now.getTime() / 1000) + 14 * 86_400;
    const collectionId = await createDraft(tx, {
      organizerId,
      recipientId,
      title: "Nafiu's Wedding (synthetic)",
      type: 'minimum',
      assetId,
      factoryId,
      amountBase: WEDDING_TERMS.amountBase,
      goalBase: null,
      expectedMembers: 20,
      deadlineUnix: deadline,
      enteredMinor: 200_000n,
      enteredCurrency: 'NGN',
      rateId,
      synthetic: true,
      demoSessionId: sessionId,
    });
    const doc = buildTermsV1({
      network: 'Test SDF Network ; September 2015',
      factory: FACTORY_CONTRACT,
      token: CIRCLE_TESTNET_USDC.contractId,
      type: 'minimum',
      amountBase: WEDDING_TERMS.amountBase!,
      enteredWhole: 2000n,
      enteredCurrency: 'NGN',
      rate: WEDDING_RATE,
      expectedMembers: 20,
      goalBase: 0n,
      deadline,
      title: "Nafiu's Wedding (synthetic)",
      salt: randomHex32(),
      blinding: randomHex32(),
    });
    // Synthetic seeding: written straight to the active state. No chain operation took place.
    const snap = one(
      await tx.query<{ id: string }>(
        `insert into terms_snapshots(collection_id, version, canonical, terms_hash) values ($1,'1',$2,$3) returning id`,
        [collectionId, canonicalTerms(doc), termsHashHex(doc)],
      ),
    );
    const pot = `SYNTHETIC-POT-${sessionId}`;
    await tx.query(
      `update collections set terms_snapshot_id=$2, terms_hash=$3, salt=$4, state='active', pot_address=$5, activated_at=$6 where id=$1`,
      [collectionId, snap.id, termsHashHex(doc), doc.salt, pot, now.toISOString()],
    );
    for (const m of WEDDING_MEMBERS) {
      const userId = m.name === 'Dorcas' ? organizerId : null;
      const r = await addMember(tx, {
        collectionId,
        userId,
        displayName: m.name,
        actorUserId: organizerId,
      });
      if (String(r.memberNumber) !== m.memberNumber)
        throw new Error('member numbering differs from the fixture');
    }
    for (const [i, pay] of WEDDING_PAYMENTS.entries()) {
      await tx.query(
        `insert into chain_events(network, event_id, collection_id, pot_address, name, token_contract_id, asset, muxed_id, amount, closed_at, is_synthetic)
         values ('testnet',$1,$2,$3,'transfer',$4,$5,$6,$7,$8,true)`,
        [
          `${pay.eventId}:${sessionId}`,
          collectionId,
          pot,
          CIRCLE_TESTNET_USDC.contractId,
          sep11(CIRCLE_TESTNET_USDC),
          pay.memberNumber,
          pay.amountBase.toString(),
          new Date(now.getTime() - (20 - i) * 60_000).toISOString(),
        ],
      );
    }
    await audit(tx, {
      actorUserId: organizerId,
      action: 'demo.session_created',
      subjectType: 'demo_session',
      subjectId: sessionId,
    });
    await getCollection(tx, collectionId);
    return { sessionId, collectionId, organizerId, recipientId };
  });
}

/** Removes a session and everything scoped to it. */
export async function deleteDemoSession(db: Db, sessionId: string): Promise<void> {
  await db.transaction(async (tx) => {
    // Collections first (they cascade to members, events, terms), then users, then the session.
    await tx.query('delete from transaction_requests where demo_session_id = $1', [sessionId]);
    await tx.query('delete from treasury_accounts where demo_session_id = $1', [sessionId]);
    await tx.query('delete from collections where demo_session_id = $1', [sessionId]);
    await tx.query('delete from users where demo_session_id = $1', [sessionId]);
    await tx.query('delete from demo_sessions where id = $1', [sessionId]);
  });
}

export async function listSessionCollections(db: Db, sessionId: string): Promise<string[]> {
  return (
    await db.query<{ id: string }>('select id from collections where demo_session_id = $1', [
      sessionId,
    ])
  ).map((r) => r.id);
}
