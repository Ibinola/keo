import type { NextRequest } from 'next/server';
import { joinCollection } from '@keo/db';
import { getDb } from '../../../../../server/db';
import {
  errorResponse,
  guardMutation,
  ok,
  readJson,
  requireSession,
} from '../../../../../server/auth/http';

type Ctx = { params: Promise<{ code: string }> };

/**
 * Joins the collection behind a contribution link AS THE SIGNED-IN ACCOUNT. The member is derived
 * from the session only; the body may carry an optional display name for this collection (no
 * number or role is read from the request). Repeating returns the same member number. Joining is
 * not paying: no payment is made or authorized here.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    await guardMutation(req, 'write');
    const s = await requireSession(req);
    const { code } = await params;
    const body = await readJson(req);
    const displayName = typeof body.displayName === 'string' ? body.displayName : null;
    const r = await joinCollection(await getDb(), { code, accountId: s.accountId, displayName });
    return ok({ memberNumber: r.memberNumber, created: r.created });
  } catch (e) {
    return errorResponse(e);
  }
}
