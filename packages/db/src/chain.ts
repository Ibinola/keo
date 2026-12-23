// Prompt 15 repositories: wallet deployment evidence, factory offers, recipient acceptances and
// check codes, recipient invitations (bind, decline, replace) and sponsor request bookkeeping.
// Migration 0007 enforces the evidence rules again in the database.
import { createHash, timingSafeEqual } from 'node:crypto';
import {
  KeoError,
  hashInvitationToken,
  newInvitationToken,
  type CollectionState,
  type TxRequest,
} from '@keo/shared/server';
import { audit, bigOrNull, num, one, type Db } from './util';
import { getCollection } from './collections';
import { getRequest } from './txrequests';

type Raw = Record<string, unknown>;

// ---------------------------------------------------------------- sponsor requests

export interface ChainRequest extends TxRequest {
  collectionId: string | null;
  offerDigest: string | null;
  preparedEntry: string | null;
  signatureExpirationLedger: number | null;
  signerAddress: string | null;
  createdAt: string;
}

export async function getChainRequest(db: Db, id: string): Promise<ChainRequest> {
  const base = await getRequest(db, id);
  const r = one(
    await db.query<Raw>(
      `select collection_id, offer_digest, prepared_entry, signature_expiration_ledger, signer_address, created_at
         from transaction_requests where id = $1`,
      [id],
    ),
  );
  return {
    ...base,
    collectionId: (r.collection_id as string | null) ?? null,
    offerDigest: (r.offer_digest as string | null) ?? null,
    preparedEntry: (r.prepared_entry as string | null) ?? null,
    signatureExpirationLedger:
      r.signature_expiration_ledger === null ? null : num(r.signature_expiration_ledger),
    signerAddress: (r.signer_address as string | null) ?? null,
    createdAt: new Date(r.created_at as string).toISOString(),
  };
}

/** Records the single authorization entry the sponsor prepared and moves to awaiting_authorization. */
export async function setPrepared(
  db: Db,
  id: string,
  p: { entry: string; expirationLedger: number; signer: string },
): Promise<void> {
  await db.transaction(async (tx) => {
    const r = one(
      await tx.query<Raw>(
        'select status, prepared_entry from transaction_requests where id = $1 for update',
        [id],
      ),
    );
    if (r.status !== 'prepared' || r.prepared_entry)
      throw new KeoError('TRANSACTION_STATE', 'already prepared');
    await tx.query(
      `update transaction_requests set prepared_entry = $2, signature_expiration_ledger = $3, signer_address = $4,
         status = 'awaiting_authorization', updated_at = now() where id = $1`,
      [id, p.entry, p.expirationLedger, p.signer],
    );
    await tx.query(
      `insert into transaction_request_events(request_id, event_type, from_status, to_status) values ($1,'request_authorization','prepared','awaiting_authorization')`,
      [id],
    );
  });
}

/** Requests of one actor for one operation (and offer or collection), newest first. */
export async function findRequests(
  db: Db,
  q: { actorId: string; operation: string; offerDigest?: string; collectionId?: string },
): Promise<ChainRequest[]> {
  const rows = await db.query<{ id: string }>(
    `select id from transaction_requests where actor_user_id = $1 and operation = $2
       and ($3::text is null or offer_digest = $3) and ($4::uuid is null or collection_id = $4)
     order by created_at desc, id`,
    [q.actorId, q.operation, q.offerDigest ?? null, q.collectionId ?? null],
  );
  return Promise.all(rows.map((r) => getChainRequest(db, r.id)));
}

/**
 * Durable rolling limit on signed requests: null while fewer than `limit` were signed in the last
 * `hours`, otherwise when the next one can pass. That is when the `limit`-th newest leaves the
 * window, because then only `limit - 1` are left in it.
 */
export async function signedLimitClearsAt(
  db: Db,
  q: { actorId?: string; operations: readonly string[]; hours: number; limit: number },
): Promise<Date | null> {
  const r = await db.query<{ clears: string | Date }>(
    `select signed_at + make_interval(hours => $1) as clears from transaction_requests
      where signed_at is not null and signed_at > now() - make_interval(hours => $1)
        and operation = any($2) and ($3::uuid is null or actor_user_id = $3)
      order by signed_at desc offset $4 limit 1`,
    [q.hours, [...q.operations], q.actorId ?? null, q.limit - 1],
  );
  return r[0] ? new Date(r[0].clears) : null;
}

