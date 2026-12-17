// Request-safety rules for state-changing requests and a small rate limiter (Prompt 14).
// Pure functions over header values so they are unit-tested without a server.
import { KeoError, type WebAuthnConfig } from '@keo/shared';

export const REQUEST_HEADER = 'x-keo-request';

export interface RequestFacts {
  origin: string | null;
  secFetchSite: string | null;
  contentType: string | null;
  keoHeader: string | null;
}

/**
 * CSRF and origin protection for every state-changing request. The Origin header must be one of
 * the CONFIGURED origins (never compared with the Host header, which the client controls); the
 * browser's Sec-Fetch-Site, when sent, must be same-origin; the body must be JSON; and the custom
 * header must be present (a cross-site form or simple request cannot add it).
 */
export function assertSafeMutation(f: RequestFacts, config: WebAuthnConfig): void {
  if (!f.origin || !config.origins.includes(f.origin))
    throw new KeoError('REQUEST_REFUSED', 'origin');
  if (f.secFetchSite !== null && f.secFetchSite !== 'same-origin')
    throw new KeoError('REQUEST_REFUSED', 'fetch site');
  if (!f.contentType || !/^application\/json(;|$)/i.test(f.contentType))
    throw new KeoError('REQUEST_REFUSED', 'content type');
  if (f.keoHeader !== '1') throw new KeoError('REQUEST_REFUSED', 'header');
}

/**
 * Fixed-window limiter, in process memory. Adequate for one local server; a hosted deployment with
 * several instances needs a shared store (recorded as a hosting prerequisite in docs).
 */
export class RateLimiter {
  private hits = new Map<string, { start: number; n: number }>();
  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  take(key: string, now = Date.now()): void {
    const cur = this.hits.get(key);
    if (!cur || now - cur.start >= this.windowMs) {
      if (this.hits.size > 10_000) this.hits.clear(); // bounded memory
      this.hits.set(key, { start: now, n: 1 });
      return;
    }
    cur.n += 1;
    if (cur.n > this.limit) throw new KeoError('RATE_LIMITED');
  }
}
