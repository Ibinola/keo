import type { NextRequest } from 'next/server';
import { setArchived } from '@keo/db';
import { KeoError } from '@keo/shared';
import { getDb } from '../../../../../server/db';
import {
  errorResponse,
  guardMutation,
  ok,
  readJson,
  requireSession,
} from '../../../../../server/auth/http';

type Ctx = { params: Promise<{ id: string }> };

/** Puts a finished collection away for the signed-in person only, or restores it: { archived }. */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    await guardMutation(req, 'write');
    const s = await requireSession(req);
    const { id } = await params;
    const { archived } = await readJson(req);
    if (typeof archived !== 'boolean') throw new KeoError('REQUEST_REFUSED', 'archived');
    await setArchived(await getDb(), { collectionId: id, accountId: s.accountId, archived });
    return ok({ archived });
  } catch (e) {
    return errorResponse(e);
  }
}
