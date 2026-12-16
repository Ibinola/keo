// Access policy (deny by default). Roles are derived on the SERVER from stored facts, never from
// client-supplied claims. Authentication is not built yet: `userId` here must come from a verified
// session once it exists (Prompt on authentication).
import type { Accounting, MemberAccount } from './accounting';

export type Role = 'organizer' | 'recipient' | 'contributor' | 'public';

export interface RoleFacts {
  /** Verified user id, or null for an anonymous visitor. */
  userId: string | null;
  organizerId: string;
  recipientId: string;
  /** User ids of registered members. */
  memberUserIds: readonly string[];
}

/** Organizer wins (also covers self-collections), then recipient, then contributor. */
export function resolveRole(f: RoleFacts): Role {
  if (!f.userId) return 'public';
  if (f.userId === f.organizerId) return 'organizer';
  if (f.userId === f.recipientId) return 'recipient';
  return f.memberUserIds.includes(f.userId) ? 'contributor' : 'public';
}

export type Action =
  | 'collection.manage'
  | 'members.view_all_amounts'
  | 'payments.view_own'
  | 'unassigned.view'
  | 'payout.view'
  | 'aggregate.view'
  | 'summary.generate';

const MATRIX: Record<Role, readonly Action[]> = {
  organizer: [
    'collection.manage',
    'members.view_all_amounts',
    'payments.view_own',
    'unassigned.view',
    'payout.view',
    'aggregate.view',
    'summary.generate',
  ],
  recipient: ['payout.view', 'aggregate.view', 'summary.generate'],
  contributor: ['payments.view_own', 'payout.view', 'aggregate.view', 'summary.generate'],
  public: ['aggregate.view'],
};

export const can = (role: Role, action: Action): boolean => MATRIX[role].includes(action);

export interface AggregateView {
  type: Accounting['type'];
  collectedBase: bigint;
  releasedBase: bigint;
  heldBase: bigint;
  transactionCount: number;
}
export interface ParticipantAggregate extends AggregateView {
  registeredMembers: number;
  contributorCount: number;
  meetingRuleCount: number | null;
}

export type CollectionView =
  | { role: 'public'; aggregate: AggregateView }
  | { role: 'recipient'; aggregate: ParticipantAggregate }
  | { role: 'contributor'; aggregate: ParticipantAggregate; own: MemberAccount | null }
  | {
      role: 'organizer';
      aggregate: ParticipantAggregate;
      accounting: Accounting; // member amounts, unassigned, unknown members, foreign assets
    };

/** The only way role-specific data leaves the server: each role gets exactly its projection. */
export function projectCollection(
  role: Role,
  acc: Accounting,
  viewerMemberNumber: string | null,
): CollectionView {
  const base: AggregateView = {
    type: acc.type,
    collectedBase: acc.collectedBase,
    releasedBase: acc.releasedBase,
    heldBase: acc.heldBase,
    transactionCount: acc.transactionCount,
  };
  const participants: ParticipantAggregate = {
    ...base,
    registeredMembers: acc.registeredMembers,
    contributorCount: acc.contributorCount,
    meetingRuleCount: acc.meetingRuleCount,
  };
  switch (role) {
    case 'organizer':
      return { role, aggregate: participants, accounting: acc };
    case 'recipient':
      return { role, aggregate: participants };
    case 'contributor':
      return {
        role,
        aggregate: participants,
        own: acc.members.find((m) => m.memberNumber === viewerMemberNumber) ?? null,
      };
    default:
      return { role: 'public', aggregate: base };
  }
}
