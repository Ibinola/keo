import { betaAccess } from './server/beta';
// Host canonicalisation for the hosted deployment (D58): every page and API request on another
// host is redirected to (or, for writes, refused in favour of) the configured canonical origin.
// Locally there are no host rules. Runs in the Node.js runtime (Next.js 16 proxy).
import { NextResponse, type NextRequest } from 'next/server';
import { hostDecision, hostingPolicy, type HostingPolicy } from './server/hosting';

let policy: HostingPolicy | undefined;

export function proxy(req: NextRequest) {
  try {
    policy ??= hostingPolicy({
      KEO_APP_ENV: process.env.KEO_APP_ENV,
      NEXT_PUBLIC_APP_ORIGIN: process.env.NEXT_PUBLIC_APP_ORIGIN,
      KEO_WEBAUTHN_RP_ID: process.env.KEO_WEBAUTHN_RP_ID,
      KEO_WEBAUTHN_ORIGINS: process.env.KEO_WEBAUTHN_ORIGINS,
    });
  } catch {
    // Misconfigured hosted server: serve nothing rather than an unchecked origin.
    return new NextResponse('Service not configured', { status: 503 });
  }
  const d = hostDecision(policy, {
    host: req.headers.get('host'),
    method: req.method,
    pathname: req.nextUrl.pathname,
    search: req.nextUrl.search,
  });
  if (d.kind === 'redirect') return NextResponse.redirect(d.location, 308);
  if (d.kind === 'refuse') return new NextResponse('Misdirected request', { status: 421 });
  return betaAccess(req, policy.canonical);
}

export const config = {
  // Static build assets are served as they are; everything else is checked.
  matcher: ['/((?!_next/static|_next/image).*)'],
};
