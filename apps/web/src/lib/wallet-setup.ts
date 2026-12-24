// What the wallet card says and does before a wallet exists. Pure rules and words, shared with the
// server's answer type, so timing and wording are tested without a browser.

export type AffordabilityState =
  | 'affordable'
  | 'too-expensive'
  | 'unavailable'
  | 'paused'
  | 'not-configured'
  /** The wallet exists, is being confirmed, or cannot be created: there is nothing to price. */
  | 'not-needed';

export interface WalletAffordability {
  state: AffordabilityState;
  feeStroops: string | null;
  capStroops: string;
  checkedAt: string;
}

/** Coming back to the page, or tapping Set up, reads the network again after this long. */
export const STALE_MS = 5 * 60_000;
/** A failed reading is worth repeating sooner. */
const STALE_FAILED_MS = 60_000;
/** A tap on Check again sooner than this would only repeat the server's last answer. */
const COOLDOWN_MS = 60_000;
const COOLDOWN_FAILED_MS = 15_000;

type Seen = { state: AffordabilityState; at: number } | null;
const older = (s: Seen, now: number, ok: number, failed: number) =>
  // A clock that moved backwards must not freeze the answer.
  !s || now < s.at || now - s.at >= (s.state === 'unavailable' ? failed : ok);

/** `at` is this device's own time when the answer arrived, so a wrong clock changes nothing. */
export const isStale = (s: Seen, now: number) => older(s, now, STALE_MS, STALE_FAILED_MS);
export const mayCheckAgain = (s: Seen, now: number) =>
  older(s, now, COOLDOWN_MS, COOLDOWN_FAILED_MS);

/** Stroops to test XLM for display, rounded to three places. Integer arithmetic only. */
export function xlm(stroops: string): string {
  const v = (BigInt(stroops) + 5_000n) / 10_000n;
  const frac = String(v % 1000n)
    .padStart(3, '0')
    .replace(/0+$/, '');
  return `${v / 1000n}${frac ? `.${frac}` : ''}`;
}

const NO_NOTICE = 'Keo cannot notify you when this changes, so check back here.';

export const SETUP_COPY: Partial<Record<AffordabilityState, { title: string; text: string }>> = {
  'too-expensive': {
    title: 'The test network is too expensive right now',
    text: `Setting up a wallet costs more than Keo will pay at the moment. Nothing was sent and you are not charged. ${NO_NOTICE}`,
  },
  unavailable: {
    title: 'Keo cannot check the test network right now',
    text: 'So Keo does not know the current cost of setting up a wallet. Nothing was sent. Check again in a minute.',
  },
  'not-configured': {
    title: 'Wallets are not available on this server',
    text: 'This Keo server is not connected to the Stellar test network. Nothing was sent.',
  },
  paused: {
    title: 'Wallet setup is paused',
    text: `Keo has paused new network steps for now. Nothing was sent. ${NO_NOTICE}`,
  },
};
