// Centralized structured errors. `code` is stable and machine-readable; `userMessage` is plain
// language safe to show to a customer. Never put secrets, SQL or stack details in either.

export const ERROR_CODES = {
  INVALID_AMOUNT: 'That amount is not valid. Use numbers only, with up to 7 decimal places.',
  AMOUNT_OUT_OF_RANGE: 'That amount is outside the allowed range.',
  AMOUNT_NEGATIVE: 'Amounts cannot be negative.',
  AMOUNT_PRECISION: 'That amount has too many decimal places.',
  UNSUPPORTED_CURRENCY: 'That currency is not supported.',
  ASSET_MISMATCH: 'That payment uses a different asset from this collection.',
  INVALID_RATE: 'The exchange rate is not valid.',
  CONTRIBUTION_TOO_LOW: 'That amount is below what this collection needs from you.',
  CONTRIBUTION_TOO_HIGH: 'That amount is more than you still owe for this collection.',
  INVALID_TERMS: 'The collection terms are not valid.',
  TERMS_MISMATCH: 'The stored terms do not match what was committed. They were not shown.',
  TERMS_LOCKED: 'These terms can no longer be changed.',
  INVALID_TRANSITION: 'That step is not possible at this stage of the collection.',
  RECIPIENT_LOCKED: 'The recipient cannot be changed once the collection is open.',
  INVITATION_EXPIRED: 'This invitation has expired. Ask the organizer for a new one.',
  INVITATION_INVALID: 'This invitation link is not valid.',
  DEADLINE_PASSED:
    'The closing date has passed, so this collection can no longer open. Nothing was sent or signed.',
  FORBIDDEN: 'You do not have access to that.',
  NOT_FOUND: 'We could not find that.',
  CONFLICT: 'That conflicts with something that already exists.',
  IDEMPOTENCY_CONFLICT: 'This request was already made with different details.',
  TRANSACTION_UNCERTAIN:
    'We are still confirming an earlier attempt. Please wait before trying again.',
  TRANSACTION_INVALID_HASH: 'The transaction reference is not valid.',
  TRANSACTION_STATE:
    'That request has already finished or was replaced. Check its status before starting again.',
  CURSOR_CONFLICT: 'Keo was updating these records at the same moment. Reload the page.',
  GRANT_REFUSED: 'Test USDC cannot be given to this wallet right now.',
  CONFIG_INVALID: 'The application is not configured correctly.',
  DB_RESET_REFUSED: 'Database reset is only allowed on an explicit local development database.',
  INTERNAL: 'Something went wrong on our side. Please try again.',
  INVALID_NAME: 'Enter a name of 1 to 60 characters, without < or >.',
  AUTH_REQUIRED: 'Please sign in to continue.',
  AUTH_FAILED: 'We could not confirm that passkey. Please try again.',
  AUTH_EXPIRED: 'That attempt took too long or was already used. Please start again.',
  CREDENTIAL_EXISTS: 'This passkey already belongs to a Keo account. Sign in with it instead.',
  RATE_LIMITED: 'Too many attempts. Please wait before trying again.',
  REQUEST_REFUSED: 'This request was refused. Reload the page and try again.',
  CHAIN_NOT_CONFIGURED:
    'This copy of Keo is not connected to the Stellar test network. Nothing was sent or signed.',
  CHAIN_UNAVAILABLE:
    'The Stellar test network could not be reached. Nothing new was sent. Please try again shortly.',
  POLICY_REJECTED: 'Keo will not pay the network fee for that action. Nothing was sent.',
  WALLET_REQUIRED: 'Set up your test network wallet first.',
  RECEIVING_UNAVAILABLE:
    'We could not confirm that the recipient’s wallet can receive the settlement asset. Nothing was sent.',
  APPROVAL_EXPIRED: 'That approval expired before it was used. Nothing was sent. Start again.',
  CHECK_CODE_INVALID: 'That check code does not match. Ask the recipient to read it to you again.',
  CHECK_CODE_LOCKED:
    'Too many wrong check codes. The recipient has to take back their acceptance before you can invite them again.',
  POT_UNVERIFIED:
    'We could not confirm this collection on the Stellar test network just now, so payments are on hold. Nothing was sent.',
  NOT_RECONCILED:
    'Payments are on hold until Keo has matched this collection’s balance with its records. Nothing was sent.',
  INSUFFICIENT_FUNDS:
    'Your wallet does not hold enough test USDC for that amount. Nothing was sent.',
  COLLECTION_CLOSED:
    'This collection’s closing date has passed, so Keo takes no new payments for it. Nothing was sent.',
  CONTRIBUTIONS_PAUSED:
    'The organizer has paused contributions, so Keo did not start a new payment. There is no need to try again now.',
  RELEASE_NOT_ALLOWED:
    'Before the closing date, only the organizer can send the money to the recipient. Nothing was sent.',
  PAUSED:
    'Keo has paused this test network action for now. Nothing was sent or signed. Please try again later.',
  CANCEL_ACCEPTED:
    'The recipient’s acceptance still counts on the test network, so this collection cannot be cancelled yet. It has to be taken back first, or run out by itself.',
  CANCEL_OPEN:
    'This collection has already opened, so it can no longer be cancelled. It closes on its closing date.',
  ARCHIVE_REFUSED:
    'This collection still has something to finish, so it stays in Active. Nothing was changed.',
  BALANCE_UNCONFIRMED:
    'We could not confirm on the test network that no money is left here, so this collection was not archived. Nothing was changed. Try again in a few minutes.',
  RATE_UNAVAILABLE:
    'Estimate unavailable. Keo could not get a recent exchange rate, so nothing was converted. What you typed is unchanged. Please try again shortly.',
  RATE_REVIEW:
    'Nothing was locked. The exchange rate behind these figures has to be looked at again. Check the test USDC amounts, then confirm once more. If they do not appear, reload the page.',
  NOTHING_TO_RELEASE:
    'There is no test USDC in this collection to send right now. Nothing was sent.',
} as const;

