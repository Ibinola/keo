// Treasury grant reservation arithmetic (D25), pure. The database performs the same check
// atomically under a row lock; this function documents and tests the rule.
import { KeoError } from './errors';

export interface TreasuryPosition {
  /** Last balance read from the chain (base units). */
  observedBase: bigint;
  /** The treasury is never spent below this. */
  floorBase: bigint;
  /** Reserved or spent since `observedBase` was read. */
  committedBase: bigint;
}

export interface GrantRules {
  perWalletBase: bigint;
  /** Existing reservation for this wallet in a non-released state, if any. */
  walletAlreadyReserved: boolean;
}

export const availableForGrants = (t: TreasuryPosition): bigint => {
  const a = t.observedBase - t.committedBase - t.floorBase;
  return a > 0n ? a : 0n;
};

export function checkReservation(t: TreasuryPosition, amountBase: bigint, rules: GrantRules): void {
  if (amountBase <= 0n || amountBase > rules.perWalletBase)
    throw new KeoError('GRANT_REFUSED', 'amount outside the per-wallet limit');
  if (rules.walletAlreadyReserved)
    throw new KeoError('GRANT_REFUSED', 'wallet already has a grant');
  if (amountBase > availableForGrants(t)) throw new KeoError('GRANT_REFUSED', 'treasury floor');
}
