// Hosted-runtime policy (Prompt 18, D58). Pure functions over explicit configuration, so they are
// unit-tested without a server. Trust is never derived from request headers: the canonical origin
// is configured, and the Host header only decides whether to redirect TO that fixed origin.
import { KeoError } from '@keo/shared';

export interface HostingPolicy {
  /** e.g. https://givewithkeo.com; null locally (no host rules). */
  canonical: URL | null;
}

/**
 * Hosted: NEXT_PUBLIC_APP_ORIGIN is required, https, an exact origin, equal to the FIRST
 * passkey origin, and its host is the passkey RP ID. Local: no host rules.
 */
export function hostingPolicy(env: {
  KEO_APP_ENV?: string | undefined;
  NEXT_PUBLIC_APP_ORIGIN?: string | undefined;
  KEO_WEBAUTHN_RP_ID?: string | undefined;
  KEO_WEBAUTHN_ORIGINS?: string | undefined;
}): HostingPolicy {
  if (env.KEO_APP_ENV !== 'hosted') return { canonical: null };
  const raw = env.NEXT_PUBLIC_APP_ORIGIN?.trim() ?? '';
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new KeoError('CONFIG_INVALID', 'NEXT_PUBLIC_APP_ORIGIN missing or not a URL');
  }
  if (u.protocol !== 'https:' || u.origin !== raw)
    throw new KeoError('CONFIG_INVALID', 'NEXT_PUBLIC_APP_ORIGIN must be an https origin');
  const first = env.KEO_WEBAUTHN_ORIGINS?.split(',')[0]?.trim();
  if (first !== u.origin)
    throw new KeoError('CONFIG_INVALID', 'the first passkey origin must be the canonical origin');
  if (env.KEO_WEBAUTHN_RP_ID?.trim() !== u.hostname)
    throw new KeoError('CONFIG_INVALID', 'the passkey RP ID must be the canonical host');
  return { canonical: u };
}

export type HostDecision =
  { kind: 'pass' } | { kind: 'redirect'; location: string } | { kind: 'refuse' };

/**
 * Requests on any other host (www, the platform's own *.onrender.com address, an IP) are sent to
 * the canonical origin, so passkeys are only ever created for the canonical RP ID and no other
 * address serves the app. Health checks pass on any host (the platform probes them internally).
 * Non-GET requests on another host are refused rather than redirected.
 */
export function hostDecision(
  policy: HostingPolicy,
  req: { host: string | null; method: string; pathname: string; search: string },
): HostDecision {
  const c = policy.canonical;
  if (!c) return { kind: 'pass' };
  if (req.pathname === '/api/health' || req.pathname.startsWith('/api/health/'))
    return { kind: 'pass' };
  const host = (req.host ?? '').toLowerCase();
  if (host === c.host) return { kind: 'pass' };
  if (req.method !== 'GET' && req.method !== 'HEAD') return { kind: 'refuse' };
  return { kind: 'redirect', location: `${c.origin}${req.pathname}${req.search}` };
}

/** Response headers for every route. HSTS only when served over the hosted https origin. */
export function securityHeaders(hosted: boolean): { key: string; value: string }[] {
  const h = [
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'X-Frame-Options', value: 'DENY' },
    {
      key: 'Content-Security-Policy',
      value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
    },
    { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
    {
      key: 'Permissions-Policy',
      value:
        'camera=(), microphone=(), geolocation=(), payment=(), publickey-credentials-get=(self), publickey-credentials-create=(self)',
    },
  ];
  if (hosted)
    h.push({ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' });
  return h;
}
