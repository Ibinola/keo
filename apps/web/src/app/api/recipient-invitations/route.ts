import type { NextRequest } from 'next/server';
import {
  errorResponse,
  guardMutation,
  ok,
  readJson,
  requireSession,
} from '../../../server/auth/http';
import { respondToInvitation } from '../../../server/chain/routes';

/** The invitee's explicit answer: { token, decision: 'bind' | 'decline' }. */
export async function POST(req: NextRequest) {
  try {
    await guardMutation(req, 'write');
    const s = await requireSession(req);
    return ok(await respondToInvitation(s.accountId, await readJson(req)));
  } catch (e) {
    return errorResponse(e);
  }
}
