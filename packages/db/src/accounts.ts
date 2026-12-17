// Accounts, passkey credentials, ceremony challenges and sessions (Prompt 14).
// Identity is the opaque account id (users.id). Credentials and wallets attach to it; display
// names are labels and never identify anyone. Only public WebAuthn data and token HASHES are
// stored: no biometric data, private keys, seed phrases, passwords or raw session tokens.
import { KeoError, SESSION_IDLE_MS } from '@keo/shared';
import { audit, num, one, type Db } from './util';

type Raw = Record<string, unknown>;
const isUnique = (e: unknown) =>
  /duplicate key|unique constraint/i.test(String((e as Error)?.message));

// ---------------------------------------------------------------- challenges

export interface ChallengeRow {
  id: string;
  ceremony: 'registration' | 'authentication';
  challenge: string;
  rpId: string;
  displayName: string | null;
  userHandle: string | null;
}

export async function createChallenge(
  db: Db,
  c: {
    ceremony: 'registration' | 'authentication';
    bindingHash: string;
    challenge: string;
    rpId: string;
    ttlMs: number;
    displayName?: string;
    userHandle?: string;
  },
): Promise<void> {
  // Housekeeping: expired or used challenges older than an hour are useless; drop them.
  await db.query(`delete from auth_challenges where expires_at < now() - interval '1 hour'`);
  await db.query(
    `insert into auth_challenges(ceremony, binding_hash, challenge, rp_id, display_name, user_handle, expires_at)
     values ($1,$2,$3,$4,$5,$6, now() + make_interval(secs => $7))`,
    [
      c.ceremony,
      c.bindingHash,
      c.challenge,
      c.rpId,
      c.displayName ?? null,
      c.userHandle ?? null,
      c.ttlMs / 1000,
    ],
  );
}

/**
 * Consumes a challenge exactly once. One conditional UPDATE: of two concurrent submissions with
 * the same browser binding, only one gets the row. Expired, used, other-ceremony and other-RP
 * challenges return null. The caller must verify the response AFTER consuming, so a failed
 * verification still burns the challenge (no retry with the same challenge).
 */
export async function consumeChallenge(
  db: Db,
  p: { bindingHash: string; ceremony: 'registration' | 'authentication'; rpId: string },
): Promise<ChallengeRow | null> {
  const r = (
    await db.query<Raw>(
      `update auth_challenges set consumed_at = now()
        where binding_hash = $1 and ceremony = $2 and rp_id = $3
          and consumed_at is null and expires_at > now()
        returning id, ceremony, challenge, rp_id, display_name, user_handle`,
      [p.bindingHash, p.ceremony, p.rpId],
    )
  )[0];
  if (!r) return null;
  return {
    id: r.id as string,
    ceremony: r.ceremony as ChallengeRow['ceremony'],
    challenge: r.challenge as string,
    rpId: r.rp_id as string,
    displayName: (r.display_name as string | null) ?? null,
    userHandle: (r.user_handle as string | null) ?? null,
  };
}

// ---------------------------------------------------------------- accounts and credentials

export interface NewCredential {
  credentialId: string; // base64url
  publicKeyHex: string; // COSE public key bytes, hex
  signCount: number;
  transports: string[];
  deviceType: 'singleDevice' | 'multiDevice';
  backedUp: boolean;
}

export interface Account {
  id: string;
  displayName: string;
  createdAt: string;
}

/**
 * Creates an account, binds its first credential and records an explicit PENDING wallet (no
 * address: deployment is a later, separate step). All or nothing. A credential already bound to
 * any account under this RP ID is refused with CREDENTIAL_EXISTS; accounts are never merged.
 */
export async function createAccountWithCredential(
  db: Db,
  p: { displayName: string; userHandle: string; rpId: string; credential: NewCredential },
): Promise<{ accountId: string; credentialRowId: string }> {
  try {
    return await db.transaction(async (tx) => {
      const user = one(
        await tx.query<{ id: string }>(
          `insert into users(display_name, webauthn_user_handle) values ($1,$2) returning id`,
          [p.displayName, p.userHandle],
        ),
      );
      const cred = one(
        await tx.query<{ id: string }>(
          `insert into passkey_credentials(user_id, rp_id, credential_id, public_key_hex, sign_count,
             transports, device_type, backed_up, last_used_at)
           values ($1,$2,$3,$4,$5,$6,$7,$8, now()) returning id`,
          [
            user.id,
            p.rpId,
            p.credential.credentialId,
            p.credential.publicKeyHex,
            p.credential.signCount,
            p.credential.transports,
            p.credential.deviceType,
            p.credential.backedUp,
          ],
        ),
      );
      await tx.query(
        `insert into wallets(user_id, network, kind, status, credential_id) values ($1,'testnet','smart-account','pending',$2)`,
        [user.id, cred.id],
      );
      await audit(tx, {
        actorUserId: user.id,
        action: 'account.created',
        subjectType: 'user',
        subjectId: user.id,
        details: { rpId: p.rpId },
      });
      return { accountId: user.id, credentialRowId: cred.id };
    });
  } catch (e) {
    if (isUnique(e)) throw new KeoError('CREDENTIAL_EXISTS');
    throw e;
  }
}