// ---------------------------------------------------------------- wallets

export interface AccountWallet {
  id: string;
  userId: string;
  status: 'pending' | 'deployed' | 'failed';
  address: string | null;
  deployRequestId: string | null;
  failureReason: string | null;
  credential: { rowId: string; credentialId: string; publicKeyHex: string; rpId: string } | null;
}

/** The account's Testnet smart-account wallet row with the passkey it is (to be) controlled by. */
export async function getAccountWallet(db: Db, accountId: string): Promise<AccountWallet | null> {
  const r = (
    await db.query<Raw>(
      `select w.id, w.user_id, w.status, w.address, w.deploy_request_id, w.failure_reason,
              c.id as cred_row, c.credential_id, c.public_key_hex, c.rp_id
         from wallets w left join passkey_credentials c on c.id = w.credential_id and c.user_id = w.user_id
        where w.user_id = $1 and w.network = 'testnet' and w.kind = 'smart-account'
        order by (w.status = 'failed'), w.created_at desc limit 1`,
      [accountId],
    )
  )[0];
  if (!r) return null;
  return {
    id: r.id as string,
    userId: r.user_id as string,
    status: r.status as AccountWallet['status'],
    address: (r.address as string | null) ?? null,
    deployRequestId: (r.deploy_request_id as string | null) ?? null,
    failureReason: (r.failure_reason as string | null) ?? null,
    credential: r.cred_row
      ? {
          rowId: r.cred_row as string,
          credentialId: r.credential_id as string,
          publicKeyHex: r.public_key_hex as string,
          rpId: r.rp_id as string,
        }
      : null,
  };
}

export async function setWalletDeployRequest(
  db: Db,
  walletId: string,
  requestId: string,
): Promise<void> {
  await db.query(
    `update wallets set deploy_request_id = $2, failure_reason = null, updated_at = now()
      where id = $1 and status = 'pending'`,
    [walletId, requestId],
  );
}

/** Pending to deployed, with the confirmed request and the on-chain verification (trigger-checked). */
export async function markWalletDeployed(
  db: Db,
  walletId: string,
  p: { address: string; requestId: string; wasmHash: string },
): Promise<void> {
  await db.transaction(async (tx) => {
    const w = one(
      await tx.query<Raw>('select status, user_id from wallets where id = $1 for update', [
        walletId,
      ]),
    );
    if (w.status === 'deployed') return;
    await tx.query(
      `update wallets set status = 'deployed', address = $2, deploy_request_id = $3, wasm_hash = $4,
         verified_at = now(), failure_reason = null, updated_at = now() where id = $1`,
      [walletId, p.address, p.requestId, p.wasmHash],
    );
    await audit(tx, {
      actorUserId: w.user_id as string,
      action: 'wallet.deployed',
      subjectType: 'wallet',
      subjectId: walletId,
      details: { address: p.address },
    });
  });
}

/** Records why the last attempt did not finish; the wallet stays pending (no address invented). */
export async function noteWalletProblem(db: Db, walletId: string, reason: string): Promise<void> {
  await db.query(
    `update wallets set failure_reason = $2, updated_at = now() where id = $1 and status = 'pending'`,
    [walletId, reason.slice(0, 200)],
  );
}

export async function deployedWalletOf(db: Db, userId: string): Promise<string | null> {
  const r = (
    await db.query<{ address: string }>(
      `select address from wallets where user_id = $1 and network = 'testnet' and kind = 'smart-account' and status = 'deployed'`,
      [userId],
    )
  )[0];
  return r?.address ?? null;
}

// ---------------------------------------------------------------- recipient invitations

const sha = (t: string) => createHash('sha256').update(t, 'utf8').digest('hex');

/**
 * Creates the recipient invitation for an account collection: organizer only, before anything is
 * accepted on-chain. Earlier unused invitations are revoked and an unaccepted bound recipient is
 * released (replacement). The token is returned once; only its hash is stored.
 * It never outlives the closing date: after that the collection can no longer open (F10). The date
 * is applied wherever an invitation is read, so links made before this rule follow it too.
 */
