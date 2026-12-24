// Plain-language WhatsApp summary (K16, D70). Figures come from the same Accounting as the dashboard.
// Minimum and Flexible summaries never contain names or individual amounts. Because the total IS one
// person's amount while only one person has paid, it is held back until a second person contributes.
// Fixed summaries name joined members who still owe (names only, no amounts).
import type { Accounting } from './accounting';
import { assetLabel, formatDecimal, groupDigits, type Asset } from './money';
import { formatMinor, displayMinorFromBase, type RateSnapshot } from './currency';
import { RATE_PROVIDER } from './rates';

export interface SummaryInput {
  title: string;
  accounting: Accounting;
  asset: Asset;
  /** For the estimate beside the total. Null leaves the estimate out. */
  rate: RateSnapshot | null;
  /** The day of a provider's rate, as the page shows it. The demo rate has none. */
  rateDay?: string | null;
  recipientName: string | null;
  /** The closing date as the page shows it, with its time zone. */
  closes: string;
  closed: boolean;
  /** When the network last agreed with these records, as the page shows it. */
  checked: string;
  /** That check is no longer recent, or a later one could not finish. */
  stale: boolean;
}

const MAX_NAMES = 20;

/**
 * A count against the number the organizer expected. The expected number is a guess, never a limit,
 * so more people than expected is said in words: "3 of 2" reads as a mistake (F01).
 */
export const countOfExpected = (n: number, expected: number): string =>
  n > expected ? `${n}, ${n - expected} more than expected` : `${n} of ${expected}`;

/** The same as one phrase: "2 of 4 contributed", "3 contributed, 1 more than expected". */
export const contributedText = (n: number, expected: number): string =>
  n > expected
    ? `${n} contributed, ${n - expected} more than expected`
    : `${n} of ${expected} contributed`;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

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
  const money = (base: bigint) =>
    `${groupDigits(formatDecimal(base, i.asset.decimals, 2))} ${assetLabel(i.asset)}`;
  const over = a.contributorCount - a.expectedMembers;
  const people = [
    a.collectedBase === 0n
      ? `${i.closed ? 'Nobody contributed.' : 'No contributions yet.'} ${plural(a.expectedMembers, 'member', 'members')} expected.`
      : `${plural(a.contributorCount, 'member has', 'members have')} contributed${i.closed ? '' : ' so far'}, ${
          over > 0 ? `${over} more than expected` : `out of ${a.expectedMembers} expected`
        }.`,
  ];
  if (a.meetingRuleCount !== null && a.collectedBase > 0n)
    people.push(
      `${plural(a.meetingRuleCount, 'member has', 'members have')} ${a.type === 'fixed' ? 'paid in full' : 'reached the minimum'}.`,
    );
  if (a.type === 'fixed') {
    if (a.statusCounts.partial > 0)
      people.push(`${plural(a.statusCounts.partial, 'member has', 'members have')} paid part.`);
    const owing = a.members.filter((m) => m.status === 'awaiting' || m.status === 'partial');
    if (owing.length && !i.closed) {
      const more = owing.length - MAX_NAMES;
      people.push(
        `Joined and still to pay: ${owing
          .slice(0, MAX_NAMES)
          .map((m) => plain(m.name, 'a member'))
          .join(', ')}${more > 0 ? ` and ${more} more` : ''}.`,
      );
    }
  }

  const figures: string[] = [];
  if (totalNamesOnePayer(a))
    figures.push(
      'The total is not shown while only one member has contributed, to keep that amount private.',
    );
  else {
    const { rate } = i;
    const est =
      rate &&
      `about ${formatMinor(displayMinorFromBase(a.collectedBase, rate, i.asset.decimals), rate.currency)}`;
    const note = rate?.source === 'demo' ? ' at a demo rate' : ', an estimate';
    figures.push(`Total collected: ${money(a.collectedBase)}${est ? ` (${est}${note})` : ''}.`);
    // The source by name only: this message never carries a link (D70).
    if (rate?.source === 'live' && i.rateDay)
      figures.push(`Estimate: rate of ${i.rateDay} (WAT). ${RATE_PROVIDER.attribution}.`);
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
