// Invitation tokens: high-entropy, shown once, stored only as a SHA-256 hash, expiring.
// Node-only. A leaked database therefore does not leak usable invitation links.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { KeoError } from './errors';

export const INVITATION_TOKEN_BYTES = 32;
export const INVITATION_MAX_TTL_SECONDS = 30 * 86_400;

export function newInvitationToken(): { token: string; tokenHash: string } {
  const token = randomBytes(INVITATION_TOKEN_BYTES).toString('base64url');
  return { token, tokenHash: hashInvitationToken(token) };
}

export function hashInvitationToken(token: string): string {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new KeoError('INVITATION_INVALID');
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function tokenMatches(token: string, storedHashHex: string): boolean {
  try {
    const a = Buffer.from(hashInvitationToken(token), 'hex');
    const b = Buffer.from(storedHashHex, 'hex');
    return a.length === b.length && timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export interface InvitationRow {
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  consumedAt: Date | null;
}

/** Throws unless the presented token matches an unexpired, unrevoked, unconsumed invitation. */
export function checkInvitation(token: string, row: InvitationRow, now: Date): void {
  if (!tokenMatches(token, row.tokenHash) || row.revokedAt || row.consumedAt)
    throw new KeoError('INVITATION_INVALID');
  if (row.expiresAt.getTime() <= now.getTime()) throw new KeoError('INVITATION_EXPIRED');
}