export async function inviteRecipient(
  db: Db,
  p: { collectionId: string; organizerId: string; ttlSeconds: number },
  now = new Date(),
): Promise<{ token: string; expiresAt: Date }> {
  return db.transaction(async (tx) => {
    const c = await getCollection(tx, p.collectionId, true);
    if (c.organizerId !== p.organizerId || c.demoSessionId) throw new KeoError('NOT_FOUND');
    if (c.isSelfCollection) throw new KeoError('INVALID_TRANSITION', 'self-collection');
    if (!['invitation_pending', 'revoked', 'approval_expired'].includes(c.state))
      throw new KeoError('INVALID_TRANSITION', c.state);
    if (c.deadlineUnix * 1000 <= now.getTime()) throw new KeoError('DEADLINE_PASSED');
    await tx.query(
      `update invitations set revoked_at = now() where collection_id = $1 and kind = 'recipient'
         and consumed_at is null and revoked_at is null`,
      [c.id],
    );
    let state: CollectionState = c.state;
    if (state !== 'invitation_pending') {
      await tx.query(
        `update collections set state = 'invitation_pending', updated_at = now() where id = $1`,
        [c.id],
      );
      state = 'invitation_pending';
    }
    if (c.recipientId)
      await tx.query(
        'update collections set recipient_id = null, updated_at = now() where id = $1',
        [c.id],
      );
    await tx.query(
      `update collection_offers set status = 'abandoned', updated_at = now() where collection_id = $1 and status = 'open'`,
      [c.id],
    );
    const { token, tokenHash } = newInvitationToken();
    const row = one(
      await tx.query<{ expires_at: Date }>(
        `insert into invitations(collection_id, kind, token_hash, created_by, expires_at)
         values ($1,'recipient',$2,$3, now() + make_interval(secs => $4)) returning expires_at`,
        [c.id, tokenHash, p.organizerId, p.ttlSeconds],
      ),
    );
    await audit(tx, {
      actorUserId: p.organizerId,
      action: 'invitation.created',
      subjectType: 'collection',
      subjectId: c.id,
      details: { kind: 'recipient', replaced: true, state },
    });
    const ends = Math.min(new Date(row.expires_at).getTime(), c.deadlineUnix * 1000);
    return { token, expiresAt: new Date(ends) };
  });
}

/** Organizer cancels every unused recipient invitation and releases an unaccepted recipient. */
export async function cancelRecipientInvitation(
  db: Db,
  p: { collectionId: string; organizerId: string },
): Promise<void> {
  await db.transaction(async (tx) => {
    const c = await getCollection(tx, p.collectionId, true);
    if (c.organizerId !== p.organizerId) throw new KeoError('NOT_FOUND');
    if (c.state !== 'invitation_pending') throw new KeoError('INVALID_TRANSITION', c.state);
    await tx.query(
      `update invitations set revoked_at = now() where collection_id = $1 and kind = 'recipient'
         and consumed_at is null and revoked_at is null`,
      [c.id],
    );
    if (c.recipientId && !c.isSelfCollection)
      await tx.query(
        'update collections set recipient_id = null, updated_at = now() where id = $1',
        [c.id],
      );
    await tx.query(
      `update collection_offers set status = 'abandoned', updated_at = now() where collection_id = $1 and status = 'open'`,
      [c.id],
    );
    await audit(tx, {
      actorUserId: p.organizerId,
      action: 'invitation.cancelled',
      subjectType: 'collection',
      subjectId: c.id,
    });
  });
}

export type InvitationStatus = 'open' | 'used' | 'declined' | 'revoked' | 'expired';
export interface InvitationView {
  collectionId: string;
  status: InvitationStatus;
  expiresAt: string;
  boundToYou: boolean;
}

/** What a holder of the token may learn: the collection and the invitation's state. */
export async function readRecipientInvitation(
  db: Db,
  token: string,
  accountId: string | null,
  now = new Date(),
): Promise<InvitationView> {
  let hash: string;
  try {
    hash = hashInvitationToken(token);
  } catch {
    throw new KeoError('NOT_FOUND');
  }
  const r = (
    await db.query<Raw>(
      `select i.collection_id, least(i.expires_at, c.deadline_at) as expires_at, i.consumed_at, i.consumed_by,
              i.revoked_at, i.declined_at, c.recipient_id
         from invitations i join collections c on c.id = i.collection_id
        where i.token_hash = $1 and i.kind = 'recipient' and not c.is_synthetic`,
      [hash],
    )
  )[0];
  if (!r) throw new KeoError('NOT_FOUND');
  const boundToYou =
    accountId !== null && r.consumed_by === accountId && r.recipient_id === accountId;
  const status: InvitationStatus = r.declined_at
    ? 'declined'
    : r.consumed_at
      ? 'used'
      : r.revoked_at
        ? 'revoked'
        : new Date(r.expires_at as string).getTime() <= now.getTime()
          ? 'expired'
          : 'open';
  return {
    collectionId: r.collection_id as string,
    status,
    expiresAt: new Date(r.expires_at as string).toISOString(),
    boundToYou,
  };
}

