import type { NextRequest } from 'next/server';
import {
  errorResponse,
  guardMutation,
  ok,
  readJson,
  requireSession,
} from '../../../../server/auth/http';
import { approvalAction } from '../../../../server/chain/routes';

type Ctx = { params: Promise<{ id: string }> };

/** { action: 'approve', response } with a fresh passkey assertion, or { action: 'cancel' }. */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    await guardMutation(req, 'chain');
    const s = await requireSession(req);
    const { id } = await params;
    return ok(await approvalAction(s.accountId, id, await readJson(req)));
  } catch (e) {
    return errorResponse(e);
  }
}
