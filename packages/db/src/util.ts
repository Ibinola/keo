import type { SqlClient } from './client';
import { KeoError } from '@keo/shared';

export type Db = SqlClient;
/** numeric and bigint columns arrive as strings or numbers; money is always rebuilt as bigint. */
export const big = (v: unknown): bigint => BigInt(String(v));
export const bigOrNull = (v: unknown): bigint | null =>
  v === null || v === undefined ? null : big(v);
export const num = (v: unknown): number => Number(v);
export const iso = (d: Date) => d.toISOString();

export async function audit(
  db: Db,
  a: {
    actorUserId?: string | null;
    action: string;
    subjectType: string;
    subjectId: string;
    details?: Record<string, unknown>;
  },
): Promise<void> {
  await db.query(
    'insert into audit_log(actor_user_id, action, subject_type, subject_id, details) values ($1,$2,$3,$4,$5)',
    [a.actorUserId ?? null, a.action, a.subjectType, a.subjectId, JSON.stringify(a.details ?? {})],
  );
}

export function one<T>(rows: T[], code: 'NOT_FOUND' | 'CONFLICT' = 'NOT_FOUND'): T {
  const r = rows[0];
  if (!r) throw new KeoError(code);
  return r;
}
