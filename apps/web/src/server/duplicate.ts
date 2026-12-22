// Starts a new, editable draft from one of the organizer's own collections (D67). Off-chain only.
// The original is read, never written: what is copied is what the organizer typed (copyInput).
import { KeoError } from '@keo/shared';
import { createAccountDraft, lockedDraftBody, noteDuplicated, type Db } from '@keo/db';
import { copyInput, DRAFT_VERSION, parseDraft, type Draft } from '../lib/draft';

/** `draftId` is new and chosen by the browser, so a repeated request returns the same draft. */
export async function duplicateCollection(
  db: Db,
  p: { accountId: string; collectionId: string; draftId: unknown },
  now = new Date(),
): Promise<{ draftId: string }> {
  if (typeof p.draftId !== 'string') throw new KeoError('REQUEST_REFUSED', 'draft id');
  const at = { collectionId: p.collectionId, organizerId: p.accountId };
  const from = parseDraft({ ...(await lockedDraftBody(db, at)), revision: 1 });
  if (!from) throw new KeoError('NOT_FOUND', 'the original form cannot be read');
  const draft: Draft = {
    v: DRAFT_VERSION,
    id: p.draftId,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    revision: 1,
    state: 'draft',
    step: 1,
    input: copyInput(from.input),
  };
  const r = await createAccountDraft(
    db,
    p.accountId,
    draft.id,
    draft as unknown as Record<string, unknown>,
  );
  if (r.collectionId) throw new KeoError('CONFLICT', 'that draft id is already used');
  await noteDuplicated(db, { ...at, draftId: r.draftId });
  return { draftId: r.draftId };
}