export interface StoredCredential {
  rowId: string;
  userId: string;
  credentialId: string;
  publicKeyHex: string;
  signCount: number;
  transports: string[];
}

/** Credentials are looked up per RP ID: a localhost passkey never matches a hosted account. */
export async function findCredential(
  db: Db,
  rpId: string,
  credentialId: string,
): Promise<StoredCredential | null> {
  const r = (
    await db.query<Raw>(
      `select c.id, c.user_id, c.credential_id, c.public_key_hex, c.sign_count, c.transports
         from passkey_credentials c join users u on u.id = c.user_id
        where c.rp_id = $1 and c.credential_id = $2 and not u.is_synthetic`,
      [rpId, credentialId],
    )
  )[0];
  if (!r) return null;
  return {
    rowId: r.id as string,
    userId: r.user_id as string,
    credentialId: r.credential_id as string,
    publicKeyHex: r.public_key_hex as string,
    signCount: num(r.sign_count),
    transports: (r.transports as string[]) ?? [],
  };
}

/**
 * Records a successful assertion. Signature counters: synced passkeys report 0 forever, which is
 * accepted; once a credential has reported a non-zero counter, the next one must be strictly
 * greater, otherwise the assertion is refused as a possible cloned authenticator. Atomic.
 */
export async function recordCredentialUse(
  db: Db,
  rowId: string,
  newCounter: number,
  backedUp: boolean,
): Promise<void> {
  const r = await db.query(
    `update passkey_credentials set sign_count = $2, backed_up = $3, last_used_at = now()
      where id = $1 and (($2::bigint = 0 and sign_count = 0) or $2::bigint > sign_count)
      returning id`,
    [rowId, newCounter, backedUp],
  );
  if (r.length === 0) throw new KeoError('AUTH_FAILED', 'signature counter did not advance');
}

export async function getAccount(db: Db, accountId: string): Promise<Account | null> {
  const r = (
    await db.query<Raw>(
      `select id, display_name, created_at from users where id = $1 and webauthn_user_handle is not null`,
      [accountId],
    )
  )[0];
  return r
    ? {
        id: r.id as string,
        displayName: r.display_name as string,
        createdAt: new Date(r.created_at as string).toISOString(),
      }
    : null;
}

export async function renameAccount(db: Db, accountId: string, displayName: string): Promise<void> {
  const r = await db.query(
    `update users set display_name = $2, updated_at = now() where id = $1 and webauthn_user_handle is not null returning id`,
    [accountId, displayName],
  );
  if (r.length === 0) throw new KeoError('NOT_FOUND');
  await audit(db, {
    actorUserId: accountId,
    action: 'account.renamed',
    subjectType: 'user',
    subjectId: accountId,
  });
}

export interface CredentialSummary {
  id: string;
  createdAt: string;
  lastUsedAt: string | null;
  synced: boolean;
  rpId: string;
}

export async function listCredentials(db: Db, accountId: string): Promise<CredentialSummary[]> {
  const rows = await db.query<Raw>(
    `select id, created_at, last_used_at, device_type, backed_up, rp_id
       from passkey_credentials where user_id = $1 order by created_at`,
    [accountId],
  );
  return rows.map((r) => ({
    id: r.id as string,
    createdAt: new Date(r.created_at as string).toISOString(),
    lastUsedAt: r.last_used_at ? new Date(r.last_used_at as string).toISOString() : null,
    synced: r.device_type === 'multiDevice' || r.backed_up === true,
    rpId: r.rp_id as string,
  }));
}

export interface WalletStatus {
  status: 'none' | 'pending' | 'deployed' | 'failed';
  address: string | null;
}

/** The account's Testnet smart-account wallet. `pending` has no address by construction. */
export async function getWalletStatus(db: Db, accountId: string): Promise<WalletStatus> {
  const r = (
    await db.query<Raw>(
      `select status, address from wallets where user_id = $1 and network = 'testnet' and kind = 'smart-account'
        order by (status = 'failed'), created_at desc limit 1`,
      [accountId],
    )
  )[0];
  if (!r) return { status: 'none', address: null };
  return { status: r.status as WalletStatus['status'], address: (r.address as string) ?? null };
}

// ---------------------------------------------------------------- sessions

