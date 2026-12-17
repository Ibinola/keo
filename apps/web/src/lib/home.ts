// View model for the public homepage and How it works. Built on the server from the synthetic
// wedding fixture (weddingDemo) and the shared status rules; plain strings so it can be passed to
// client components. Nothing here is a real collection or payment.
import type { CollectionType, DisplayCurrency } from '@keo/shared';
import { weddingDemo, type Estimates } from './demo';
import { memberStatusView, type Tone } from './present';

export interface HomeData {
  title: string;
  organizer: string;
  recipient: string;
  collected: { exact: string; estimates: Estimates };
  minimum: { exact: string; estimates: Estimates };
  baseline: Estimates;
  expected: number;
  meeting: number;
  contributors: number;
  payments: number;
  ruleCompletionBps: number;
  ruleCompletion: string;
  participationBps: number;
  participation: string;
  closes: string;
  recent: { id: string; name: string; amount: string; estimates: Estimates }[];
  /** The group-chat people and anyone still outstanding, as the organizer would see them. */
  tracked: { name: string; status: string; tone: Tone; estimate: string; payments: number }[];
  types: Record<CollectionType, TypeExplainer>;
}

export interface TypeExplainer {
  name: string;
  rule: string;
  ask: string;
  expected: string;
  statuses: { label: string; tone: Tone }[];
  arrival: string;
}

const CHAT_PEOPLE = ['Dorcas', 'Benard', 'Assad', 'Yusuf'];

export function homeData(currency: DisplayCurrency = 'NGN'): HomeData {
  const d = weddingDemo();
  const org = d.roles.organizer;
  const members = org.members ?? [];
  const tracked = members
    .filter((m) => CHAT_PEOPLE.includes(m.name) || m.statusKey !== 'complete')
    .map((m) => ({
      name: m.name,
      status: m.status,
      tone: m.tone,
      estimate: m.payments === 0 ? '–' : m.paidEstimates[currency],
      payments: m.payments,
    }));

  const min = d.minimumEstimates[currency];
  const statuses = (type: CollectionType, keys: Parameters<typeof memberStatusView>[1][]) =>
    keys.map((k) => memberStatusView(type, k));

  return {
    title: d.title,
    organizer: d.organizer,
    recipient: d.recipient,
    collected: { exact: org.collected, estimates: org.collectedEstimates },
    minimum: { exact: d.minimum, estimates: d.minimumEstimates },
    baseline: d.baselineEstimates,
    expected: d.expected,
    meeting: d.meeting,
    contributors: d.contributors,
    payments: d.payments,
    ruleCompletionBps: d.ruleCompletionBps,
    ruleCompletion: d.ruleCompletion,
    participationBps: d.participationBps,
    participation: d.participation,
    closes: d.closes,
    recent: d.recent.map(({ id, name, amount, estimates }) => ({ id, name, amount, estimates })),
    tracked,
    types: {
      fixed: {
        name: 'Fixed',
        rule: 'Everyone is asked to contribute a specific amount.',
        ask: `Contribute ${min}`,
        expected: `${d.expected} people × ${min} = ${d.baselineEstimates[currency]} expected`,
        statuses: statuses('fixed', ['awaiting', 'partial', 'complete', 'excessive']),
        arrival: 'Good for dues, shared bills and group gifts where everyone pays the same.',
      },
      minimum: {
        name: 'Minimum contribution',
        rule: 'Set a minimum and let people give more.',
        ask: `Contribute ${min} or more`,
        expected: `Expected if everyone gives the minimum: ${d.baselineEstimates[currency]}`,
        statuses: statuses('minimum', ['awaiting', 'below-minimum', 'complete']),
        arrival: 'Good for weddings and celebrations. The wedding demo uses this type.',
      },
      flexible: {
        name: 'Flexible',
        rule: 'Everyone chooses what they would like to contribute.',
        ask: 'Contribute any amount',
        expected: 'No expected total: Keo shows the amount raised and how many people gave.',
        statuses: statuses('flexible', ['awaiting', 'contributed']),
        arrival: 'Good for family support, medical needs and community appeals.',
      },
    },
  };
}
