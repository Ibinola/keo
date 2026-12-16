import {
  KeoError,
  newInvitationToken,
  hashInvitationToken,
  checkInvitation,
  INVITATION_MAX_TTL_SECONDS,
} from '@keo/shared/server';
import { audit, one, type Db } from './util';
import { getCollection } from './collections';
import { addMember } from './members';

/** The plaintext token is returned once, to be placed in the invitation link. Only its hash is stored. */
export async function createInvitation(
  db: Db,
  p: { collectionId: string; kind: 'recipient' | 'member'; createdBy: string; ttlSeconds: number },
): Promise<{ id: string; token: string; expiresAt: Date }> {
  if (!(p.ttlSeconds > 0 && p.ttlSeconds <= INVITATION_MAX_TTL_SECONDS))
    throw new KeoError('INVITATION_INVALID', 'ttl');
  const c = await getCollection(db, p.collectionId);
  if (c.organizerId !== p.createdBy) throw new KeoError('FORBIDDEN');
  const { token, tokenHash } = newInvitationToken();
  const row = one(
    await db.query<{ id: string; expires_at: Date }>(
      `insert into invitations(collection_id, kind, token_hash, created_by, expires_at)
       values ($1,$2,$3,$4, now() + make_interval(secs => $5)) returning id, expires_at`,
      [p.collectionId, p.kind, tokenHash, p.createdBy, p.ttlSeconds],
    ),
  );
  await audit(db, {
    actorUserId: p.createdBy,
    action: 'invitation.created',
    subjectType: 'collection',
    subjectId: p.collectionId,
    details: { kind: p.kind },
  });
  return { id: row.id, token, expiresAt: new Date(row.expires_at) };
}

/** Single use: consumption is one conditional UPDATE, so two redemptions cannot both succeed. */
export async function redeemInvitation(
  db: Db,
  token: string,
  userId: string,
  now = new Date(),
): Promise<{ collectionId: string; kind: 'recipient' | 'member'; memberNumber?: number }> {
  const hash = hashInvitationToken(token);
  return db.transaction(async (tx) => {
    const row = (
      await tx.query<{
        id: string;
        collection_id: string;
        kind: 'recipient' | 'member';
        expires_at: Date;
        revoked_at: Date | null;
        consumed_at: Date | null;
      }>(
        'select id, collection_id, kind, expires_at, revoked_at, consumed_at from invitations where token_hash = $1 for update',
        [hash],
      )
    )[0];
    if (!row) throw new KeoError('INVITATION_INVALID');
    checkInvitation(
      token,
      {
        tokenHash: hash,
        expiresAt: new Date(row.expires_at),
        revokedAt: row.revoked_at,
        consumedAt: row.consumed_at,
      },
      now,
    );
    const c = await getCollection(tx, row.collection_id, true);
    if (row.kind === 'recipient') {
      if (c.state !== 'invitation_pending')
        throw new KeoError('INVITATION_INVALID', 'not awaiting a recipient');
      if (c.recipientId && c.recipientId !== userId)
        throw new KeoError('INVITATION_INVALID', 'recipient already bound');
      if (userId === c.organizerId)
        throw new KeoError('INVITATION_INVALID', 'organizer uses the self-collection path');
      await tx.query('update collections set recipient_id = $2, updated_at = now() where id = $1', [
        c.id,
        userId,
      ]);
    }
    const done = await tx.query(
      'update invitations set consumed_at = $2, consumed_by = $3 where id = $1 and consumed_at is null and revoked_at is null returning id',
      [row.id, now.toISOString(), userId],
    );
    if (done.length !== 1) throw new KeoError('INVITATION_INVALID');
    let memberNumber: number | undefined;
    if (row.kind === 'member') {
      const u = one(
        await tx.query<{ display_name: string }>('select display_name from users where id = $1', [
          userId,
        ]),
      );
      memberNumber = (
        await addMember(tx, { collectionId: c.id, userId, displayName: u.display_name })
      ).memberNumber;
    }
    await audit(tx, {
      actorUserId: userId,
      action: 'invitation.redeemed',
      subjectType: 'collection',
      subjectId: c.id,
      details: { kind: row.kind },
    });
    return {
      collectionId: c.id,
      kind: row.kind,
      ...(memberNumber !== undefined ? { memberNumber } : {}),
    };
  });
}

export async function revokeInvitation(
  db: Db,
  invitationId: string,
  actorUserId: string,
): Promise<void> {
  const r = await db.query(
    'update invitations set revoked_at = now() where id = $1 and consumed_at is null and revoked_at is null and created_by = $2 returning id',
    [invitationId, actorUserId],
  );
  if (r.length !== 1) throw new KeoError('NOT_FOUND');
}
