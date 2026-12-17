// Passkey ceremonies (Prompt 14). Framework-free so it is unit-tested directly; route handlers in
// app/api/auth are thin wrappers. Verification uses @simplewebauthn/server (maintained, MIT); no
// custom cryptography. What this proves: the browser holds a passkey bound to this RP ID and the
// user passed the device's own check (user verification). It does NOT authorize any payment,
// collection, acceptance or payout: those each need their own explicit, separately signed step.
import { createHash, randomBytes } from 'node:crypto';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import {
  CHALLENGE_TTL_MS,
  KeoError,
  normalizeDisplayName,
  SESSION_TTL_MS,
  type WebAuthnConfig,
} from '@keo/shared';
import {
  consumeChallenge,
  createAccountWithCredential,
  createChallenge,
  createSession,
  findCredential,
  recordCredentialUse,
  type Db,
} from '@keo/db';

/** ES256 only: the passkey's P-256 key is the kind a Stellar smart account can verify later. */
export const ALGORITHMS = [-7];
const TIMEOUT_MS = 120_000;

export interface AuthContext {
  db: Db;
  config: WebAuthnConfig;
}

/** 32 random bytes, base64url. Used for session tokens, ceremony bindings, challenges, handles. */
export const newToken = (): string => randomBytes(32).toString('base64url');
export const hashToken = (t: string): string =>
  createHash('sha256').update(t, 'utf8').digest('hex');
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
export const isToken = (t: unknown): t is string => typeof t === 'string' && TOKEN_RE.test(t);

export interface SignedIn {
  accountId: string;
  sessionToken: string;
  expiresAt: string;
  created: boolean;
}

// ------------------------------------------------------------------ registration

export async function beginRegistration(
  ctx: AuthContext,
  rawName: unknown,
): Promise<{ options: PublicKeyCredentialCreationOptionsJSON; binding: string }> {
  const displayName = normalizeDisplayName(rawName);
  if (!displayName) throw new KeoError('INVALID_NAME', 'display name');
  const binding = newToken();
  const userHandle = newToken();
  const options = await generateRegistrationOptions({
    rpName: ctx.config.rpName,
    rpID: ctx.config.rpId,
    userName: displayName,
    userDisplayName: displayName,
    userID: Buffer.from(userHandle, 'base64url'),
    challenge: new Uint8Array(randomBytes(32)),
    timeout: TIMEOUT_MS,
    attestationType: 'none',
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    supportedAlgorithmIDs: ALGORITHMS,
  });
  await createChallenge(ctx.db, {
    ceremony: 'registration',
    bindingHash: hashToken(binding),
    challenge: options.challenge,
    rpId: ctx.config.rpId,
    ttlMs: CHALLENGE_TTL_MS,
    displayName,
    userHandle,
  });
  return { options, binding };
}

const looksLikeCredential = (r: unknown): boolean => {
  if (typeof r !== 'object' || r === null) return false;
  const o = r as Record<string, unknown>;
  return (
    typeof o.id === 'string' &&
    o.id.length <= 1366 &&
    o.type === 'public-key' &&
    typeof o.response === 'object' &&
    o.response !== null
  );
};

export async function finishRegistration(
  ctx: AuthContext,
  binding: unknown,
  response: unknown,
  presentedSessionToken: string | null,
): Promise<SignedIn> {
  if (!isToken(binding)) throw new KeoError('AUTH_EXPIRED');
  if (!looksLikeCredential(response)) throw new KeoError('AUTH_FAILED', 'malformed response');
  const ch = await consumeChallenge(ctx.db, {
    bindingHash: hashToken(binding),
    ceremony: 'registration',
    rpId: ctx.config.rpId,
  });
  if (!ch || !ch.displayName || !ch.userHandle) throw new KeoError('AUTH_EXPIRED');
  let info;
  try {
    const v = await verifyRegistrationResponse({
      response: response as RegistrationResponseJSON,
      expectedChallenge: ch.challenge,
      expectedOrigin: [...ctx.config.origins],
      expectedRPID: ctx.config.rpId,
      expectedType: 'webauthn.create',
      requireUserPresence: true,
      requireUserVerification: true,
      supportedAlgorithmIDs: ALGORITHMS,
    });
    if (!v.verified) throw new Error('not verified');
    info = v.registrationInfo;
  } catch (e) {
    throw new KeoError('AUTH_FAILED', `registration: ${(e as Error).message.slice(0, 80)}`);
  }
  if (!info.userVerified) throw new KeoError('AUTH_FAILED', 'user verification missing');
  const { accountId } = await createAccountWithCredential(ctx.db, {
    displayName: ch.displayName,
    userHandle: ch.userHandle,
    rpId: ctx.config.rpId,
    credential: {
      credentialId: info.credential.id,
      publicKeyHex: Buffer.from(info.credential.publicKey).toString('hex'),
      signCount: info.credential.counter,
      transports: (info.credential.transports ?? [])
        .filter((t) => /^[a-z-]{1,20}$/.test(t))
        .slice(0, 8),
      deviceType: info.credentialDeviceType,
      backedUp: info.credentialBackedUp,
    },
  });
  return { ...(await issueSession(ctx, accountId, presentedSessionToken)), created: true };
}

