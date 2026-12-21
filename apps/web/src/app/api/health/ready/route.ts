import { getDb } from '../../../../server/db';

export const dynamic = 'force-dynamic';

/**
 * Readiness for the platform's health check (D58): the database answers within 3 s and every
 * migration is applied (getDb migrates first). No secrets, hosts or error details are returned.
 */
export async function GET() {
  const headers = { 'cache-control': 'no-store' };
  try {
    const check = (async () => {
      const db = await getDb();
      await db.query('select 1');
    })();
    await Promise.race([
      check,
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 3_000).unref()),
    ]);
    return Response.json({ status: 'ready' }, { headers });
  } catch {
    return Response.json({ status: 'unavailable' }, { status: 503, headers });
  }
}
