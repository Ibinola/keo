import type { NextRequest } from 'next/server';
import {
  errorResponse,
  guardMutation,
  ok,
  readJson,
  requireSession,
} from '../../../../../server/auth/http';
import { contributionAction, contributionsPayload } from '../../../../../server/chain/routes';

type Ctx = { params: Promise<{ id: string }> };

/** Passive: verification status, index coverage, own payments and receipts. No network call. */
export async function GET(req: NextRequest, { params }: Ctx) {
  try {
    const s = await requireSession(req);
    const { id } = await params;
    return ok(await contributionsPayload(s.accountId, id));
  } catch (e) {
    return errorResponse(e);
  }
}

/** Explicit: check / refresh / prepare / approve / cancel (see contributionAction). */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    await guardMutation(req, 'chain');
    const s = await requireSession(req);
    const { id } = await params;
    return ok(await contributionAction(s.accountId, id, await readJson(req)));
  } catch (e) {
    return errorResponse(e);
  }
}
