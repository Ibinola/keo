// Collection lifecycle (D04, D23, D32, D34). Chain-confirmed events drive authoritative
// transitions; submissions that are pending, failed or uncertain never advance state on their own.
import { KeoError } from './errors';

export type CollectionState =
  | 'draft'
  | 'invitation_pending' // invitation sent, recipient has not acted
  | 'acceptance_pending' // accept submitted, not yet confirmed on-chain
  | 'accepted' // accept confirmed on-chain
  | 'revocation_pending' // revoke submitted; the acceptance is STILL live until confirmed (D34)
  | 'revoked' // revoke confirmed and is_accepted reads false
  | 'approval_expired' // the offer's acceptance validity passed unused
  | 'activation_pending' // create submitted, not yet confirmed
  | 'active' // factory.create confirmed: pot exists, terms and recipient immutable
  | 'abandoned'; // given up before activation

export type CollectionEvent =
  | { type: 'send_invitation' }
  | { type: 'submit_acceptance' }
  | { type: 'acceptance_confirmed' }
  | { type: 'acceptance_failed' } // provably not included
  | { type: 'submit_revocation' }
  | { type: 'revocation_confirmed' }
  | { type: 'revocation_failed' } // provably not included: acceptance stays live
  | { type: 'approval_expired' }
  | { type: 'submit_activation' }
  | { type: 'activation_confirmed' }
  | { type: 'activation_failed' } // provably not included
  | { type: 'abandon' };

export interface TransitionContext {
  /** D32: organizer and recipient are the same account. */
  selfCollection: boolean;
}

type Table = Partial<Record<CollectionEvent['type'], CollectionState>>;

const TABLE: Record<CollectionState, Table> = {
  draft: {
    send_invitation: 'invitation_pending',
    submit_acceptance: 'acceptance_pending', // self-collection only, checked below
    abandon: 'abandoned',
  },
  invitation_pending: {
    submit_acceptance: 'acceptance_pending',
    approval_expired: 'approval_expired',
    abandon: 'abandoned',
  },
  acceptance_pending: {
    acceptance_confirmed: 'accepted',
    acceptance_failed: 'invitation_pending',
    approval_expired: 'approval_expired',
  },
  accepted: {
    submit_revocation: 'revocation_pending',
    submit_activation: 'activation_pending',
    approval_expired: 'approval_expired',
    abandon: 'abandoned',
  },
  revocation_pending: {
    revocation_confirmed: 'revoked',
    revocation_failed: 'accepted',
    submit_activation: 'activation_pending', // a live acceptance can still be consumed (D34)
  },
  revoked: { send_invitation: 'invitation_pending', abandon: 'abandoned' },
  approval_expired: {
    submit_acceptance: 'acceptance_pending',
    send_invitation: 'invitation_pending',
    abandon: 'abandoned',
  },
  activation_pending: {
    activation_confirmed: 'active',
    activation_failed: 'accepted',
    approval_expired: 'approval_expired',
  },
  active: {}, // terminal for terms; contributions and releases continue (see ReleaseRecord)
  abandoned: {},
};

export function transition(
  state: CollectionState,
  event: CollectionEvent,
  ctx: TransitionContext,
): CollectionState {
  let next = TABLE[state][event.type];
  if (!next) throw new KeoError('INVALID_TRANSITION', `${state} + ${event.type}`);
  if (ctx.selfCollection) {
    // Self-collection (D32): no independent invitation, but the on-chain acceptance is mandatory.
    if (event.type === 'send_invitation')
      throw new KeoError('INVALID_TRANSITION', 'a self-collection needs no invitation');
    if (next === 'invitation_pending') next = 'draft';
  } else if (
    (state === 'draft' || state === 'approval_expired') &&
    event.type === 'submit_acceptance'
  ) {
    throw new KeoError('INVALID_TRANSITION', 'the recipient must be invited first');
  }
  return next;
}

/** D34: until revoke is confirmed on-chain, the acceptance is treated as live. */
export const isAcceptanceLive = (s: CollectionState): boolean =>
  s === 'accepted' || s === 'revocation_pending' || s === 'activation_pending' || s === 'active';

/** Terms and recipient may change only while nothing has been sent or signed. */
export const areTermsEditable = (s: CollectionState): boolean => s === 'draft';

export function assertTermsEditable(s: CollectionState): void {
  if (!areTermsEditable(s))
    throw new KeoError(isAcceptanceLive(s) ? 'TERMS_LOCKED' : 'INVALID_TRANSITION', s);
}
export function assertRecipientEditable(s: CollectionState): void {
  if (s === 'active') throw new KeoError('RECIPIENT_LOCKED');
  assertTermsEditable(s);
}

/** Contributions are accepted only into a registered, active pot. Late funds stay possible forever. */
export const acceptsContributions = (s: CollectionState): boolean => s === 'active';

/** Operations are distinguished so a timeout is never shown as failure. */
export type OperationStatus = 'pending' | 'confirmed' | 'failed' | 'uncertain';

/**
 * A release is history, not a collection state: a positive release does not close the collection,
 * and late contributions can lead to further releases.
 */
export interface ReleaseRecord {
  id: string;
  status: OperationStatus;
  amountBase: bigint | null;
  txHash: string | null;
}

export const confirmedPayouts = (rs: readonly ReleaseRecord[]): ReleaseRecord[] =>
  rs.filter((r) => r.status === 'confirmed' && r.amountBase !== null && r.amountBase > 0n);

export type PayoutStatus = 'none' | 'pending' | 'uncertain' | 'paid';
export function payoutStatus(rs: readonly ReleaseRecord[]): PayoutStatus {
  if (rs.some((r) => r.status === 'uncertain')) return 'uncertain';
  if (rs.some((r) => r.status === 'pending')) return 'pending';
  return confirmedPayouts(rs).length > 0 ? 'paid' : 'none';
}