// ------------------------------------------------------------------ authentication

/** Discoverable credentials: no account hint is sent, so the options reveal no account. */
export async function beginAuthentication(
  ctx: AuthContext,
): Promise<{ options: PublicKeyCredentialRequestOptionsJSON; binding: string }> {
  const binding = newToken();
  const options = await generateAuthenticationOptions({
    rpID: ctx.config.rpId,
    challenge: new Uint8Array(randomBytes(32)),
    timeout: TIMEOUT_MS,
    userVerification: 'required',
    allowCredentials: [],
  });
  await createChallenge(ctx.db, {
    ceremony: 'authentication',
    bindingHash: hashToken(binding),
    challenge: options.challenge,
    rpId: ctx.config.rpId,
    ttlMs: CHALLENGE_TTL_MS,
  });
  return { options, binding };
}

export async function finishAuthentication(
  ctx: AuthContext,
  binding: unknown,
  response: unknown,
  presentedSessionToken: string | null,
): Promise<SignedIn> {
  if (!isToken(binding)) throw new KeoError('AUTH_EXPIRED');
  if (!looksLikeCredential(response)) throw new KeoError('AUTH_FAILED', 'malformed response');
  const ch = await consumeChallenge(ctx.db, {
    bindingHash: hashToken(binding),
    ceremony: 'authentication',
    rpId: ctx.config.rpId,
  });
  if (!ch) throw new KeoError('AUTH_EXPIRED');
  const res = response as AuthenticationResponseJSON;
  const cred = await findCredential(ctx.db, ctx.config.rpId, res.id);
  if (!cred) throw new KeoError('AUTH_FAILED', 'unknown credential');
  // When the authenticator returns a user handle, it must be this credential's account handle.
  const handle = res.response?.userHandle;
  if (handle !== undefined && handle !== null) {
    const owner = await ctx.db.query<{ webauthn_user_handle: string }>(
      'select webauthn_user_handle from users where id = $1',
      [cred.userId],
    );
    if (owner[0]?.webauthn_user_handle !== handle) throw new KeoError('AUTH_FAILED', 'handle');
  }
  let info;
  try {
    const v = await verifyAuthenticationResponse({
      response: res,
      expectedChallenge: ch.challenge,
      expectedOrigin: [...ctx.config.origins],
      expectedRPID: ctx.config.rpId,
      expectedType: 'webauthn.get',
      requireUserVerification: true,
      credential: {
        id: cred.credentialId,
        publicKey: new Uint8Array(Buffer.from(cred.publicKeyHex, 'hex')),
        counter: cred.signCount,
        transports: cred.transports,
      },
    });
    if (!v.verified) throw new Error('not verified');
    info = v.authenticationInfo;
  } catch (e) {
    throw new KeoError('AUTH_FAILED', `authentication: ${(e as Error).message.slice(0, 80)}`);
  }
  if (!info.userVerified) throw new KeoError('AUTH_FAILED', 'user verification missing');
  await recordCredentialUse(ctx.db, cred.rowId, info.newCounter, info.credentialBackedUp);
  return { ...(await issueSession(ctx, cred.userId, presentedSessionToken)), created: false };
}

// ------------------------------------------------------------------ sessions

/** Always a fresh token: any session the browser already had is revoked (no fixation). */
async function issueSession(ctx: AuthContext, accountId: string, presented: string | null) {
  const sessionToken = newToken();
  const s = await createSession(ctx.db, {
    accountId,
    tokenHash: hashToken(sessionToken),
    ttlMs: SESSION_TTL_MS,
    replacesTokenHash: presented && isToken(presented) ? hashToken(presented) : null,
  });
  return { accountId, sessionToken, expiresAt: s.expiresAt };
}
