import type { NextRequest } from 'next/server';
import { KeoError, normalizeDisplayName } from '@keo/shared';
import { renameAccount } from '@keo/db';
import { getDb } from '../../../server/db';
import {
  errorResponse,
  guardMutation,
  ok,
  readJson,
  requireSession,
} from '../../../server/auth/http';

/** Changes the signed-in account's display name. A name is a label, never an identity. */
export async function POST(req: NextRequest) {
  try {
    await guardMutation(req, 'write');
    const s = await requireSession(req);
    const body = await readJson(req);
    const name = normalizeDisplayName(body.displayName);
    if (!name) throw new KeoError('INVALID_NAME', 'display name');
    await renameAccount(await getDb(), s.accountId, name);
    return ok({ displayName: name });
  } catch (e) {
    return errorResponse(e);
  }
}
