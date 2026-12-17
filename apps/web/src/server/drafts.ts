// Server-side checks for account drafts. The browser's copy is never trusted: the stored shape is
// re-validated, only unsent fields are kept, and lifecycle facts are never accepted from it.
import { KeoError } from '@keo/shared';
import { parseDraft, type Draft } from '../lib/draft';

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

/** An unsent draft as the server will store it. Anything else is refused. */
export function acceptDraftBody(raw: unknown, id?: string): Draft {
  const d = parseDraft(raw);
  if (!d || d.state !== 'draft' || (id !== undefined && d.id !== id))
    throw new KeoError('REQUEST_REFUSED', 'draft shape');
  if (!ISO.test(d.createdAt) || !ISO.test(d.updatedAt))
    throw new KeoError('REQUEST_REFUSED', 'dates');
  return {
    v: d.v,
    id: d.id,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
    revision: d.revision,
    state: 'draft',
    step: d.step,
    input: { ...d.input, acknowledged: d.input.acknowledged === true },
  };
}
