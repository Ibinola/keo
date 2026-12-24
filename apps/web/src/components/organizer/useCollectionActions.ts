'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, ApiError } from '../../lib/api';
import { newId, refreshDrafts } from '../../lib/draft-store';
import { useToast } from '../ui/Interactive';
import type { CollectionActions } from './ManageCollection';

/** The page a copied draft opens on: the first step, with a note that it is a copy. */
export const copiedDraftHref = (draftId: string): string =>
  `/create?draft=${draftId}&step=1&copied=1`;

/**
 * Cancel, copy, archive, restore, pause and resume for a real account collection. One at a time: a second tap is
 * ignored while the first is on its way. The server decides everything again; when it refuses (an
 * old tab, a step that started meanwhile) the page is refreshed and the reason stays on screen.
 */
export function useCollectionActions(collectionId: string): CollectionActions {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);
  // The same id for every retry, so a request that did arrive is not repeated as a second draft.
  const draftId = useRef<string | null>(null);
  const post = (path: string, body: unknown) =>
    api(`/api/collections/${collectionId}/${path}`, { method: 'POST', body });

  const run: CollectionActions['run'] = async (name) => {
    if (running.current) return;
    running.current = true;
    setBusy(name);
    setError(null);
    try {
      if (name === 'duplicate') {
        draftId.current ??= newId();
        await post('duplicate', { draftId: draftId.current });
        await refreshDrafts();
        router.push(copiedDraftHref(draftId.current));
        draftId.current = null;
      } else if (name === 'cancel') {
        await post('chain', { action: 'cancel-collection' });
        toast('Collection cancelled. You can find it in History.');
      } else if (name === 'pause' || name === 'resume') {
        await post('chain', { action: `${name}-contributions` });
        toast(name === 'pause' ? 'Contributions paused.' : 'Contributions resumed.');
      } else {
        await post('archive', { archived: name === 'archive' });
        toast(name === 'archive' ? 'Archived. You can find it in History.' : 'Restored.');
      }
    } catch (e) {
      // That id can never make this copy, so the next try starts with a new one.
      if (e instanceof ApiError && e.code === 'CONFLICT') draftId.current = null;
      setError(
        e instanceof ApiError
          ? e.message
          : 'That did not work. Check your connection and try again.',
      );
    } finally {
      running.current = false;
      setBusy(null);
      if (name !== 'duplicate') router.refresh();
    }
  };
  return { busy, error, run };
}
