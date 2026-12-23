import 'server-only';
import { listAccountCollections } from '@keo/db';
import { summaryFromAccountCollection } from '../lib/collections';
import type { AccountListing } from '../components/organizer/Collections';
import { getCurrentSession } from './auth/http';
import { getDb } from './db';

/** The signed-in account's name and collection records, or null when signed out (demo mode). */
export async function accountListing(): Promise<AccountListing | null> {
  const s = await getCurrentSession();
  if (!s) return null;
  const now = Date.now();
  const rows = await listAccountCollections(await getDb(), s.accountId);
  return {
    name: s.displayName,
    collections: rows.map((r) => summaryFromAccountCollection(r, now >= r.deadlineUnix * 1000)),
  };
}
