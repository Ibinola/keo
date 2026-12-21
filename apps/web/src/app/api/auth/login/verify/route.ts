import type { NextRequest } from 'next/server';
import { safeReturnTo } from '@keo/shared';
import { finishAuthentication } from '../../../../../server/auth/service';
import {
  ceremonyFrom,
  clearCeremonyCookie,
  errorResponse,
  getAuthContext,
  guardMutation,
  ok,
  readJson,
  sessionTokenFrom,
  setSessionCookie,
} from '../../../../../server/auth/http';

/** Step 2 of sign-in: verify the assertion and issue a NEW session token (rotation). */
export async function POST(req: NextRequest) {
  try {
    await guardMutation(req, 'verify');
    const body = await readJson(req);
    const r = await finishAuthentication(
      await getAuthContext(),
      ceremonyFrom(req),
      body.response,
      sessionTokenFrom(req),
    );
    const res = ok({ signedIn: true, created: false, next: safeReturnTo(body.returnTo) });
    setSessionCookie(res, r.sessionToken);
    clearCeremonyCookie(res);
    return res;
  } catch (e) {
    const res = errorResponse(e);
    clearCeremonyCookie(res);
    return res;
  }
}
