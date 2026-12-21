import type { NextRequest } from 'next/server';
import { beginRegistration } from '../../../../../server/auth/service';
import {
  errorResponse,
  getAuthContext,
  guardMutation,
  ok,
  readJson,
  setCeremonyCookie,
} from '../../../../../server/auth/http';

/** Step 1 of account creation: a single-use challenge bound to this browser's ceremony cookie. */
export async function POST(req: NextRequest) {
  try {
    await guardMutation(req, 'ceremony');
    const body = await readJson(req);
    const { options, binding } = await beginRegistration(await getAuthContext(), body.displayName);
    const res = ok({ options });
    setCeremonyCookie(res, binding);
    return res;
  } catch (e) {
    return errorResponse(e);
  }
}
