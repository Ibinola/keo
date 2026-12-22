// Can Keo pay for a new wallet right now? A read-only answer shown before anyone taps "Set up".
// It builds the same deployment and reads the same enforce-mode fee as the real one, from an empty
// source account: the fee does not depend on who pays (checked live, 22 Dec 2026), so no Keo key
// is involved, nothing is stored and nothing is sent. The answer is advice only: `submit` simulates
// again and applies the same cap before the sponsor signs.
import { Account, StrKey } from '@stellar/stellar-sdk';
import { getAccountWallet, getChainRequest, type Db } from '@keo/db';
import { TERMINAL } from '@keo/shared';
import type { AffordabilityState, WalletAffordability } from '../../lib/wallet-setup';
import { DEPLOY_MAX_FEE, withinFeeCap } from './policy';
import { simulateEnforced } from './sponsor';
import { material, planDeployment, WalletExistsError, type DeployReader } from './wallet';

/** One answer per wallet is reused this long; a failed reading is retried sooner. */
export const ANSWER_MS = 60_000;
export const FAILED_ANSWER_MS = 15_000;
const TIMEOUT_MS = 12_000;
const MAX_ENTRIES = 500;

export type AffordabilityDeps = DeployReader & {
  db: Db;
  /** D57: false while sponsorship is switched off. */
  sponsorship: boolean;
  /** False when this server has no usable sponsor configuration. */
  configured: boolean;
  timeoutMs?: number;
  /** Milliseconds; only the reuse window depends on it. */
  clock?: () => number;
};

interface Answer {
  at: number;
  settled: WalletAffordability | null;
  promise: Promise<WalletAffordability>;
}
const answers = new Map<string, Answer>();

/** A deployment was just attempted: the next check must read the network again. */
export const forgetAffordability = (accountId: string): void => void answers.delete(accountId);

const unsent = () => new Account(StrKey.encodeEd25519PublicKey(Buffer.alloc(32)), '0');

/** `p`, or a rejection once `ms` have passed. */
export async function withTimeout<T>(ms: number, p: Promise<T>): Promise<T> {
  let t: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      p,
      new Promise<never>((_, no) => {
        t = setTimeout(() => no(new Error('timeout')), ms);
      }),
    ]);
  } finally {
    clearTimeout(t);
  }
}

export async function walletAffordability(
  deps: AffordabilityDeps,
  accountId: string,
): Promise<WalletAffordability> {
  const clock = deps.clock ?? Date.now;
  const say = (state: AffordabilityState, feeStroops: string | null = null) => ({
    state,
    feeStroops,
    capStroops: String(DEPLOY_MAX_FEE),
    checkedAt: new Date(clock()).toISOString(),
  });
  const w = await getAccountWallet(deps.db, accountId);
  if (!w?.credential || w.status === 'deployed') return say('not-needed');
  if (w.deployRequestId) {
    // An attempt that may still land is reconciled from the wallet card, never priced again. One
    // that stopped before it was signed cannot land: setting up again ends it and starts over.
    const r = await getChainRequest(deps.db, w.deployRequestId);
    if (r.status === 'confirmed' || (r.hash && !(TERMINAL as readonly string[]).includes(r.status)))
      return say('not-needed');
  }
  if (!deps.sponsorship) return say('paused');
  if (!deps.configured) return say('not-configured');

  const known = answers.get(accountId);
  if (known) {
    const keep = known.settled?.state === 'unavailable' ? FAILED_ANSWER_MS : ANSWER_MS;
    // Everyone asking while a reading is under way shares it; a settled one is reused for a while.
    if (!known.settled || clock() - known.at < keep) return known.promise;
  }
  const read = async (): Promise<WalletAffordability> => {
    try {
      const m = material(w, deps);
      const plan = await planDeployment(deps, m, unsent());
      const tx = await simulateEnforced(deps.rpc, plan.build(unsent(), [plan.signed]), [
        plan.signed,
      ]);
      return say(withinFeeCap(DEPLOY_MAX_FEE, tx.fee) ? 'affordable' : 'too-expensive', tx.fee);
    } catch (e) {
      // Already on the network: setting up only verifies it, so there is no new fee to refuse.
      if (e instanceof WalletExistsError) return say('affordable');
      return say('unavailable');
    }
  };
  const entry: Answer = {
    at: clock(),
    settled: null,
    promise: withTimeout(deps.timeoutMs ?? TIMEOUT_MS, read())
      .catch(() => say('unavailable'))
      .then((a) => {
        entry.settled = a;
        entry.at = clock();
        return a;
      }),
  };
  answers.delete(accountId);
  answers.set(accountId, entry);
  if (answers.size > MAX_ENTRIES) answers.delete(answers.keys().next().value!);
  return entry.promise;
}
