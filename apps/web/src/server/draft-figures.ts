// The test USDC figures behind an organizer's draft, and the proposed amounts when they switch
// currency (F16, D73). Worked out here so the browser never holds a rate. The snapshot used is
// named in the draft (`rateId`) and stays the same until the terms are locked or it gets too old.
import { crossMinor, isDisplayCurrency, KeoError, parseMinor, formatDecimal } from '@keo/shared';
import {
  computeEconomics,
  emptyInput,
  expectedMembersOf,
  needsRate,
  RATE_ID,
  rateFor,
  validateStep,
  type DraftInput,
} from '../lib/draft';
import { rateDay } from '../lib/estimates';
import type { DraftFigures } from '../lib/draft-figures';
import { currentFx, keptFx, type RateDeps } from './rates';

const text = (v: unknown, max: number): string => {
  if (typeof v !== 'string' || v.length > max) throw new KeoError('REQUEST_REFUSED', 'figures');
  return v;
};

/** Only what the calculation needs is read; title, names and everything else stay out of it. */
function readRequest(body: Record<string, unknown>): { input: DraftInput; to: string | null } {
  const { type, currency, rateId, to = null } = body;
  if (type !== 'fixed' && type !== 'minimum' && type !== 'flexible')
    throw new KeoError('REQUEST_REFUSED', 'type');
  if (!isDisplayCurrency(currency)) throw new KeoError('UNSUPPORTED_CURRENCY');
  if (to !== null && !isDisplayCurrency(to)) throw new KeoError('UNSUPPORTED_CURRENCY');
  if (rateId !== undefined && (typeof rateId !== 'string' || !RATE_ID.test(rateId)))
    throw new KeoError('REQUEST_REFUSED', 'rateId');
  const expectedMembers = text(body.expectedMembers, 20);
  return {
    to,
    input: {
      ...emptyInput(),
      type,
      currency,
      amount: text(body.amount, 60),
      goal: text(body.goal, 60),
      // Only compares a goal with the expected total. Not entered yet: one person.
      expectedMembers:
        expectedMembersOf({ ...emptyInput(), expectedMembers }) === null ? '1' : expectedMembers,
      ...(rateId === undefined ? {} : { rateId }),
    },
  };
}

export async function draftFigures(
  d: RateDeps,
  body: Record<string, unknown>,
): Promise<DraftFigures> {
  const { input, to } = readRequest(body);
  const converting = to !== null && to !== input.currency;
  const wanted = converting || needsRate(input);
  const kept = wanted ? await keptFx(d, input.rateId) : null;
  const fx = kept ?? (wanted ? await currentFx(d) : null);
  if (wanted && !fx) throw new KeoError('RATE_UNAVAILABLE');
  const rate = fx ? { id: fx.id, asOf: rateDay(fx.updatedAt) } : null;

  if (converting) {
    const convert = (entry: string): string | null => {
      if (entry.trim() === '') return '';
      let minor: bigint;
      try {
        minor = parseMinor(entry);
      } catch {
        return null;
      }
      const out = crossMinor(minor, fx!, input.currency, to as DraftInput['currency']);
      return out === 0n ? null : formatDecimal(out, 2, 0);
    };
    return {
      rate,
      amountBase: null,
      goalBase: null,
      errors: {},
      converted: { amount: convert(input.amount), goal: convert(input.goal) },
    };
  }

  const snapshot = rateFor(input, fx, d.now());
  const { amount, goal } = validateStep(2, input, 0, snapshot);
  const errors = { ...(amount ? { amount } : {}), ...(goal ? { goal } : {}) };
  if (Object.keys(errors).length || !snapshot)
    return { rate, amountBase: null, goalBase: null, errors, converted: null };
  const eco = computeEconomics(input, snapshot);
  return {
    rate,
    amountBase: eco.amountBase?.toString() ?? null,
    goalBase: eco.goalBase?.toString() ?? null,
    errors,
    converted: null,
  };
}
