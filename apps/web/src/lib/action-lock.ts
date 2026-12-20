// One action at a time for a panel (payments and release share one lock). The holder is set
// synchronously, so a double click or a click during a background check never starts a second
// request: the caller learns it was refused (`ran: false`) and the UI shows why instead of
// silently ignoring it. Buttons read `holder` to disable conflicting actions.

export type LockResult<T> = { ran: true; value: T } | { ran: false; heldBy: string };

export interface ActionLock {
  readonly holder: string | null;
  run<T>(label: string, fn: () => Promise<T>): Promise<LockResult<T>>;
}

export function createActionLock(onChange: (holder: string | null) => void): ActionLock {
  let holder: string | null = null;
  return {
    get holder() {
      return holder;
    },
    async run<T>(label: string, fn: () => Promise<T>): Promise<LockResult<T>> {
      if (holder !== null) return { ran: false, heldBy: holder };
      holder = label;
      onChange(holder);
      try {
        return { ran: true, value: await fn() };
      } finally {
        holder = null;
        onChange(null);
      }
    },
  };
}

/** What the panel says while an action holds the lock (shown in a polite live region). */
export const BUSY_TEXT: Record<string, string> = {
  load: 'Loading the latest from Keo…',
  sync: 'Checking for updates on the test network…',
  check: 'Checking the collection on the Stellar test network…',
  review: 'Preparing your payment for review…',
  approve: 'Waiting for your passkey, then sending your payment…',
  cancel: 'Cancelling…',
  refresh: 'Checking your payment status…',
  'release-review': 'Preparing the transfer to the recipient for review…',
  'release-approve': 'Waiting for your passkey, then sending the money to the recipient…',
  'release-cancel': 'Cancelling…',
  'release-refresh': 'Checking the transfer status…',
};

export const busyText = (label: string | null): string | null =>
  label === null ? null : (BUSY_TEXT[label] ?? 'Working…');
