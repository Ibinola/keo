// Who has done what in a collection, said as separate facts (D78). Presentation only: every count
// comes from computeAccounting and nothing here changes one.
//
// The number the organizer expected is a guess that limits nobody (D03). It is never written as
// "20 of 20", because that reads as if everyone had paid while somebody who joined still owes.
import type { Accounting, CollectionType } from './accounting';

export interface ContributorFacts {
  type: CollectionType;
  /** The organizer's estimate. More people can always join. */
  expected: number;
  /** People who joined, whether or not they have paid. */
  joined: number;
  /** People with at least one counted payment, however small. */
  contributed: number;
  /** People who did what was asked: the full amount, or the minimum. Null for Flexible. */
  completed: number | null;
}

/** The facts of an accounting, or of the part of it a role may see. */
export const contributorFacts = (
  a: Pick<
    Accounting,
    'type' | 'expectedMembers' | 'registeredMembers' | 'contributorCount' | 'meetingRuleCount'
  >,
): ContributorFacts => ({
  type: a.type,
  expected: a.expectedMembers,
  joined: a.registeredMembers,
  contributed: a.contributorCount,
  completed: a.meetingRuleCount,
});

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "20 people contributed" */
export const contributedText = (n: number): string => `${count(n, 'person', 'people')} contributed`;

/** "20 contributors expected" */
export const expectedText = (n: number): string =>
  `${count(n, 'contributor', 'contributors')} expected`;

/**
 * Joined, but not yet done with what was asked: part payments and people who paid nothing. Null for
 * Flexible, where nothing is asked and so nobody owes. For the organizer only.
 */
export const notCompleted = (f: ContributorFacts): number | null =>
  f.completed === null ? null : Math.max(0, f.joined - f.completed);

/**
 * How full the one people bar is, in basis points: those who did what was asked (or gave anything,
 * for Flexible) out of everyone who joined, or everyone expected if that is more. So it is full only
 * when nobody who joined is left.
 */
export const progressTarget = (f: ContributorFacts): number => Math.max(f.expected, f.joined);

export function progressBps(f: ContributorFacts): number {
  const everyone = progressTarget(f);
  if (!everyone) return 0;
  return Math.min(10_000, Math.trunc(((f.completed ?? f.contributed) * 10_000) / everyone));
}