/**
 * Explicit action by the signed-in invitee: binds them as the recipient and uses the invitation
 * (single use, conditional update). Never automatic, never by name; the organizer cannot use it.
 * Declining marks the invitation declined and binds nobody.
 */
export async function respondToRecipientInvitation(
  db: Db,
  p: { token: string; accountId: string; decision: 'bind' | 'decline' },
  now = new Date(),
): Promise<{ collectionId: string }> {
  const hash = (() => {
    try {
      return hashInvitationToken(p.token);
    } catch {
      throw new KeoError('INVITATION_INVALID');
    }
  })();
  return db.transaction(async (tx) => {
    const of = (
      await tx.query<{ collection_id: string }>(
        `select collection_id from invitations where token_hash = $1 and kind = 'recipient'`,
        [hash],
      )
    )[0];
    if (!of) throw new KeoError('INVITATION_INVALID');
    // The collection first, then its invitation: the order inviting and cancelling use, so an
    // answer and a cancellation wait for each other instead of deadlocking.
    const c = await getCollection(tx, of.collection_id, true);
    const row = (
      await tx.query<Raw>(
        `select id, expires_at, consumed_at, revoked_at, declined_at from invitations
          where token_hash = $1 and kind = 'recipient' for update`,
        [hash],
      )
    )[0];
    if (!row || row.consumed_at || row.revoked_at || row.declined_at)
      throw new KeoError('INVITATION_INVALID');
    if (new Date(row.expires_at as string).getTime() <= now.getTime())
      throw new KeoError('INVITATION_EXPIRED');
    // Links made before F10 can carry a later end than the closing date.
    if (c.deadlineUnix * 1000 <= now.getTime()) throw new KeoError('DEADLINE_PASSED');
    if (c.state !== 'invitation_pending' || c.recipientId)
      throw new KeoError('INVITATION_INVALID', 'not awaiting a recipient');
    if (p.accountId === c.organizerId)
      throw new KeoError('INVITATION_INVALID', 'organizer uses the self-collection path');
    const done = await tx.query(
      `update invitations set ${p.decision === 'bind' ? 'consumed_at' : 'declined_at'} = $2, consumed_by = $3
        where id = $1 and consumed_at is null and revoked_at is null and declined_at is null returning id`,
      [row.id, now.toISOString(), p.accountId],
    );
    if (done.length !== 1) throw new KeoError('INVITATION_INVALID');
    if (p.decision === 'bind')
      await tx.query('update collections set recipient_id = $2, updated_at = now() where id = $1', [
        c.id,
        p.accountId,
      ]);
    await audit(tx, {
      actorUserId: p.accountId,
      action: p.decision === 'bind' ? 'invitation.accepted_role' : 'invitation.declined',
      subjectType: 'collection',
      subjectId: c.id,
    });
    return { collectionId: c.id };
  });
}

/** The bound recipient steps back before approving on-chain: the organizer may invite again. */
export async function releaseRecipient(
  db: Db,
  p: { collectionId: string; accountId: string },
): Promise<void> {
  await db.transaction(async (tx) => {
    const c = await getCollection(tx, p.collectionId, true);
    if (c.recipientId !== p.accountId || c.isSelfCollection) throw new KeoError('NOT_FOUND');
    if (c.state !== 'invitation_pending') throw new KeoError('INVALID_TRANSITION', c.state);
    await tx.query('update collections set recipient_id = null, updated_at = now() where id = $1', [
      c.id,
    ]);
    await tx.query(
      `update collection_offers set status = 'abandoned', updated_at = now() where collection_id = $1 and status = 'open'`,
      [c.id],
    );
    await tx.query(
      `update invitations set declined_at = now() where collection_id = $1 and kind = 'recipient' and consumed_by = $2 and declined_at is null`,
      [c.id, p.accountId],
    );
    await audit(tx, {
      actorUserId: p.accountId,
      action: 'invitation.declined',
      subjectType: 'collection',
      subjectId: c.id,
    });
  });
}

