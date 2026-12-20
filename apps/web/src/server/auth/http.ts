import 'server-only';
// HTTP glue for authentication: cookies, configuration, request guards, the current account.
// Session tokens live ONLY in an HttpOnly cookie; the database stores their SHA-256.
import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { NextResponse, type NextRequest } from 'next/server';
import {
  CHALLENGE_TTL_MS,
  KeoError,
  parseWebAuthnConfig,
  SESSION_TTL_MS,
  toErrorBody,
  type WebAuthnConfig,
} from '@keo/shared';
import { getSession, type SessionInfo } from '@keo/db';
import { getDb } from '../db';
import { getEnv } from '../env';
import { assertSafeMutation, RateLimiter, REQUEST_HEADER } from './guard';
import { hashToken, isToken, type AuthContext } from './service';

let config: WebAuthnConfig | undefined;
export function getAuthConfig(): WebAuthnConfig {
  config ??= parseWebAuthnConfig(getEnv());
  return config;
}

export async function getAuthContext(): Promise<AuthContext> {
  return { db: await getDb(), config: getAuthConfig() };
}

// ------------------------------------------------------------------ cookies
const names = (secure: boolean) =>
  secure
    ? { session: '__Host-keo_session', ceremony: '__Host-keo_ceremony' }
    : { session: 'keo_session', ceremony: 'keo_ceremony' };
export const cookieNames = () => names(getAuthConfig().secureCookies);

function base(secure: boolean) {
  return { httpOnly: true, secure, path: '/' } as const;
}

export function setSessionCookie(res: NextResponse, token: string) {
  const c = getAuthConfig();
  res.cookies.set(names(c.secureCookies).session, token, {
    ...base(c.secureCookies),
    sameSite: 'lax', // sent on top-level navigation (a WhatsApp link), never on cross-site POSTs
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}
export function clearSessionCookie(res: NextResponse) {
  const c = getAuthConfig();
  res.cookies.set(names(c.secureCookies).session, '', {
    ...base(c.secureCookies),
    sameSite: 'lax',
    maxAge: 0,
  });
}
export function setCeremonyCookie(res: NextResponse, binding: string) {
  const c = getAuthConfig();
  res.cookies.set(names(c.secureCookies).ceremony, binding, {
    ...base(c.secureCookies),
    sameSite: 'strict',
    maxAge: Math.floor(CHALLENGE_TTL_MS / 1000),
  });
}
export function clearCeremonyCookie(res: NextResponse) {
  const c = getAuthConfig();
  res.cookies.set(names(c.secureCookies).ceremony, '', {
    ...base(c.secureCookies),
    sameSite: 'strict',
    maxAge: 0,
  });
}

export const sessionTokenFrom = (req: NextRequest): string | null => {
  const t = req.cookies.get(cookieNames().session)?.value;
  return isToken(t) ? t : null;
};
export const ceremonyFrom = (req: NextRequest): string | null =>
  req.cookies.get(cookieNames().ceremony)?.value ?? null;

// ------------------------------------------------------------------ guards
// Shared by every route bundle in the process (see server/db.ts for why globalThis).
const LIMITERS = Symbol.for('keo.web.limiters');
const makeLimiters = () => ({
  ceremony: new RateLimiter(30, 60_000),
  verify: new RateLimiter(20, 60_000),
  write: new RateLimiter(120, 60_000),
  // Sponsored chain steps (Prompt 15); durable daily limits are enforced again in the database.
  chain: new RateLimiter(20, 60_000),
});
const limiterHolder = globalThis as { [LIMITERS]?: ReturnType<typeof makeLimiters> };
const limiters = (limiterHolder[LIMITERS] ??= makeLimiters());

/**
 * Client key for rate limiting. Only a proxy the deployment explicitly trusts may supply it;
 * locally every request shares one bucket per route group.
 */
export function clientKey(req: NextRequest): string {
  if (process.env.KEO_TRUST_PROXY === '1') {
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
    if (ip && ip.length <= 64) return ip;
  }
  return 'local';
}

export function guardMutation(req: NextRequest, bucket: keyof typeof limiters): void {
  assertSafeMutation(
    {
      origin: req.headers.get('origin'),
      secFetchSite: req.headers.get('sec-fetch-site'),
      contentType: req.headers.get('content-type'),
      keoHeader: req.headers.get(REQUEST_HEADER),
    },
    getAuthConfig(),
  );
  limiters[bucket].take(`${bucket}:${clientKey(req)}`);
}

/** Reads a small JSON body (refuses more than 64 KiB). */
export async function readJson(req: NextRequest): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (text.length > 65_536) throw new KeoError('REQUEST_REFUSED', 'body too large');
  try {
    const v = JSON.parse(text) as unknown;
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error('shape');
    return v as Record<string, unknown>;
  } catch {
    throw new KeoError('REQUEST_REFUSED', 'body');
  }
}

/** The signed-in account for a route handler, or AUTH_REQUIRED. */
export async function requireSession(req: NextRequest): Promise<SessionInfo> {
  const t = sessionTokenFrom(req);
  if (!t) throw new KeoError('AUTH_REQUIRED');
  const s = await getSession(await getDb(), hashToken(t));
  if (!s) throw new KeoError('AUTH_REQUIRED');
  return s;
}

/** JSON error response with no detail beyond the stable code and plain message. */
export function errorResponse(e: unknown): NextResponse {
  const { status, body } = toErrorBody(e);
  if (status >= 500)
    // Message only: never the request body, cookies, tokens or query parameters.
    console.error(
      '[keo] request failed:',
      e instanceof KeoError ? e.code : String((e as Error)?.message ?? e).slice(0, 200),
    );
  else if (e instanceof KeoError && e.detail)
    // Refusals carry a developer detail (never user input or secrets); log it so they are diagnosable.
    console.warn('[keo] request refused:', e.code, e.detail.slice(0, 200));
  const res = NextResponse.json(body, { status });
  res.headers.set('cache-control', 'no-store');
  return res;
}

export function ok(body: unknown, init?: { status?: number }): NextResponse {
  const res = NextResponse.json(body, { status: init?.status ?? 200 });
  res.headers.set('cache-control', 'no-store');
  return res;
}

// ------------------------------------------------------------------ server components

/** The signed-in account for a server component (null when signed out). Once per request. */
export const getCurrentSession = cache(async (): Promise<SessionInfo | null> => {
  const t = (await cookies()).get(cookieNames().session)?.value;
  if (!isToken(t)) return null;
  try {
    return await getSession(await getDb(), hashToken(t));
  } catch {
    return null;
  }
});

/** Forces dynamic rendering for pages that depend on the session. */
export async function noStore() {
  await headers();
}
