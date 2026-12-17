// SYNTHETIC demo view model for the design preview. Every figure is computed from the approved
// wedding fixture by @keo/shared (computeAccounting, projectCollection, viewInCurrency); nothing
// here is a real transaction or a hardcoded total. Output is plain strings so it can cross into
// client components.
import {
  CIRCLE_TESTNET_USDC,
  computeAccounting,
  keotestAsset,
  projectCollection,
  WEDDING_CAPTURED_AT,
  WEDDING_MEMBERS,
  WEDDING_PAYMENTS,
  WEDDING_POT,
  WEDDING_TERMS,
  weddingTransfers,
  type DisplayCurrency,
  type MemberAccount,
  type MemberStatus,
  type Role,
} from '@keo/shared';
import {
  estimatesFor,
  formatBps,
  memberStatusView,
  settlementText,
  TYPE_COPY,
  type Tone,
} from './present';
import { DEMO_CONTRIBUTOR } from './viewers';

export { DEMO_CONTRIBUTOR, ROLE_VIEWER } from './viewers';

/** The only contribution link that resolves until collections can be created: /c/demo-wedding. */
export const DEMO_LINK_CODE = 'demo-wedding';

export const DEMO_LABEL = 'Synthetic demonstration data. No real payments.';

/** Placeholder identity so the KEOTEST label can be shown; it is not a deployed asset. */
export const KEOTEST_PREVIEW_ASSET = keotestAsset('NOT-DEPLOYED-ISSUER', 'NOT-DEPLOYED-CONTRACT');

export type Estimates = Record<DisplayCurrency, string>;

export interface MemberRow {
  number: string;
  name: string;
  statusKey: MemberStatus;
  status: string;
  tone: Tone;
  payments: number;
  paid: string;
  paidEstimates: Estimates;
}

export interface RoleView {
  role: Role;
  roleLabel: string;
  collected: string;
  collectedEstimates: Estimates;
  released: string;
  releasedEstimates: Estimates;
  held: string;
  heldEstimates: Estimates;
  payments: number;
  /** Absent for the public view, which sees totals only. */
  participants?: {
    registered: number;
    contributors: number;
    meeting: number | null;
  };
  /** Organizer only. */
  members?: MemberRow[];
  /** Contributor only: their own payments. */
  own?: MemberRow | null;
}

export interface DemoCollection {
  title: string;
  organizer: string;
  recipient: string;
  type: string;
  typeRule: string;
  closes: string;
  minimum: string;
  minimumEstimates: Estimates;
  baseline: string;
  baselineEstimates: Estimates;
  expected: number;
  registered: number;
  contributors: number;
  meeting: number;
  belowMinimum: number;
  awaiting: number;
  payments: number;
  ruleCompletion: string;
  ruleCompletionBps: number;
  participation: string;
  participationBps: number;
  memberNames: string[];
  recent: { id: string; name: string; amount: string; estimate: string; estimates: Estimates }[];
  /** Yusuf's second payment, for the receipt specimen. */
  receipt: { name: string; amount: string; estimate: string };
  roles: Record<Role, RoleView>;
  viewerMember: string;
}

const asset = CIRCLE_TESTNET_USDC;
const est = (base: bigint) => estimatesFor(base, asset, WEDDING_CAPTURED_AT);
const DAY = 86_400_000;

const ROLE_LABEL: Record<Role, string> = {
  organizer: 'Organizer (Dorcas)',
  contributor: `Contributor (${DEMO_CONTRIBUTOR})`,
  recipient: 'Recipient (Nafiu)',
  public: 'Visitor (not signed in)',
};

function memberRow(m: MemberAccount): MemberRow {
  const s = memberStatusView(WEDDING_TERMS.type, m.status);
  return {
    number: m.memberNumber,
    name: m.name,
    statusKey: m.status,
    status: s.label,
    tone: s.tone,
    payments: m.payments,
    paid: settlementText(m.paidBase, asset),
    paidEstimates: est(m.paidBase),
  };
}

