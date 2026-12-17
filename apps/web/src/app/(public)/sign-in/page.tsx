import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { safeReturnTo } from '@keo/shared';
import { SignInPanel } from '../../../components/auth/SignInPanel';
import { getCurrentSession } from '../../../server/auth/http';

export const metadata: Metadata = { title: 'Sign in', robots: { index: false } };

/** Why a protected destination asked for sign-in (never echoes the URL itself). */
function reasonFor(next: string): string | null {
  if (next.startsWith('/c/')) return 'Joining a collection is linked to your Keo account.';
  if (next === '/invite' || next.startsWith('/invite/'))
    return 'Invitations are linked to your Keo account.';
  if (next.startsWith('/collections/'))
    return 'This collection is visible only to the people in it.';
  if (next === '/profile') return 'Your profile belongs to your Keo account.';
  if (next.startsWith('/create')) return 'Signing in keeps your draft in your account.';
  return null;
}

export default async function SignIn({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; mode?: string }>;
}) {
  const sp = await searchParams;
  const next = safeReturnTo(sp.next);
  if (await getCurrentSession()) redirect(next);
  return (
    <SignInPanel
      initialMode={sp.mode === 'create' ? 'create' : 'signin'}
      next={next}
      reason={sp.next ? reasonFor(next) : null}
    />
  );
}