/** Latest recipient invitation summary for the organizer (no token: it was shown once). */
export async function latestRecipientInvitation(db: Db, collectionId: string) {
  const r = (
    await db.query<Raw>(
      `select i.created_at, least(i.expires_at, c.deadline_at) as expires_at, i.consumed_at, i.revoked_at, i.declined_at, c.recipient_id
         from invitations i join collections c on c.id = i.collection_id
        where i.collection_id = $1 and i.kind = 'recipient' order by i.created_at desc limit 1`,
      [collectionId],
    )
  )[0];
  if (!r) return null;
  const expired = new Date(r.expires_at as string).getTime() <= Date.now();
  return {
    createdAt: new Date(r.created_at as string).toISOString(),
    expiresAt: new Date(r.expires_at as string).toISOString(),
    status: (r.declined_at
      ? 'declined'
      : r.consumed_at
        ? r.recipient_id
          ? 'used'
          : 'revoked' // they had joined, and the organizer cancelled after that
        : r.revoked_at
          ? 'revoked'
          : expired
            ? 'expired'
            : 'open') as InvitationStatus,
  };
}

// ---------------------------------------------------------------- offers

export interface OfferRow {
  id: string;
  collectionId: string;
  recipientId: string;
  organizer: string;
  recipient: string;
  token: string;
  deadline: bigint;
  termsHash: string;
  salt: string;
  expiresAt: bigint;
  digest: string;
  status: 'open' | 'accepted' | 'revoked' | 'consumed' | 'expired' | 'abandoned';
}
const OFFER_COLS = `id, collection_id, recipient_id, organizer_address, recipient_address, token, deadline_unix,
  terms_hash, salt, expires_at_unix, digest, status`;
const toOffer = (r: Raw): OfferRow => ({
  id: r.id as string,
  collectionId: r.collection_id as string,
  recipientId: r.recipient_id as string,
  organizer: r.organizer_address as string,
  recipient: r.recipient_address as string,
  token: r.token as string,
  deadline: BigInt(String(r.deadline_unix)),
  termsHash: r.terms_hash as string,
  salt: r.salt as string,
  expiresAt: BigInt(String(r.expires_at_unix)),
  digest: r.digest as string,
  status: r.status as OfferRow['status'],
});

/** The open or accepted offer of a collection, if any. */
export async function liveOffer(db: Db, collectionId: string): Promise<OfferRow | null> {
  const r = (
    await db.query<Raw>(
      `select ${OFFER_COLS} from collection_offers where collection_id = $1 and status in ('open','accepted')`,
      [collectionId],
    )
  )[0];
  return r ? toOffer(r) : null;
}

/** The offer the collection's pot was created from (status consumed), if any. */
export async function consumedOffer(db: Db, collectionId: string): Promise<OfferRow | null> {
  const r = (
    await db.query<Raw>(
      `select ${OFFER_COLS} from collection_offers where collection_id = $1 and status = 'consumed'`,
      [collectionId],
    )
  )[0];
  return r ? toOffer(r) : null;
}

export async function getOffer(db: Db, id: string): Promise<OfferRow> {
  return toOffer(
    one(await db.query<Raw>(`select ${OFFER_COLS} from collection_offers where id = $1`, [id])),
  );
}

/** Stores an offer; the database checks it against the collection and both verified wallets. */
export async function createOffer(db: Db, o: Omit<OfferRow, 'id' | 'status'>): Promise<OfferRow> {
  return toOffer(
    one(
      await db.query<Raw>(
        `insert into collection_offers(collection_id, recipient_id, organizer_address, recipient_address, token,
           deadline_unix, terms_hash, salt, expires_at_unix, digest)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning ${OFFER_COLS}`,
        [
          o.collectionId,
          o.recipientId,
          o.organizer,
          o.recipient,
          o.token,
          o.deadline.toString(),
          o.termsHash,
          o.salt,
          o.expiresAt.toString(),
          o.digest,
        ],
      ),
    ),
  );
}

/** When each offer ever made for a collection ends (an offer differs from the others only by this). */
export async function offerExpiries(db: Db, collectionId: string): Promise<Set<bigint>> {
  const rows = await db.query<{ at: string }>(
    'select expires_at_unix::text as at from collection_offers where collection_id = $1',
    [collectionId],
  );
  return new Set(rows.map((r) => BigInt(r.at)));
}

