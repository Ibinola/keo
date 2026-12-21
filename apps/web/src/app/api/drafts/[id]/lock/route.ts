import type { NextRequest } from 'next/server';
import { KeoError } from '@keo/shared';
import { getDb } from '../../../../../server/db';
import { lockDraftForAccount } from '../../../../../server/lock';
import {
  errorResponse,
  guardMutation,
  ok,
  readJson,
  requireSession,
} from '../../../../../server/auth/http';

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
    const r = await lockDraftForAccount(await getDb(), s.accountId, id, expected);
    return ok(r, { status: r.ok ? 200 : 422 });
  } catch (e) {
    return errorResponse(e);
  }
}
