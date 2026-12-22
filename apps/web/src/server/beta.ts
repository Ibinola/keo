import { createHash } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';

const host = 'beta.givewithkeo.com';
const cookie = '__Host-KeoBeta';
const headers = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };

// This only admits a tester to the site. Keo sessions, passkeys and approvals remain separate.
export function invited(code: string, hashes: string) {
  if (!/^[a-f0-9]{32}$/.test(code)) return false;
  const digest = createHash('sha256').update(code).digest('hex');
  return hashes.split(',').some((value) => value.trim() === digest);
}

function prompt(invalid = false) {
  return new NextResponse(
    `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Keo private beta</title><style>
body{background:#faf6eb;color:#123f32;font:17px/1.5 system-ui;margin:12vh auto;padding:22px;max-width:24rem}
input,button{box-sizing:border-box;font:inherit;display:block;width:100%;padding:14px;border-radius:14px;border:1px solid #14523e;margin:8px 0 20px}
button{background:#14523e;color:white;font-weight:600}h1{letter-spacing:-.04em}</style>
<main><h1>Welcome to Keo</h1><p>Private beta · Test money only</p>
<form action="/beta-access" method="post"><label>Your invitation code<input required name="code" type="password" maxlength="32" autocomplete="off"></label>
${invalid ? '<p role="alert">That code didn’t work. Check your invitation and try again.</p>' : ''}
<button>Continue</button></form></main></html>`,
    { status: 403, headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } },
  );
}

export async function betaAccess(req: NextRequest, canonical: URL | null) {
  const origin = 'https://' + host;
  const hashes = process.env.KEO_BETA_INVITES ?? '';
  if (
    canonical?.hostname !== host &&
    req.headers.get('host') !== host &&
    !hashes &&
    process.env.KEO_BETA === undefined
  )
    return NextResponse.next();
  if (
    canonical?.origin !== origin ||
    process.env.KEO_BETA !== '1' ||
    process.env.KEO_WEBAUTHN_ORIGINS !== origin ||
    !/^[a-f0-9]{64}(,\s*[a-f0-9]{64})*$/.test(hashes)
  )
    return new NextResponse('Beta unavailable', { status: 503, headers });
  const path = req.nextUrl.pathname;
  if (['/api/health', '/api/health/ready'].includes(path) && req.method === 'GET')
    return NextResponse.next();
  if (req.headers.get('host') !== host) return new NextResponse(null, { status: 421, headers });
  if (path === '/beta-access' && req.method === 'POST') {
    if (
      req.headers.get('origin') !== origin ||
      req.headers.get('content-type') !== 'application/x-www-form-urlencoded' ||
      !/^[1-9]\d{0,2}$/.test(req.headers.get('content-length') ?? '')
    )
      return new NextResponse(null, { status: 403, headers });
    const code = new URLSearchParams(await req.text()).get('code') ?? '';
    if (!invited(code, hashes)) return prompt(true);
    let target = origin + '/';
    try {
      const from = new URL(req.headers.get('referer') ?? '');
      if (from.origin === origin && from.pathname !== '/beta-access') target = from.href;
    } catch {
      /* Safari can omit the referrer. */
    }
    const response = NextResponse.redirect(target, { status: 303, headers });
    response.cookies.set(cookie, code, {
      secure: true,
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 604800,
    });
    return response;
  }
  if (!invited(req.cookies.get(cookie)?.value ?? '', hashes)) {
    if (
      req.method === 'GET' &&
      req.headers.get('accept')?.includes('text/html') &&
      !path.startsWith('/api/')
    )
      return prompt();
    return NextResponse.json({ error: 'Invitation required' }, { status: 403, headers });
  }
  return NextResponse.next({ headers });
}
