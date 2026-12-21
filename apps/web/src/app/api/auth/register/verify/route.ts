import type { NextRequest } from 'next/server';
import { safeReturnTo } from '@keo/shared';
import { finishRegistration } from '../../../../../server/auth/service';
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

/** Step 2: verify the new passkey, create the account (wallet pending) and start a session. */
export async function POST(req: NextRequest) {
  try {
    await guardMutation(req, 'verify');
    const body = await readJson(req);
    const r = await finishRegistration(
      await getAuthContext(),
      ceremonyFrom(req),
      body.response,
      sessionTokenFrom(req),
    );
    const res = ok({ signedIn: true, created: true, next: safeReturnTo(body.returnTo) });
    setSessionCookie(res, r.sessionToken);
    clearCeremonyCookie(res);
    return res;
  } catch (e) {
    const res = errorResponse(e);
    clearCeremonyCookie(res);
    return res;
  }
}
