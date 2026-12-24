import type { NextRequest } from 'next/server';
import { KeoError } from '@keo/shared';
import { getDb } from '../../../../../server/db';
import type { ConfirmedFigures } from '../../../../../lib/draft-figures';
import { lockDraftForAccount } from '../../../../../server/lock';
import {
  errorResponse,
  guardMutation,
  ok,
  readJson,
  requireSession,
} from '../../../../../server/auth/http';

const base = (v: unknown): string | null => {
  if (v === null) return null;
  if (typeof v !== 'string' || !/^\d{1,39}$/.test(v)) throw new KeoError('REQUEST_REFUSED', 'base');
  return v;
};
/** Missing from a page opened before daily rates: the lock then asks for another look. */
function confirmedFrom(v: unknown): ConfirmedFigures | null {
  if (typeof v !== 'object' || v === null) return null;
  const c = v as Record<string, unknown>;
  return { amountBase: base(c.amountBase), goalBase: base(c.goalBase) };
}

type Ctx = { params: Promise<{ id: string }> };

/**
 * Locks the terms of the signed-in account's draft into a collection record it owns. Explicit
 * action only (never run automatically after sign-in). Repeating it returns the same collection.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    await guardMutation(req, 'write');
    const s = await requireSession(req);
    const { id } = await params;
    const body = await readJson(req);
    const expected = body.expectedRevision;
    if (typeof expected !== 'number' || !Number.isInteger(expected) || expected < 1)
      throw new KeoError('REQUEST_REFUSED', 'revision');
    const r = await lockDraftForAccount(
      await getDb(),
      s.accountId,
      id,
      expected,
      confirmedFrom(body.confirmed),
    );
    return ok(r, { status: r.ok ? 200 : 422 });
  } catch (e) {
    return errorResponse(e);
  }
}
