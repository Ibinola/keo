import type { NextRequest } from 'next/server';
import {
  errorResponse,
  guardMutation,
  ok,
  readJson,
  requireSession,
} from '../../../../../server/auth/http';
import { collectionAction, collectionProgress } from '../../../../../server/chain/routes';

type Ctx = { params: Promise<{ id: string }> };

/** Chain progress of a collection for its organizer or recipient. */
export async function GET(req: NextRequest, { params }: Ctx) {
  try {
    const s = await requireSession(req);
    const { id } = await params;
    return ok(await collectionProgress(s.accountId, id));
  } catch (e) {
    return errorResponse(e);
  }
}

/**
 * Explicit steps: invite / cancel-invite / cancel-collection / pause-contributions /
 * resume-contributions (organizer), prepare { operation } (the party who signs),
 * issue-code (recipient), confirm-code { code } (organizer).
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    await guardMutation(req, 'chain');
    const s = await requireSession(req);
    const { id } = await params;
    return ok(await collectionAction(s.accountId, id, await readJson(req)));
  } catch (e) {
    return errorResponse(e);
  }
}
