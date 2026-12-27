// Plain-language WhatsApp summary (K16, D70). Figures come from the same Accounting as the dashboard.
// Minimum and Flexible summaries never contain names or individual amounts. Because the total IS one
// person's amount while only one person has paid, it is held back until a second person contributes.
// How many joined is left out of those two: next to the contributors it would point at whoever gave
// nothing (D78). The expected number is its own line, never "n of expected".
// Fixed summaries name joined members who still owe (names only, no amounts), except while payments
// through Keo are paused (F15): nobody is chased for a payment they cannot make.
// Test USDC only: no local currency estimate, and no link (D70, D73).
import type { Accounting } from './accounting';
import { expectedText } from './contributors';
import { assetLabel, formatDecimal, groupDigits, type Asset } from './money';

export interface SummaryInput {
  title: string;
  accounting: Accounting;
  asset: Asset;
  recipientName: string | null;
  /** The closing date as the page shows it, with its time zone. */
  closes: string;
  closed: boolean;
  /** The organizer paused new payments through Keo. Says nothing once closed: closed wins. */
  paused: boolean;
  /** When the network last agreed with these records, as the page shows it. */
  checked: string;
  /** That check is no longer recent, or a later one could not finish. */
  stale: boolean;
}

const MAX_NAMES = 20;

const have = (n: number) => `${n} ${n === 1 ? 'person has' : 'people have'}`;

/**
 * Titles and names are typed by people. They stay on one line, cannot switch on WhatsApp formatting,
 * and cannot carry a link, a Stellar address, a hash, an id or a long code into the group.
 */
const plain = (s: string, empty: string): string =>
  s
    .replace(/[\w-]{32,}/g, '[removed]')
    .replace(/[*_~`]/g, '')
    .replace(/[\s\p{Cc}\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]+/gu, ' ')
    .replace(/\b(?:https?:\/\/|www\.)\S+|(?:[\p{L}\p{N}-]+\.)+[\p{L}]{2,}\S*/giu, '[removed]')
    .replace(/[\w-]{32,}/g, '[removed]')
    .trim() || empty;

/** The total would give away what one person paid. */
export const totalNamesOnePayer = (a: Pick<Accounting, 'type' | 'contributorCount'>): boolean =>
  a.type !== 'fixed' && a.contributorCount === 1;

export function whatsappSummary(i: SummaryInput): string {
  const a = i.accounting;
  const paused = i.paused && !i.closed;
  const money = (base: bigint) =>
    `${groupDigits(formatDecimal(base, i.asset.decimals, 2))} ${assetLabel(i.asset)}`;
  const people = [
    a.collectedBase === 0n
      ? i.closed
        ? 'Nobody contributed.'
        : 'No contributions yet.'
      : `${have(a.contributorCount)} contributed${i.closed ? '' : ' so far'}.`,
  ];
  if (a.meetingRuleCount !== null && a.collectedBase > 0n)
    people.push(
      `${have(a.meetingRuleCount)} ${a.type === 'fixed' ? 'paid in full' : 'reached the minimum'}.`,
    );
  if (a.type === 'fixed') {
    if (a.statusCounts.partial > 0) people.push(`${have(a.statusCounts.partial)} paid part.`);
    const owing = a.members.filter((m) => m.status === 'awaiting' || m.status === 'partial');
    if (owing.length && !i.closed && !paused) {
      const more = owing.length - MAX_NAMES;
      people.push(
        `Joined and still to pay: ${owing
          .slice(0, MAX_NAMES)
          .map((m) => plain(m.name, 'someone'))
          .join(', ')}${more > 0 ? ` and ${more} more` : ''}.`,
      );
    }
  }
  people.push(`${expectedText(a.expectedMembers)}.`);

  if (paused) people.push('Contributions through Keo are paused for now. People can still join.');

  const figures: string[] = [];
  if (totalNamesOnePayer(a))
    figures.push(
      'The total is not shown while only one person has contributed, to keep that amount private.',
    );
  else {
    figures.push(`Total collected: ${money(a.collectedBase)}.`);
    if (a.releasedBase > 0n)
      figures.push(
        `Already sent to ${plain(i.recipientName ?? '', 'the recipient')}: ${money(a.releasedBase)}.`,
      );
  }
  if (a.goalBase !== null && a.goalBase > 0n)
    figures.push(`Goal: ${money(a.goalBase)} (a target, not a requirement).`);

  return [
    `*${plain(i.title, 'Collection')}*`,
    ...people,
    '',
    ...figures,
    '',
    `${i.closed ? 'Collection closed' : 'Collection closes'}: ${i.closes}.`,
    `Last checked: ${i.checked}.${i.stale ? ' Newer payments may be missing.' : ''}`,
    'Keo test version: this is test money with no real value.',
  ].join('\n');
}
