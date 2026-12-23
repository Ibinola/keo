import type { NextRequest } from 'next/server';
import { getDb } from '../../../../../server/db';
import { duplicateCollection } from '../../../../../server/duplicate';
import {
  errorResponse,
  guardMutation,
  ok,
  readJson,
  requireSession,
} from '../../../../../server/auth/http';

type Ctx = { params: Promise<{ id: string }> };

/** Creates a new draft from the organizer's own collection: { draftId } chosen by the browser. */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    await guardMutation(req, 'write');
    const s = await requireSession(req);
    const { id } = await params;
    const { draftId } = await readJson(req);
    return ok(
      await duplicateCollection(await getDb(), {
        accountId: s.accountId,
        collectionId: id,
        draftId,
      }),
    );
  } catch (e) {
    return errorResponse(e);
  }
}
