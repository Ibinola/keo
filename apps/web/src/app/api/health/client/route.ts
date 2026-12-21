import type { NextRequest } from 'next/server';
import { clientKey } from '../../../../server/auth/http';
import { clientKeyHash } from '../../../../server/chain/config';
import { getEnv } from '../../../../server/env';

export const dynamic = 'force-dynamic';

/**
 * Deployment check for proxy-aware abuse limits (D56): returns a short hash of the key YOUR
 * request is counted under, never an address. Sending a forged X-Forwarded-For must not change it.
 */
export function GET(req: NextRequest) {
  const env = getEnv();
  return Response.json(
    {
      trustProxy: env.KEO_TRUST_PROXY === '1',
      shared: ['local', 'unknown'].includes(clientKey(req)),
      key: clientKeyHash(clientKey(req)).slice(0, 12),
    },
    { headers: { 'cache-control': 'no-store' } },
  );
}
