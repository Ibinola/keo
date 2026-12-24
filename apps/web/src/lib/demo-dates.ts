// Closing dates of the made-up examples. They are counted from today, so the demonstration never
// shows an open collection whose date has passed. The recorded Testnet evidence keeps its own dates.
const DAY = 86_400_000;

/** The example wedding closes two weeks from today. */
export const DEMO_WEDDING_DAYS = 14;

/** Midnight UTC, `days` from today. */
export const demoDay = (days: number, nowMs: number = Date.now()): number =>
  (Math.floor(nowMs / DAY) + days) * DAY;

/** For example "5 Jan 2027". */
export const demoDayText = (days: number, nowMs?: number): string =>
  new Date(demoDay(days, nowMs)).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
