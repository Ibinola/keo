// Archiving an opened collection (D68). Money can be sent straight to it at any time, and the
// index may be behind or switched off, so the network is read first and the collection is put away
// only if that check confirms nothing is left. Reads only: nothing is signed or sent here.
import { canArchive } from '@keo/shared';
import { accountCollectionSummary, setArchived, type Db } from '@keo/db';
import { checkCollection } from './chain/contribute';
import type { ChainDeps } from './chain/sponsor';

export async function putAway(
  db: Db,
  chain: () => Promise<ChainDeps>,
  p: { collectionId: string; accountId: string; archived: boolean },
  now = new Date(),
): Promise<void> {
  const s = await accountCollectionSummary(db, p.collectionId, p.accountId);
  const closed = now.getTime() >= s.deadlineUnix * 1000;
  if (p.archived && !s.archived && s.check && canArchive({ ...s, closed }))
    // A check that fails or cannot start leaves the balance unconfirmed; setArchived refuses then.
    await chain()
      .then((deps) => checkCollection(deps, p.accountId, p.collectionId))
      .catch(() => undefined);
  await setArchived(db, p, now);
}
