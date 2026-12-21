import type { NextRequest } from 'next/server';
import { revokeAllSessions, revokeSession } from '@keo/db';
import { getDb } from '../../../../server/db';
import { hashToken } from '../../../../server/auth/service';
import {
  clearSessionCookie,
  errorResponse,
  guardMutation,
  ok,
  readJson,
  requireSession,
  sessionTokenFrom,
} from '../../../../server/auth/http';

/** Signs out this browser, or (`everywhere: true`) every session of the account. */
export async function POST(req: NextRequest) {
  try {
    await guardMutation(req, 'write');
    const body = await readJson(req);
    const db = await getDb();
    const token = sessionTokenFrom(req);
    if (body.everywhere === true) {
      const s = await requireSession(req);
      await revokeAllSessions(db, s.accountId);
    } else if (token) {
      await revokeSession(db, hashToken(token), 'signed_out');
    }
    const res = ok({ signedIn: false });
    clearSessionCookie(res);
    return res;
  } catch (e) {
    // A refused request (wrong origin, header or body) must not touch the cookie: otherwise any
    // page could sign people out. Only an accepted sign-out clears it.
    return errorResponse(e);
  }
}