export async function setOfferStatus(
  db: Db,
  id: string,
  status: OfferRow['status'],
): Promise<void> {
  await db.query(
    'update collection_offers set status = $2, updated_at = now() where id = $1 and status <> $2',
    [id, status],
  );
}

// ---------------------------------------------------------------- acceptances and check codes

export interface AcceptanceRow {
  id: string;
  collectionId: string;
  recipientId: string;
  offerId: string | null;
  offerDigest: string;
  status: 'pending' | 'confirmed' | 'failed' | 'revoked' | 'expired';
  acceptRequestId: string | null;
  revokeRequestId: string | null;
  hasCode: boolean;
  codeAttempts: number;
  codeVerified: boolean;
  codeLocked: boolean;
}
const ACC_COLS = `id, collection_id, recipient_id, offer_id, offer_digest, status, accept_request_id, revoke_request_id,
  check_code_hash, check_code_attempts, check_code_verified_at, check_code_locked_at`;
const toAcc = (r: Raw): AcceptanceRow => ({
  id: r.id as string,
  collectionId: r.collection_id as string,
  recipientId: r.recipient_id as string,
  offerId: (r.offer_id as string | null) ?? null,
  offerDigest: r.offer_digest as string,
  status: r.status as AcceptanceRow['status'],
  acceptRequestId: (r.accept_request_id as string | null) ?? null,
  revokeRequestId: (r.revoke_request_id as string | null) ?? null,
  hasCode: r.check_code_hash !== null,
  codeAttempts: num(r.check_code_attempts),
  codeVerified: r.check_code_verified_at !== null,
  codeLocked: r.check_code_locked_at !== null,
});

export async function acceptanceForOffer(
  db: Db,
  offerDigest: string,
): Promise<AcceptanceRow | null> {
  const r = (
    await db.query<Raw>(`select ${ACC_COLS} from recipient_acceptances where offer_digest = $1`, [
      offerDigest,
    ])
  )[0];
  return r ? toAcc(r) : null;
}

/** One acceptance row per offer, linked to the accept request (pending until chain-confirmed). */
export async function recordAcceptanceAttempt(
  db: Db,
  p: { offer: OfferRow; requestId: string },
): Promise<AcceptanceRow> {
  const existing = await acceptanceForOffer(db, p.offer.digest);
  if (existing) {
    if (existing.acceptRequestId === p.requestId) return existing;
    if (existing.status === 'pending' || existing.status === 'confirmed')
      throw new KeoError('TRANSACTION_UNCERTAIN', 'acceptance already in progress');
  }
  return toAcc(
    one(
      await db.query<Raw>(
        `insert into recipient_acceptances(collection_id, recipient_id, offer_id, offer_digest, accept_request_id, expires_at)
         values ($1,$2,$3,$4,$5, to_timestamp($6::bigint))
         on conflict (collection_id, offer_digest) do update set accept_request_id = excluded.accept_request_id,
           status = 'pending' where recipient_acceptances.status = 'failed'
         returning ${ACC_COLS}`,
        [
          p.offer.collectionId,
          p.offer.recipientId,
          p.offer.id,
          p.offer.digest,
          p.requestId,
          p.offer.expiresAt.toString(),
        ],
      ),
    ),
  );
}

export async function setAcceptanceStatus(
  db: Db,
  id: string,
  status: AcceptanceRow['status'],
  extra: { revokeRequestId?: string } = {},
): Promise<void> {
  await db.query(
    `update recipient_acceptances set status = $2,
       revoke_request_id = coalesce($3, revoke_request_id),
       confirmed_at = case when $2 = 'confirmed' then coalesce(confirmed_at, now()) else confirmed_at end
     where id = $1`,
    [id, status, extra.revokeRequestId ?? null],
  );
}

export async function linkRevokeRequest(db: Db, id: string, requestId: string): Promise<void> {
  await db.query(
    'update recipient_acceptances set revoke_request_id = $2 where id = $1 and revoke_request_id is null',
    [id, requestId],
  );
}

export const CHECK_CODE_ATTEMPTS = 5;
const codeHash = (acceptanceId: string, code: string) =>
  sha(`keo:check-code:v1:${acceptanceId}:${code}`);

