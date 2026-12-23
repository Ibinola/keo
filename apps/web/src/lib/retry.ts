// When a limit opens again, in words. The server sends a length of time, not a clock time, so the
// answer is right in the reader's own time zone even if their clock is wrong.
import type { RateLimit } from '@keo/shared';

const DAY = 86_400_000;

export function retryText(limit: RateLimit, seconds: number, now = new Date()): string {
  if (seconds < 90) return `Try again in about ${seconds} seconds.`;
  // Rounded up to the next minute: 20:49:54 reads as 20:50, never as a time that is still too early.
  const at = new Date(Math.ceil((now.getTime() + seconds * 1000) / 60_000) * 60_000);
  const time = at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const day =
    at.toDateString() === now.toDateString()
      ? 'today'
      : at.toDateString() === new Date(now.getTime() + DAY).toDateString()
        ? 'tomorrow'
        : `on ${at.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`;
  // Someone else may take the next place in the shared limit first.
  return limit === 'everyone'
    ? `A place opens at about ${time} ${day}.`
    : `You can try again from ${time} ${day}.`;
}
