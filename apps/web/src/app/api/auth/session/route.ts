import type { NextRequest } from 'next/server';
import { getSession, rotateSession } from '@keo/db';
import { getDb } from '../../../../server/db';
import { hashToken, newToken } from '../../../../server/auth/service';
import {
  errorResponse,
  guardMutation,
  ok,
  sessionTokenFrom,
  setSessionCookie,
} from '../../../../server/auth/http';

/** Who is signed in on this browser: the account id and display name only. */
export async function GET(req: NextRequest) {
  try {
    const t = sessionTokenFrom(req);
    const s = t ? await getSession(await getDb(), hashToken(t)) : null;
    return ok(
      s
        ? { signedIn: true, account: { id: s.accountId, displayName: s.displayName } }
        : { signedIn: false },
    );
  } catch (e) {
    return errorResponse(e);
  }
}

/** Rotates the session token (same account, same absolute expiry); the old token stops working. */
export async function POST(req: NextRequest) {
  try {
    await guardMutation(req, 'write');
    const t = sessionTokenFrom(req);
    if (!t) return ok({ signedIn: false }, { status: 401 });
    const next = newToken();
    const r = await rotateSession(await getDb(), hashToken(t), hashToken(next));
    if (!r) return ok({ signedIn: false }, { status: 401 });
    const res = ok({ signedIn: true, rotated: true });
    setSessionCookie(res, next);
    return res;
  } catch (e) {
    return errorResponse(e);
  }
}
