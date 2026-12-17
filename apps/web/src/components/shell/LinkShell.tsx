import Link from 'next/link';
import type { ReactNode } from 'react';
import { KeoLogo } from '../brand/Logo';
import { DemoLabel, TestnetBanner } from '../ui/Keo';

/** Contribution-link frame: no app navigation or sign-in, so a visitor from WhatsApp can start at once. */
export function LinkShell({ children, demo = true }: { children: ReactNode; demo?: boolean }) {
  return (
    <>
      <TestnetBanner />
      <div className="k-container k-container--narrow">
        <header className="k-linkshell__bar">
          <Link href="/" aria-label="Keo home">
            <KeoLogo height={28} title={null} />
          </Link>
          {demo && <DemoLabel />}
        </header>
        <main id="main" className="k-linkshell__main k-stack" tabIndex={-1}>
          {children}
        </main>
      </div>
    </>
  );
}

export const CODE_RE = /^(demo-wedding|new-[a-z0-9]{6,24})$/;
