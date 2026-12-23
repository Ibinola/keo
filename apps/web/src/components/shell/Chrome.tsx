'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { KeoLogo } from '../brand/Logo';

/** Public repository (the hackathon submission is judged from it). */
const REPOSITORY_URL = 'https://github.com/Ibinola/keo';
import { TestnetBanner } from '../ui/Keo';
import { AppShell } from './AppShell';
import { PublicHeader } from './PublicHeader';
import { useAccount } from '../../lib/account';
import { REVIEW_NAV } from '../../lib/navigation';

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
        <div className="k-container k-footer__grid">
          <div className="k-footer__brand">
            <KeoLogo height={26} title="Keo" />
            <p>Giving together.</p>
          </div>
          <nav aria-label="Footer" className="k-footer__nav">
            <Link href="/how-it-works">How it works</Link>
            <Link href="/faq">FAQ</Link>
            <Link href="/start">Try the demo</Link>
            <Link href="/sign-in">Sign in</Link>
            {REVIEW_NAV.map((i) => (
              <Link key={i.href} href={i.href}>
                {i.label}
              </Link>
            ))}
          </nav>
          <div className="k-footer__notes">
            <p>
              Test version on the Stellar test network. No real money moves, and the demonstration
              uses made-up data. Keo does not process bank transfers or pay out naira.
            </p>
            <p>
              Built on Stellar. Built with AI assistance (Claude Code and Codex).{' '}
              <a href={REPOSITORY_URL} rel="noopener">
                Source code on GitHub
              </a>
              .
            </p>
          </div>
        </div>
      </footer>
    </>
  );
}

/** Only a verified account supplies an avatar outside the demo. */
export function AppChrome({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const account = useAccount();
  return (
    <AppShell
      pathname={pathname}
      banner={<TestnetBanner />}
      viewer={account ? { name: account.displayName, role: 'Account' } : null}
      signedIn={account !== null}
    >
      {children}
    </AppShell>
  );
}