export type ErrorCode = keyof typeof ERROR_CODES;

const STATUS: Partial<Record<ErrorCode, number>> = {
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  IDEMPOTENCY_CONFLICT: 409,
  TRANSACTION_UNCERTAIN: 409,
  TRANSACTION_STATE: 409,
  INVALID_TRANSITION: 409,
  CANCEL_ACCEPTED: 409,
  CANCEL_OPEN: 409,
  ARCHIVE_REFUSED: 409,
  BALANCE_UNCONFIRMED: 409,
  TERMS_LOCKED: 409,
  RECIPIENT_LOCKED: 409,
  INVITATION_EXPIRED: 410,
  DEADLINE_PASSED: 409,
  CURSOR_CONFLICT: 409,
  GRANT_REFUSED: 409,
  CONFIG_INVALID: 500,
  INTERNAL: 500,
  AUTH_REQUIRED: 401,
  AUTH_FAILED: 401,
  AUTH_EXPIRED: 401,
  CREDENTIAL_EXISTS: 409,
  RATE_LIMITED: 429,
  REQUEST_REFUSED: 403,
  CHAIN_NOT_CONFIGURED: 503,
  PAUSED: 503,
  CHAIN_UNAVAILABLE: 503,
  POLICY_REJECTED: 422,
  WALLET_REQUIRED: 409,
  RECEIVING_UNAVAILABLE: 409,
  APPROVAL_EXPIRED: 410,
  CHECK_CODE_INVALID: 422,
  CHECK_CODE_LOCKED: 423,
  POT_UNVERIFIED: 503,
  NOT_RECONCILED: 409,
  INSUFFICIENT_FUNDS: 409,
  COLLECTION_CLOSED: 409,
  CONTRIBUTIONS_PAUSED: 409,
  RELEASE_NOT_ALLOWED: 403,
  RATE_UNAVAILABLE: 503,
  RATE_REVIEW: 409,
  NOTHING_TO_RELEASE: 409,
};

export interface ErrorBody {
  error: { code: ErrorCode; message: string; limit?: RateLimit; retryAfterSeconds?: number };
}

export class KeoError extends Error {
  readonly code: ErrorCode;
  readonly userMessage: string;
  readonly status: number;
  /** Developer detail for logs. Never shown to users, never contains secrets. */
  readonly detail: string | undefined;

  constructor(code: ErrorCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'KeoError';
    this.code = code;
    this.userMessage = ERROR_CODES[code];
    this.status = STATUS[code] ?? 400;
    this.detail = detail;
  }

  toJSON(): ErrorBody {
    return { error: { code: this.code, message: this.userMessage } };
  }
}

/**
 * short: requests from one connection within a minute. account and everyone: network steps Keo
 * paid for in the last 24 hours, for one person and in total (D35).
 */
export type RateLimit = 'short' | 'account' | 'everyone';

/** A refusal that says which limit was reached and when it next opens. Nothing was carried out. */
export class RateLimitError extends KeoError {
  override readonly userMessage: string;

  constructor(
    readonly limit: RateLimit,
    /** When the next request can pass, as far as stored facts show. */
    readonly retryAt: Date,
    max: number,
  ) {
    super('RATE_LIMITED', `${limit} limit of ${max}`);
    this.userMessage = {
      short: 'Too many requests in a short time, so Keo did not carry this one out.',
      account: `Keo pays the network fee for up to ${max} steps per person in 24 hours, such as paying, accepting or sending, and you have used yours. Nothing was sent. Signing in again does not change this.`,
      everyone: `Keo pays the network fee for up to ${max} steps in 24 hours across everyone, and they are all used. Nothing was sent.`,
    }[limit];
  }

  /** Whole seconds from now, never less than one. A length of time, so a wrong clock on the phone does no harm. */
  get retryAfterSeconds(): number {
    return Math.max(1, Math.ceil((this.retryAt.getTime() - Date.now()) / 1000));
  }

  override toJSON() {
    return {
      error: {
        code: this.code,
        message: this.userMessage,
        limit: this.limit,
        retryAfterSeconds: this.retryAfterSeconds,
      },
    };
  }
}

export const isKeoError = (e: unknown): e is KeoError => e instanceof KeoError;

/** Safe response body for any thrown value: unknown errors collapse to INTERNAL. */
export function toErrorBody(e: unknown): { status: number; body: ErrorBody } {
  const err = isKeoError(e) ? e : new KeoError('INTERNAL');
  return { status: err.status, body: err.toJSON() };
}
