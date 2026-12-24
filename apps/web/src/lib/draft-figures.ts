import type { Converted } from './draft';

/** What the server answers about a draft's money (D73). No exchange rate is included. */
export interface DraftFigures {
  /** The stored snapshot used and its date; null when nothing had to be converted. */
  rate: { id: string; asOf: string } | null;
  /** Test USDC in base units, or null when nothing was asked or an entry has an error. */
  amountBase: string | null;
  goalBase: string | null;
  errors: { amount?: string; goal?: string };
  /** When asked to switch currency: the proposed entries, or why there is none. */
  converted: Converted | null;
}

/** What the organizer saw when they pressed the button. The server locks nothing else. */
export interface ConfirmedFigures {
  amountBase: string | null;
  goalBase: string | null;
}
