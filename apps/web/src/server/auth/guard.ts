// Request-safety rules for state-changing requests (Prompt 14). Rate limits are durable (D56,
// auth/http.ts and @keo/db takeRate).
// Pure functions over header values so they are unit-tested without a server.
import { isIP } from 'node:net';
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
 * Client key for abuse limits (D56). Only behind a proxy the deployment explicitly trusts
 * (KEO_TRUST_PROXY=1): X-Forwarded-For is read from the RIGHT, skipping KEO_PROXY_HOPS - 1
 * trusted proxies, so a client cannot choose its own key by sending the header itself (entries it
 * sends sit to the left). The entry must be a valid IP address. Otherwise every request shares
 * one bucket per route group (fails safe: stricter, never looser).
 */
export function clientKeyFrom(
  forwardedFor: string | null,
  env: { KEO_TRUST_PROXY?: '0' | '1' | undefined; KEO_PROXY_HOPS?: number | undefined },
): string {
  if (env.KEO_TRUST_PROXY !== '1' || !forwardedFor || forwardedFor.length > 1_000) return 'local';
  const parts = forwardedFor.split(',').map((p) => p.trim());
  const ip = parts[parts.length - (env.KEO_PROXY_HOPS ?? 1)];
  return ip && isIP(ip) ? ip : 'unknown';
}