export interface SessionInfo {
  sessionId: string;
  accountId: string;
  displayName: string;
  authenticatedAt: string;
  expiresAt: string;
}

/**
 * Issues a session (token stored only as its SHA-256). If the browser presented an earlier
 * session, that one is revoked in the same transaction: a sign-in always rotates the token.
 */
export async function createSession(
  db: Db,
  p: { accountId: string; tokenHash: string; ttlMs: number; replacesTokenHash?: string | null },
): Promise<{ sessionId: string; expiresAt: string }> {
  return db.transaction(async (tx) => {
    if (p.replacesTokenHash)
      await tx.query(
        `update auth_sessions set revoked_at = now(), revoked_reason = 'replaced'
          where token_hash = $1 and revoked_at is null`,
        [p.replacesTokenHash],
      );
    const r = one(
      await tx.query<{ id: string; expires_at: Date }>(
        `insert into auth_sessions(user_id, token_hash, expires_at)
         values ($1,$2, now() + make_interval(secs => $3)) returning id, expires_at`,
        [p.accountId, p.tokenHash, p.ttlMs / 1000],
      ),
    );
    await audit(tx, {
      actorUserId: p.accountId,
      action: 'session.created',
      subjectType: 'user',
      subjectId: p.accountId,
    });
    return { sessionId: r.id, expiresAt: new Date(r.expires_at).toISOString() };
  });
}

/** Valid only if not revoked, not past its absolute expiry and used within the idle window. */
export async function getSession(db: Db, tokenHash: string): Promise<SessionInfo | null> {
  const r = (
    await db.query<Raw>(
      `select s.id, s.user_id, s.authenticated_at, s.expires_at, s.last_seen_at, u.display_name
         from auth_sessions s join users u on u.id = s.user_id
        where s.token_hash = $1 and s.revoked_at is null and s.expires_at > now()
          and s.last_seen_at > now() - make_interval(secs => $2)
          and u.webauthn_user_handle is not null`,
      [tokenHash, SESSION_IDLE_MS / 1000],
    )
  )[0];
  if (!r) return null;
  // Touch at most every five minutes, so reads stay cheap.
  await db.query(
    `update auth_sessions set last_seen_at = now() where id = $1 and last_seen_at < now() - interval '5 minutes'`,
    [r.id],
  );
  return {
    sessionId: r.id as string,
    accountId: r.user_id as string,
    displayName: r.display_name as string,
    authenticatedAt: new Date(r.authenticated_at as string).toISOString(),
    expiresAt: new Date(r.expires_at as string).toISOString(),
  };
}

export async function revokeSession(
  db: Db,
  tokenHash: string,
  reason: 'signed_out' | 'rotated' = 'signed_out',
): Promise<void> {
  const r = await db.query<{ user_id: string }>(
    `update auth_sessions set revoked_at = now(), revoked_reason = $2
      where token_hash = $1 and revoked_at is null returning user_id`,
    [tokenHash, reason],
  );
  if (r[0])
    await audit(db, {
      actorUserId: r[0].user_id,
      action: `session.${reason}`,
      subjectType: 'user',
      subjectId: r[0].user_id,
    });
}

/** Signs the account out on every device. */
export async function revokeAllSessions(db: Db, accountId: string): Promise<number> {
  const r = await db.query(
    `update auth_sessions set revoked_at = now(), revoked_reason = 'signed_out_everywhere'
      where user_id = $1 and revoked_at is null returning id`,
    [accountId],
  );
  await audit(db, {
    actorUserId: accountId,
    action: 'session.signed_out_everywhere',
    subjectType: 'user',
    subjectId: accountId,
    details: { count: r.length },
  });
  return r.length;
}

/**
 * Replaces a live session's token with a new one (same account, same absolute expiry). The old
 * token stops working at once. Returns null if the old session is no longer valid.
 */
export async function rotateSession(
  db: Db,
  oldTokenHash: string,
  newTokenHash: string,
): Promise<{ expiresAt: string } | null> {
  return db.transaction(async (tx) => {
    const old = (
      await tx.query<Raw>(
        `update auth_sessions set revoked_at = now(), revoked_reason = 'rotated'
          where token_hash = $1 and revoked_at is null and expires_at > now()
          returning user_id, authenticated_at, created_at, expires_at`,
        [oldTokenHash],
      )
    )[0];
    if (!old) return null;
    const r = one(
      await tx.query<{ expires_at: Date }>(
        `insert into auth_sessions(user_id, token_hash, authenticated_at, expires_at)
         values ($1,$2,$3,$4) returning expires_at`,
        [old.user_id, newTokenHash, old.authenticated_at, old.expires_at],
      ),
    );
    return { expiresAt: new Date(r.expires_at).toISOString() };
  });
}
