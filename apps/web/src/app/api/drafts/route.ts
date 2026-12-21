import type { NextRequest } from 'next/server';
import { createAccountDraft, listAccountDrafts } from '@keo/db';
import { getDb } from '../../../server/db';
import { acceptDraftBody } from '../../../server/drafts';
import {
  errorResponse,
  guardMutation,
  ok,
  readJson,
  requireSession,
} from '../../../server/auth/http';

/** The signed-in account's unsent drafts. Never anyone else's; locked drafts are collections now. */
export async function GET(req: NextRequest) {
  try {
    const s = await requireSession(req);
    const rows = await listAccountDrafts(await getDb(), s.accountId);
    return ok({
      drafts: rows
        .filter((r) => r.collectionId === null)
        .map((r) => ({ ...r.body, revision: r.revision })),
    });
  } catch (e) {
    return errorResponse(e);
  }
}

/** Creates a draft for the signed-in account (idempotent for a retried request). */
export async function POST(req: NextRequest) {
  try {
    await guardMutation(req, 'write');
    const s = await requireSession(req);
    const d = acceptDraftBody((await readJson(req)).draft);
    const row = await createAccountDraft(await getDb(), s.accountId, d.id, { ...d });
    return ok({ draft: { ...row.body, revision: row.revision } }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
