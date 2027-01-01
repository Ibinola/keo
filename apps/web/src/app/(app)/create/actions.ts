'use server';

// Server-side authority for freezing terms (Prompt 13C). The browser sends only the raw inputs; this
// action re-validates them with the same shared rules, re-derives every settlement amount from the
// entered amount and the creation-time rate snapshot, and builds the canonical Terms V2 document
// through @keo/shared. It never trusts a client-computed amount.
//
// DEMONSTRATION BOUNDARY: the private `blinding` value is generated and discarded here, because
// nothing is persisted server-side without authentication. The returned fingerprint is therefore
// a demonstration of the derivation, not a commitment anyone could later open. In the real flow
// the blinding stays in the database and is never returned. No contract is called.
import {
  CIRCLE_TESTNET_USDC_CONTRACT,
  deriveTermsV2,
  KeoError,
  randomHex32,
  termsHashAnyHex,
  WEDDING_CAPTURED_AT,
  demoRate,
  type TermsSource,
} from '@keo/shared/server';
import {
  ASSET,
  computeEconomics,
  expectedMembersOf,
  parseLocalDeadline,
  validateAll,
  type DraftInput,
  type Errors,
  type FrozenTerms,
  type StepNumber,
} from '../../../lib/draft';

/** The deployed Testnet factory (contracts/testnet/evidence/deployment.json). Used only as a field. */
const TESTNET_FACTORY = 'CBQJTPETDOARXJJMPGR6WLHH4FYO5ASCUCUZ3QKH23CTW4U4JOWWMTZ4';

export type FreezeResult =
  | { ok: true; frozen: FrozenTerms }
  | { ok: false; step: StepNumber | null; errors: Errors; message?: string };

const STR_KEYS: (keyof DraftInput)[] = [
  'title',
  'description',
  'occasion',
  'expectedMembers',
  'deadlineLocal',
  'timeZone',
  'type',
  'currency',
  'amount',
  'goal',
  'recipientKind',
  'recipientName',
];

export async function freezeTerms(raw: DraftInput): Promise<FreezeResult> {
  if (typeof raw !== 'object' || raw === null)
    return { ok: false, step: null, errors: {}, message: 'Unreadable draft.' };
  for (const k of STR_KEYS)
    if (typeof raw[k] !== 'string' || (raw[k] as string).length > 2000)
      return { ok: false, step: null, errors: {}, message: 'Unreadable draft.' };
  const input: DraftInput = { ...raw, acknowledged: raw.acknowledged === true };
  const now = Date.now();
  const bad = validateAll(input, now, undefined, 'practice');
  if (bad) return { ok: false, step: bad.step, errors: bad.errors };
  try {
    const eco = computeEconomics(input);
    const deadlineMs = parseLocalDeadline(input.deadlineLocal, input.timeZone);
    if (deadlineMs === null) throw new KeoError('INVALID_TERMS', 'deadline');
    const deadlineUnix = Math.floor(deadlineMs / 1000);
    const src: TermsSource = {
      network: 'testnet',
      type: input.type,
      title: input.title,
      amountBase: eco.amountBase,
      goalBase: eco.goalBase,
      expectedMembers: expectedMembersOf(input) as number,
      deadlineUnix,
      tokenContract: CIRCLE_TESTNET_USDC_CONTRACT,
      tokenDecimals: ASSET.decimals,
      factoryContract: TESTNET_FACTORY,
      enteredMinor: eco.enteredMinor,
      enteredCurrency: input.currency,
      rate: demoRate(input.currency, WEDDING_CAPTURED_AT),
    };
    const salt = randomHex32();
    const doc = deriveTermsV2(src, { salt, blinding: randomHex32() });
    return {
      ok: true,
      frozen: {
        termsHash: termsHashAnyHex(doc as unknown as Record<string, unknown>),
        salt,
        amountBase: (eco.amountBase ?? 0n).toString(),
        goalBase: (eco.goalBase ?? 0n).toString(),
        deadlineUnix,
        frozenAt: new Date(now).toISOString(),
      },
    };
  } catch (e) {
    return {
      ok: false,
      step: null,
      errors: {},
      message:
        e instanceof KeoError
          ? 'These terms cannot be locked. Check each step.'
          : 'Something went wrong.',
    };
  }
}