export function weddingDemo(): DemoCollection {
  const acc = computeAccounting({
    terms: WEDDING_TERMS,
    pot: WEDDING_POT,
    members: WEDDING_MEMBERS,
    transfers: weddingTransfers(),
  });
  if (WEDDING_TERMS.amountBase === null || acc.baselineBase === null)
    throw new Error('wedding fixture must be a Minimum collection');
  const viewerMember = WEDDING_MEMBERS.find((m) => m.name === DEMO_CONTRIBUTOR)!.memberNumber;

  const roles = {} as Record<Role, RoleView>;
  for (const role of ['organizer', 'contributor', 'recipient', 'public'] as const) {
    const v = projectCollection(role, acc, viewerMember);
    const view: RoleView = {
      role,
      roleLabel: ROLE_LABEL[role],
      collected: settlementText(v.aggregate.collectedBase, asset),
      collectedEstimates: est(v.aggregate.collectedBase),
      released: settlementText(v.aggregate.releasedBase, asset),
      releasedEstimates: est(v.aggregate.releasedBase),
      held: settlementText(v.aggregate.heldBase, asset),
      heldEstimates: est(v.aggregate.heldBase),
      payments: v.aggregate.transactionCount,
    };
    if (v.role !== 'public')
      view.participants = {
        registered: v.aggregate.registeredMembers,
        contributors: v.aggregate.contributorCount,
        meeting: v.aggregate.meetingRuleCount,
      };
    if (v.role === 'organizer') view.members = v.accounting.members.map(memberRow);
    if (v.role === 'contributor') view.own = v.own ? memberRow(v.own) : null;
    roles[role] = view;
  }

  const byNumber = new Map(WEDDING_MEMBERS.map((m) => [m.memberNumber, m.name]));
  const recent = WEDDING_PAYMENTS.slice(-5)
    .reverse()
    .map((p) => ({
      id: p.eventId,
      name: byNumber.get(p.memberNumber) ?? 'Unknown member',
      amount: settlementText(p.amountBase, asset),
      estimate: est(p.amountBase).NGN,
      estimates: est(p.amountBase),
    }));

  const yusufLast = WEDDING_PAYMENTS.filter((p) => p.memberNumber === viewerMember).at(-1)!;
  const receipt = {
    name: 'Yusuf',
    amount: settlementText(yusufLast.amountBase, asset),
    estimate: est(yusufLast.amountBase).NGN,
  };

  const closes = new Date(Date.parse(WEDDING_CAPTURED_AT) + 14 * DAY).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

  return {
    title: "Nafiu's Wedding",
    organizer: 'Dorcas',
    recipient: 'Nafiu',
    type: TYPE_COPY[WEDDING_TERMS.type].name,
    typeRule: TYPE_COPY[WEDDING_TERMS.type].rule,
    closes,
    minimum: settlementText(WEDDING_TERMS.amountBase, asset),
    minimumEstimates: est(WEDDING_TERMS.amountBase),
    baseline: settlementText(acc.baselineBase, asset),
    baselineEstimates: est(acc.baselineBase),
    expected: acc.expectedMembers,
    registered: acc.registeredMembers,
    contributors: acc.contributorCount,
    meeting: acc.meetingRuleCount ?? 0,
    belowMinimum: acc.statusCounts['below-minimum'],
    awaiting: acc.statusCounts.awaiting,
    payments: acc.transactionCount,
    ruleCompletion: formatBps(acc.ruleCompletionBps ?? 0),
    ruleCompletionBps: acc.ruleCompletionBps ?? 0,
    participation: formatBps(acc.participationBps),
    participationBps: acc.participationBps,
    memberNames: WEDDING_MEMBERS.map((m) => m.name),
    recent,
    receipt,
    roles,
    viewerMember,
  };
}
