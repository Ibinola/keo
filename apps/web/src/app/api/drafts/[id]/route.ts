import type { NextRequest } from 'next/server';
import { KeoError } from '@keo/shared';
import { deleteAccountDraft, saveAccountDraft } from '@keo/db';
import { getDb } from '../../../../server/db';
import { acceptDraftBody } from '../../../../server/drafts';
import {
  errorResponse,
  guardMutation,
  ok,
  readJson,
  requireSession,
} from '../../../../server/auth/http';

type Ctx = { params: Promise<{ id: string }> };

/** Saves an unsent draft of the signed-in account, refusing a stale revision. */
export async function PUT(req: NextRequest, { params }: Ctx) {
  try {
    await guardMutation(req, 'write');
    const s = await requireSession(req);
    const { id } = await params;
    const body = await readJson(req);
    const d = acceptDraftBody(body.draft, id);
    const expected = body.expectedRevision;
    if (typeof expected !== 'number' || !Number.isInteger(expected) || expected < 1)
      throw new KeoError('REQUEST_REFUSED', 'revision');
    const row = await saveAccountDraft(await getDb(), s.accountId, id, { ...d }, expected);
    return ok({ draft: { ...row.body, revision: row.revision } });
  } catch (e) {
    return errorResponse(e);
  }
}

/** Discards an unsent draft. Another account's draft id simply does nothing. */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  try {
    await guardMutation(req, 'write');
    const s = await requireSession(req);
    const { id } = await params;
    await deleteAccountDraft(await getDb(), s.accountId, id);
    return ok({ deleted: true });
  } catch (e) {
    return errorResponse(e);
  }
}
