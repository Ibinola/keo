// D33: can the recipient receive the settlement asset? Pure decision over supplied evidence.
// Live wallet reads (Horizon trustline, RPC contract state) belong to the integration milestone.
// Without evidence the answer is "unknown", never "eligible". Keo never promises receipt: the
// issuer (Circle, auth_revocable) can restrict a balance at any time.
export type CheckPoint = 'before-acceptance' | 'before-activation' | 'before-release';

export type ReceivingEvidence =
  | {
      kind: 'classic';
      /** Trustline for the settlement asset; null means it was checked and does not exist. */
      trustline: { authorized: boolean; limit?: bigint; balance?: bigint } | null;
    }
  | {
      kind: 'smart-account';
      /** True when the contract account was read and is deployed. */
      deployed: boolean;
    }
  | { kind: 'unavailable'; reason: string };

export type ReceivingDecision =
  | { status: 'eligible'; caveat: string }
  | {
      status: 'ineligible';
      reason: 'no-trustline' | 'not-authorized' | 'limit-too-low' | 'not-deployed';
    }
  | { status: 'unknown'; reason: string };

export const ISSUER_CAVEAT =
  'The asset issuer can still restrict receiving. Keo cannot guarantee that a payout will arrive.';

export function decideReceiving(
  evidence: ReceivingEvidence | undefined,
  amountBase: bigint,
  _at: CheckPoint,
): ReceivingDecision {
  if (!evidence) return { status: 'unknown', reason: 'no check has been made' };
  switch (evidence.kind) {
    case 'unavailable':
      return { status: 'unknown', reason: evidence.reason };
    case 'smart-account':
      return evidence.deployed
        ? { status: 'eligible', caveat: ISSUER_CAVEAT } // no trustline needed
        : { status: 'ineligible', reason: 'not-deployed' };
    case 'classic': {
      const t = evidence.trustline;
      if (!t) return { status: 'ineligible', reason: 'no-trustline' };
      if (!t.authorized) return { status: 'ineligible', reason: 'not-authorized' };
      if (t.limit !== undefined && t.balance !== undefined && t.limit - t.balance < amountBase)
        return { status: 'ineligible', reason: 'limit-too-low' };
      return { status: 'eligible', caveat: ISSUER_CAVEAT };
    }
  }
}
