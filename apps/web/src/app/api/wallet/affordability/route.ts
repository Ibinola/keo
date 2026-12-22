import type { NextRequest } from 'next/server';
import { errorResponse, guardMutation, ok, requireSession } from '../../../../server/auth/http';
import { affordabilityPayload } from '../../../../server/chain/routes';

/**
 * Reads whether Keo can pay for this account's wallet now. A guarded POST because it makes the
 * server call the network; it never signs with a Keo key, stores or sends anything.
 */
export async function POST(req: NextRequest) {
  try {
    await guardMutation(req, 'quote');
    const s = await requireSession(req);
    return ok(await affordabilityPayload(s.accountId));
  } catch (e) {
    return errorResponse(e);
  }
}
