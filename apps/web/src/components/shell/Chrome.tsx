'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { KeoSymbol } from '../brand/Logo';
import { TestnetBanner } from '../ui/Keo';
import { AppShell } from './AppShell';
import { PublicHeader } from './PublicHeader';

/** Public layout: header, page, honest footer. */
export function PublicChrome({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <>
      <TestnetBanner />
      <PublicHeader pathname={pathname} />
      <main id="main" className="k-public-main" tabIndex={-1}>
        {children}
      </main>
      <footer className="k-footer">
        <div className="k-container k-footer__inner">
          <span className="k-row" style={{ ['--gap' as string]: 'var(--space-2)' }}>
            <KeoSymbol height={20} title={null} />
            <span>Keo. Test version on the Stellar test network.</span>
          </span>
          <span className="k-row">
            <Link href="/how-it-works">How it works</Link>
            <Link href="/faq">FAQ</Link>
          </span>
        </div>
      </footer>
    </>
  );
}

/** Authenticated-style layout. Authentication itself arrives in a later prompt. */
export function AppChrome({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <AppShell pathname={pathname} banner={<TestnetBanner />}>
      {children}
    </AppShell>
  );
}