/** A fresh six-digit check code for the recipient to read out; replaces any earlier one. */
export async function issueCheckCode(
  db: Db,
  p: { acceptanceId: string; recipientId: string; code: string },
): Promise<void> {
  if (!/^\d{6}$/.test(p.code)) throw new KeoError('INVALID_TERMS', 'check code');
  const r = await db.query(
    `update recipient_acceptances set check_code_hash = $3
      where id = $1 and recipient_id = $2 and status = 'confirmed'
        and check_code_verified_at is null and check_code_locked_at is null returning id`,
    [p.acceptanceId, p.recipientId, codeHash(p.acceptanceId, p.code)],
  );
  if (r.length !== 1)
    throw new KeoError('INVALID_TRANSITION', 'no confirmed acceptance awaiting a code');
}

/**
 * The organizer types the code the recipient read out. Constant-time compare under a row lock;
 * every wrong attempt counts and the fifth locks the acceptance. Codes are never logged.
 */
export async function verifyCheckCode(
  db: Db,
  p: { acceptanceId: string; code: string },
): Promise<void> {
  const outcome = await db.transaction(async (tx) => {
    const r = one(
      await tx.query<Raw>(
        `select check_code_hash, check_code_attempts, check_code_verified_at, check_code_locked_at, status
           from recipient_acceptances where id = $1 for update`,
        [p.acceptanceId],
      ),
    );
    if (r.status !== 'confirmed') throw new KeoError('INVALID_TRANSITION', 'not accepted');
    if (r.check_code_verified_at) return 'ok';
    if (r.check_code_locked_at) throw new KeoError('CHECK_CODE_LOCKED');
    const stored = r.check_code_hash as string | null;
    const given = /^\d{6}$/.test(p.code) ? codeHash(p.acceptanceId, p.code) : '0'.repeat(64);
    const match =
      stored !== null && timingSafeEqual(Buffer.from(stored, 'hex'), Buffer.from(given, 'hex'));
    if (match) {
      await tx.query(
        'update recipient_acceptances set check_code_verified_at = now() where id = $1',
        [p.acceptanceId],
      );
      return 'ok';
    }
    const attempts = num(r.check_code_attempts) + 1;
    await tx.query(
      `update recipient_acceptances set check_code_attempts = $2::int,
         check_code_locked_at = case when $2::int >= $3::int then now() else null end where id = $1`,
      [p.acceptanceId, attempts, CHECK_CODE_ATTEMPTS],
    );
    return attempts >= CHECK_CODE_ATTEMPTS ? 'locked' : 'wrong';
  });
  if (outcome === 'locked') throw new KeoError('CHECK_CODE_LOCKED');
  if (outcome === 'wrong') throw new KeoError('CHECK_CODE_INVALID');
}

// ---------------------------------------------------------------- collection facts for chain steps

export interface ChainCollection {
  id: string;
  organizerId: string;
  recipientId: string | null;
  state: CollectionState;
  isSelf: boolean;
  termsHash: string | null;
  salt: string | null;
  deadlineUnix: number;
  token: string;
  factory: string;
  potWasmHash: string;
  potAddress: string | null;
  createdTxHash: string | null;
  amountBase: bigint | null;
}

export async function getChainCollection(db: Db, id: string): Promise<ChainCollection> {
  const r = one(
    await db.query<Raw>(
      `select c.id, c.organizer_id, c.recipient_id, c.state, c.is_self_collection, c.terms_hash, c.salt, c.deadline_unix,
              a.contract_id as token, f.contract_id as factory, f.pot_wasm_hash, c.pot_address, c.created_tx_hash,
              c.settlement_amount_base::text as amount
         from collections c join assets a on a.id = c.asset_id join factories f on f.id = c.factory_id
        where c.id = $1 and not c.is_synthetic`,
      [id],
    ),
  );
  return {
    id: r.id as string,
    organizerId: r.organizer_id as string,
    recipientId: (r.recipient_id as string | null) ?? null,
    state: r.state as CollectionState,
    isSelf: r.is_self_collection as boolean,
    termsHash: (r.terms_hash as string | null) ?? null,
    salt: (r.salt as string | null) ?? null,
    deadlineUnix: num(r.deadline_unix),
    token: r.token as string,
    factory: r.factory as string,
    potWasmHash: r.pot_wasm_hash as string,
    potAddress: (r.pot_address as string | null) ?? null,
    createdTxHash: (r.created_tx_hash as string | null) ?? null,
    amountBase: bigOrNull(r.amount),
  };
}
