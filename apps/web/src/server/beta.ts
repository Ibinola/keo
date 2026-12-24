import { createHash } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { SHARE_CARD } from '../lib/share-card';

const host = 'beta.givewithkeo.com';
const cookie = '__Host-KeoBeta';
const headers = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };

// This only admits a tester to the site. Keo sessions, passkeys and approvals remain separate.
export function invited(code: string, hashes: string) {
  if (!/^[a-f0-9]{32}$/.test(code)) return false;
  const digest = createHash('sha256').update(code).digest('hex');
  return hashes.split(',').some((value) => value.trim() === digest);
}

/** The same preview for every link: no address, no code, nothing about whether the link works. */
const CARD = [
  ['og:type', 'website'],
  ['og:site_name', 'Keo'],
  ['og:title', SHARE_CARD.title],
  ['og:description', SHARE_CARD.description],
  ['og:image', `https://${host}${SHARE_CARD.image}`],
  ['og:image:width', SHARE_CARD.width],
  ['og:image:height', SHARE_CARD.height],
  ['og:image:alt', SHARE_CARD.alt],
]
  .map(([p, c]) => `<meta property="${p}" content="${c}">`)
  .join('');

/** Links people send each other: a contribution link, and the recipient invitation (F06). */
const SHARED_LINK = /^\/(?:c\/[^/]+|invite)$/;

function prompt({ invalid = false, status = 403 } = {}) {
  return new NextResponse(
    `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Keo private beta</title>${CARD}<style>
body{background:#faf6eb;color:#123f32;font:17px/1.5 system-ui;margin:12vh auto;padding:22px;max-width:24rem}
input,button{box-sizing:border-box;font:inherit;display:block;width:100%;padding:14px;border-radius:14px;border:1px solid #14523e;margin:8px 0 20px}
button{background:#14523e;color:white;font-weight:600}h1{letter-spacing:-.04em}</style>
<main><h1>Welcome to Keo</h1><p>Private beta · Test money only</p>
<form action="/beta-access" method="post"><label>Your invitation code<input required name="code" type="password" maxlength="32" autocomplete="off"></label>
${invalid ? '<p role="alert">That code didn’t work. Check your invitation and try again.</p>' : ''}
<button>Continue</button></form></main></html>`,
    { status, headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } },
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
    if (!invited(code, hashes)) return prompt({ invalid: true });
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
    const read = req.method === 'GET' || req.method === 'HEAD';
    // Chat apps read a link without a cookie, and skip any answer that is not a success. They get
    // the same code prompt as everyone else, whatever the link, and the one public picture.
    if (read && path === SHARE_CARD.image) return NextResponse.next();
    if (read && (path === '/' || SHARED_LINK.test(path))) return prompt({ status: 200 });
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
