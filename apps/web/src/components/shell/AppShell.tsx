'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { KeoLogo } from '../brand/Logo';
import { CirclePlus } from 'lucide-react';
import { APP_NAV, CREATE, HOME, PROFILE, isActive, SIGN_IN } from '../../lib/navigation';
import type { DemoViewer } from '../../lib/viewers';

export function AppShell({
  pathname,
  children,
  framed = false,
  banner,
  viewer = null,
  signedIn = false,
}: {
  pathname: string;
  children: ReactNode;
  framed?: boolean;
  banner?: ReactNode;
  /**
   * Who the profile area names: the server-verified account when `signedIn`, else a made-up demo
   * person, always labelled as one. Null (a demo visitor): only the way to sign in is shown.
   */
  viewer?: DemoViewer;
  /** True when `viewer` is the server-verified signed-in account (not a demo perspective). */
  signedIn?: boolean;
}) {
  const Main = framed ? 'div' : 'main';
  const account = signedIn ? PROFILE : SIGN_IN;
  return (
    <div className={`k-shell${framed ? ' k-shell--framed' : ''}`}>
      {banner}
      <header className="k-shell__topbar">
        <div className="k-shell__inner">
          <Link
            href={HOME.href}
            aria-label="Keo home"
            aria-current={isActive(pathname, HOME) ? 'page' : undefined}
            className="k-tap"
          >
            <KeoLogo height={25} title={null} />
          </Link>
          <nav aria-label="App" className="k-shell__nav">
            {APP_NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isActive(pathname, item) ? 'page' : undefined}
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="k-shell__tools">
            <Link
              href={CREATE.href}
              aria-label={CREATE.label}
              aria-current={isActive(pathname, CREATE) ? 'page' : undefined}
            >
              <CirclePlus size={18} aria-hidden />
              Create
            </Link>
            {viewer && (
              <span className="k-shell__identity">
                <strong>{viewer.name}</strong>{' '}
                <span>{signedIn ? 'Signed in' : 'Demo account'}</span>
              </span>
            )}
            <Link
              href={account.href}
              aria-current={isActive(pathname, account) ? 'page' : undefined}
            >
              {account.label}
            </Link>
          </div>
        </div>
      </header>
      <Main id={framed ? undefined : 'main'} className="k-shell__content" tabIndex={-1}>
        {children}
      </Main>
    </div>
  );
}

/** Contextual page header for authenticated-style pages. */
export function PageHeader({ title, description }: { title: string; description?: ReactNode }) {
  return (
    <div className="k-page-header">
      <h1>{title}</h1>
      {description && <p className="k-page-header__desc">{description}</p>}
    </div>
  );
}
