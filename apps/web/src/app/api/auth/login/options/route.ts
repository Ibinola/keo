import type { NextRequest } from 'next/server';
import { beginAuthentication } from '../../../../../server/auth/service';
import {
  errorResponse,
  getAuthContext,
  guardMutation,
  ok,
  setCeremonyCookie,
} from '../../../../../server/auth/http';

/** Step 1 of sign-in. No account hint is accepted or returned. */
export async function POST(req: NextRequest) {
  try {
    await guardMutation(req, 'ceremony');
    const { options, binding } = await beginAuthentication(await getAuthContext());
    const res = ok({ options });
    setCeremonyCookie(res, binding);
    return res;
  } catch (e) {
    return errorResponse(e);
  }
}
