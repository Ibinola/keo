// Balance reconciliation (Prompt 16, D51). The pot's live settlement-token balance is compared with
// the indexed projection (settlement payments in minus confirmed releases) AT THE SAME LEDGER: the
// projection counts only events up to the ledger the balance was read at, and only once the
// indexer has provably covered that ledger. Differences are reported, never adjusted.
import { computeAccounting } from '@keo/shared';
import { Address, scValToNative } from '@stellar/stellar-sdk';
import {
  auditEmptyGap,
  getStream,
  loadAccountingInput,
  missingHistory,
  recordReconcileOutcome,
  type ReconcileOutcome,
} from '@keo/db';
import { potStream, syncPot } from './indexer';
import type { ChainDeps } from './sponsor';

/** About one Testnet ledger close, and how many to wait for the index before reporting lag. */
export const LEDGER_MS = 5_000;
export const RECONCILE_WAITS = 3;

export interface ReconcileResult {
  outcome: ReconcileOutcome;
  onChainBalanceBase: bigint | null;
  projectedBase: bigint | null;
  balanceLedger: number | null;
  coveredLedger: number | null;
}

export async function reconcilePot(
  deps: ChainDeps,
  collectionId: string,
  pot: string,
): Promise<ReconcileResult> {
  const result = async (r: ReconcileResult) => {
    await recordReconcileOutcome(deps.db, { collectionId, ...r });
    return r;
  };
  const stream = await getStream(deps.db, 'testnet', potStream(pot));
  const none = { onChainBalanceBase: null, projectedBase: null, balanceLedger: null };
  if (!stream) return result({ outcome: 'unavailable', ...none, coveredLedger: null });
  if (missingHistory(stream))
    return result({ outcome: 'history_gap', ...none, coveredLedger: stream.coveredLedger });
  await auditEmptyGap(deps.db, stream);

  // 1. The live balance and the ledger it was read at.
  let balance: bigint;
  let ledger: number;
  try {
    const v = await deps.rpc.view(deps.config.constants.token, 'balance', [
      new Address(pot).toScVal(),
    ]);
    if (!v.ok || v.ledger === undefined) throw new Error(v.ok ? 'no ledger' : v.error);
    balance = scValToNative(v.value) as bigint;
    ledger = v.ledger;
  } catch {
    return result({ outcome: 'unavailable', ...none, coveredLedger: stream.coveredLedger });
  }
  // 2. Bring the index up to (at least) that ledger. The RPC serves events only through the ledger
  //    before its latest, so wait a few ledger closes (bounded) for coverage to pass the balance.
  let pass = await syncPot(deps, pot).catch(() => null);
  let covered = (await getStream(deps.db, 'testnet', potStream(pot)))?.coveredLedger ?? null;
  for (let i = 0; i < RECONCILE_WAITS && pass?.outcome !== 'gap' && (covered ?? 0) < ledger; i++) {
    await deps.sleep(LEDGER_MS);
    pass = await syncPot(deps, pot).catch(() => null);
    covered = (await getStream(deps.db, 'testnet', potStream(pot)))?.coveredLedger ?? null;
  }
  // 3. The projection at exactly that ledger.
  const acc = computeAccounting(
    await loadAccountingInput(deps.db, collectionId, { maxLedger: ledger }),
  );
  const projected = acc.heldBase;
  const base = { onChainBalanceBase: balance, projectedBase: projected, balanceLedger: ledger };
  if (pass?.outcome === 'gap')
    return result({ outcome: 'history_gap', ...base, coveredLedger: covered });
  if (covered === null || covered < ledger)
    return result({ outcome: 'lag', ...base, coveredLedger: covered });
  return result({
    outcome: !acc.inconsistent && projected === balance ? 'reconciled' : 'mismatch',
    ...base,
    coveredLedger: covered,
  });
}
