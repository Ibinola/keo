// Authentication configuration and request-safety rules (Prompt 14). Pure and browser-safe.
// The relying-party ID and the allowed origins come ONLY from validated server configuration,
// never from request headers. Local development and hosted credentials are separate: a passkey
// made for `localhost` never works on a hosted domain, and vice versa.
import { KeoError } from './errors';

export interface WebAuthnConfig {
  rpId: string;
  rpName: string;
  /** Exact origins (scheme, host, port) the browser may report in clientDataJSON. */
  origins: readonly string[];
  /** True when every origin is https: cookies then carry Secure and the __Host- prefix. */
  secureCookies: boolean;
  environment: 'local' | 'hosted';
}

export const LOCAL_ORIGINS = ['http://localhost:3000', 'http://localhost:3100'] as const;
const DOMAIN_RE =
  /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/;
const IPV4_RE = /^\d{1,3}(\.\d{1,3}){3}$/;

const bad = (detail: string): never => {
  throw new KeoError('CONFIG_INVALID', `webauthn: ${detail}`);
};

/**
 * Validates the WebAuthn settings. Local: RP ID `localhost` and http(s)://localhost origins only.
 * Hosted: an explicit RP ID (a domain, never localhost or an IP) and https origins whose host is
 * the RP ID or a subdomain of it. Anything else refuses to start rather than guessing.
 */
export function parseWebAuthnConfig(env: {
  KEO_APP_ENV: 'local' | 'hosted';
  KEO_WEBAUTHN_RP_ID?: string | undefined;
  KEO_WEBAUTHN_RP_NAME?: string | undefined;
  KEO_WEBAUTHN_ORIGINS?: string | undefined;
}): WebAuthnConfig {
  const environment = env.KEO_APP_ENV;
  const rpId =
    env.KEO_WEBAUTHN_RP_ID?.trim() ||
    (environment === 'local' ? 'localhost' : bad('RP ID missing'));
  if (rpId !== rpId.toLowerCase() || !DOMAIN_RE.test(rpId) || IPV4_RE.test(rpId))
    bad('RP ID must be a lowercase domain without scheme, port or path');
  if (environment === 'local' && rpId !== 'localhost')
    bad('local development uses RP ID localhost');
  if (environment === 'hosted' && rpId === 'localhost') bad('hosted RP ID cannot be localhost');

  const rawOrigins = env.KEO_WEBAUTHN_ORIGINS?.trim()
    ? env.KEO_WEBAUTHN_ORIGINS.split(',').map((s) => s.trim())
    : environment === 'local'
      ? [...LOCAL_ORIGINS]
      : bad('allowed origins missing');
  if (rawOrigins.length === 0 || rawOrigins.length > 5) bad('between 1 and 5 origins');
  const origins = rawOrigins.map((o) => {
    let u: URL;
    try {
      u = new URL(o);
    } catch {
      return bad('origin is not a URL');
    }
    if (u.origin !== o) bad('origin must be scheme://host[:port] with nothing else');
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && u.hostname === 'localhost'))
      bad('origins must use https (http only for localhost)');
    if (environment === 'hosted' && u.protocol !== 'https:') bad('hosted origins must use https');
    if (u.hostname !== rpId && !u.hostname.endsWith(`.${rpId}`))
      bad('each origin must be the RP ID or a subdomain of it');
    return u.origin;
  });
  const rpName = env.KEO_WEBAUTHN_RP_NAME?.trim() || 'Keo';
  if (rpName.length > 64) bad('RP name too long');
  return {
    rpId,
    rpName,
    origins: [...new Set(origins)],
    secureCookies: origins.every((o) => o.startsWith('https:')),
    environment,
  };
}

// ------------------------------------------------------------------ return destinations

/** In-app destinations a sign-in may return to. Never the sign-in page itself, never an API. */
const RETURN_PREFIXES = [
  '/home',
  '/collections',
  '/create',
  '/profile',
  '/activity',
  '/c/',
  '/invite', // the real invitation keeps its token in the fragment, never in the path
];
const PROBE = 'https://keo.invalid';

/**
 * A same-origin path from an allowlist, or `fallback`. Refuses absolute and scheme-relative URLs,
 * backslashes, control characters and anything that resolves to another origin.
 */
export function safeReturnTo(raw: unknown, fallback = '/home'): string {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 512) return fallback;
  // eslint-disable-next-line no-control-regex
  if (!raw.startsWith('/') || raw.startsWith('//') || /[\\\u0000-\u001f\u007f]/.test(raw))
    return fallback;
  let u: URL;
  try {
    u = new URL(raw, PROBE);
  } catch {
    return fallback;
  }
  if (u.origin !== PROBE) return fallback;
  const p = u.pathname;
  const allowed = RETURN_PREFIXES.some((pre) =>
    pre.endsWith('/')
      ? p.startsWith(pre) && p.length > pre.length
      : p === pre || p.startsWith(`${pre}/`),
  );
  return allowed ? p + u.search : fallback;
}

// ------------------------------------------------------------------ names and lifetimes

export const DISPLAY_NAME_MAX = 60;

/** A display name is a label people see, never an identity: two accounts may share one. */
export function normalizeDisplayName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  // eslint-disable-next-line no-control-regex
  if (s.length < 1 || s.length > DISPLAY_NAME_MAX || /[\u0000-\u001f\u007f<>]/.test(s)) return null;
  return s;
}

export const SESSION_TTL_MS = 7 * 86_400_000; // absolute lifetime from sign-in
export const SESSION_IDLE_MS = 3 * 86_400_000; // unused for this long: signed out
export const CHALLENGE_TTL_MS = 5 * 60_000;
