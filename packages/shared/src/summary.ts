// Plain-language WhatsApp summary (K16). Figures come from the same Accounting as the dashboard.
// Minimum and Flexible summaries never contain individual amounts or individual statuses.
// Fixed summaries name members who still owe (names only, no amounts).
import type { Accounting } from './accounting';
import { assetLabel, formatDecimal, groupDigits, type Asset } from './money';
import { formatMinor, displayMinorFromBase, type RateSnapshot } from './currency';

export interface SummaryInput {
  title: string;
  accounting: Accounting;
  asset: Asset;
  /** Unix seconds. */
  deadline: number;
  rate: RateSnapshot;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const utcDate = (unix: number) => new Date(unix * 1000).toISOString().slice(0, 10);

export function whatsappSummary(i: SummaryInput): string {
  const a = i.accounting;
  const total = groupDigits(formatDecimal(a.collectedBase, i.asset.decimals, 2));
  const est = formatMinor(
    displayMinorFromBase(a.collectedBase, i.rate, i.asset.decimals),
    i.rate.currency,
  );
  const lines = [
    `*${i.title}*`,
    `${plural(a.contributorCount, 'member has', 'members have')} contributed so far, out of ${a.expectedMembers}.`,
  ];
  if (a.type === 'minimum' && a.meetingRuleCount !== null)
    lines.push(`${plural(a.meetingRuleCount, 'member has', 'members have')} reached the minimum.`);
  if (a.type === 'fixed') {
    const owing = a.members.filter((m) => m.status === 'awaiting' || m.status === 'partial');
    if (a.meetingRuleCount !== null)
      lines.push(`${plural(a.meetingRuleCount, 'member has', 'members have')} paid in full.`);
    if (owing.length) lines.push(`Still to pay: ${owing.map((m) => m.name).join(', ')}.`);
  }
  lines.push(
    `Total collected: ${total} ${assetLabel(i.asset)} (about ${est}, an estimate).`,
    `Collection closes: ${utcDate(i.deadline)}.`,
  );
  if (a.goalBase !== null && a.goalBase > 0n)
    lines.push(
      `Goal: ${groupDigits(formatDecimal(a.goalBase, i.asset.decimals, 2))} ${assetLabel(i.asset)} (a target, not a requirement).`,
    );
  return lines.join('\n');
}
