import type { NextRequest } from 'next/server';
import { assertCollectionRole } from '@keo/db';
import { fromTransport, isDisplayCurrency, KeoError } from '@keo/shared';
import { estimateAnswer } from '../../../../../lib/estimates';
import { getDb } from '../../../../../server/db';
import { pageFx } from '../../../../../server/estimates';
import {
  errorResponse,
  guardMutation,
  ok,
  readJson,
  requireSession,
} from '../../../../../server/auth/http';

type Ctx = { params: Promise<{ id: string }> };

/**
 * One amount of a payment to this collection in the currency a member chose to see:
 * { currency, amountBase }. Display only; `estimate` is null while no recent rate is known, and
 * `validForMs` says how long the browser may go on showing it.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    await guardMutation(req, 'estimate');
    const s = await requireSession(req);
    const { id } = await params;
    const { currency, amountBase } = await readJson(req);
    if (!isDisplayCurrency(currency)) throw new KeoError('UNSUPPORTED_CURRENCY');
    if (typeof amountBase !== 'string') throw new KeoError('REQUEST_REFUSED', 'amountBase');
    const base = fromTransport(amountBase);
    await assertCollectionRole(await getDb(), id, s.accountId);
    return ok(estimateAnswer(await pageFx(), base, currency, new Date()));
  } catch (e) {
    return errorResponse(e);
  }
}
