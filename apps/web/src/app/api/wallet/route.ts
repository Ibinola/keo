import type { NextRequest } from 'next/server';
import {
  errorResponse,
  guardMutation,
  ok,
  readJson,
  requireSession,
} from '../../../server/auth/http';
import { walletAction, walletPayload } from '../../../server/chain/routes';

/** The signed-in account's Testnet wallet and test-USDC grant. Reconciles unfinished steps. */
export async function GET(req: NextRequest) {
  try {
    const s = await requireSession(req);
    return ok(await walletPayload(s.accountId));
  } catch (e) {
    return errorResponse(e);
  }
}

/** Explicit actions: { action: 'deploy' } or { action: 'grant' }. */
export async function POST(req: NextRequest) {
  try {
    guardMutation(req, 'chain');
    const s = await requireSession(req);
    const body = await readJson(req);
    return ok(await walletAction(req, s.accountId, body.action));
  } catch (e) {
    return errorResponse(e);
  }
}
