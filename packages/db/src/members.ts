import { KeoError } from '@keo/shared';
import { audit, num, one, type Db } from './util';

export interface JoinResult {
  memberId: string;
  memberNumber: number;
  created: boolean;
}

/**
 * Atomic, idempotent membership. The collection row is locked, the counter advances in the same
 * transaction as the insert, and the unique indexes make a duplicate impossible even if the lock
 * were bypassed. Re-joining returns the existing member and burns no number.
 */
export async function addMember(
  db: Db,
  p: {
    collectionId: string;
    userId: string | null;
    displayName: string;
    actorUserId?: string | null;
  },
): Promise<JoinResult> {
  return db.transaction(async (tx) => {
    const c = one(
      await tx.query<{ state: string; next_member_number: unknown }>(
        'select state, next_member_number from collections where id = $1 for update',
        [p.collectionId],
      ),
    );
    if (c.state === 'abandoned') throw new KeoError('INVALID_TRANSITION', 'collection abandoned');
    if (p.userId) {
      const existing = await tx.query<{ id: string; member_number: unknown }>(
        'select id, member_number from members where collection_id = $1 and user_id = $2',
        [p.collectionId, p.userId],
      );
      if (existing[0])
        return {
          memberId: existing[0].id,
          memberNumber: num(existing[0].member_number),
          created: false,
        };
    }
    const number = num(c.next_member_number);
    await tx.query(
      'update collections set next_member_number = next_member_number + 1 where id = $1',
      [p.collectionId],
    );
    const m = one(
      await tx.query<{ id: string }>(
        'insert into members(collection_id, member_number, user_id, display_name) values ($1,$2,$3,$4) returning id',
        [p.collectionId, number, p.userId, p.displayName],
      ),
    );
    await audit(tx, {
      actorUserId: p.actorUserId ?? p.userId,
      action: 'member.added',
      subjectType: 'collection',
      subjectId: p.collectionId,
      details: { memberNumber: number },
    });
    return { memberId: m.id, memberNumber: number, created: true };
  });
}
