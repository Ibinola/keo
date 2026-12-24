import type { NextRequest } from 'next/server';
import { draftFigures } from '../../../../server/draft-figures';
import { ratesDeps } from '../../../../server/estimates';
import {
  errorResponse,
  guardMutation,
  ok,
  readJson,
  requireSession,
} from '../../../../server/auth/http';

/** What the signed-in organizer's own entries come to in test USDC. Stores nothing about them. */
export async function POST(req: NextRequest) {
  try {
    await guardMutation(req, 'estimate');
    await requireSession(req);
    return ok(await draftFigures(await ratesDeps(), await readJson(req)));
  } catch (e) {
    return errorResponse(e);
  }
}
