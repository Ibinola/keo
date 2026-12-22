'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { CircleUserRound } from 'lucide-react';
import { KeoLogo, KeoSymbol } from '../brand/Logo';
import { Avatar } from '../ui/Display';
import { APP_NAV, CREATE, isActive, SIGN_IN } from '../../lib/navigation';
import type { DemoViewer } from '../../lib/viewers';

/**
 * Authenticated-style shell. Layout responds to its own width (container queries), so the design
 * preview can show the mobile, tablet and desktop arrangements side by side.
 *  < 600 px: top bar and five-item bottom navigation, Create in the middle.
 *  600-899 px: compact icon rail with labels; Create stays first and prominent.
 *  >= 900 px: full sidebar with Create button and profile area.
 */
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
   * Demo perspective shown in the profile area (synthetic, labelled). Null: nobody is signed in.
   * Authentication arrives in a later prompt and must supply only the server-authorized viewer.
   */
  viewer?: DemoViewer;
  /** True when `viewer` is the server-verified signed-in account (not a demo perspective). */
  signedIn?: boolean;
}) {
  const rail = APP_NAV.filter((i) => i.href !== CREATE.href);
  const profile = APP_NAV.find((i) => i.href === '/profile')!;
  // Inside a design-preview frame there must be no second <main> or duplicate id on the page.
  const Main = framed ? 'div' : 'main';
  return (
    <div className={`k-shell${framed ? ' k-shell--framed' : ''}`}>
      <div className="k-shell__grid">
        <aside className="k-shell__side" aria-label="Sidebar">
          <Link href="/home" className="k-shell__brand" aria-label="Keo home">
            <span className="k-shell__brand-full">
              <KeoLogo height={30} title={null} />
            </span>
            <span className="k-shell__brand-compact">
              <KeoSymbol height={32} title={null} />
            </span>
          </Link>
          <Link
            href={CREATE.href}
            className="k-shell__create"
            aria-label="Create collection"
            aria-current={isActive(pathname, CREATE) ? 'page' : undefined}
          >
            <CreateIcon />
            <span className="k-shell__create-label">Create collection</span>
            <span className="k-shell__create-short" aria-hidden>
              Create
            </span>
          </Link>
          <nav aria-label="App" className="k-shell__nav">
            <ul>
              {rail.map((item) => {
                const Icon = item.icon!;
                const current = isActive(pathname, item);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className="k-shell__link"
                      aria-current={current ? 'page' : undefined}
                    >
                      <Icon aria-hidden size={20} strokeWidth={current ? 2.25 : 2} />
                      <span>{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
          {viewer ? (
            <Link href={profile.href} className="k-shell__me">
              <Avatar name={viewer.name} size="sm" decorative />
              <span className="k-shell__me-text">
                <span className="k-shell__me-name">{viewer.name}</span>
                <span className="k-shell__me-note">
                  {signedIn ? 'Signed in · Profile' : `${viewer.role} · demo, not signed in`}
                </span>
              </span>
            </Link>
          ) : (
            <Link href={SIGN_IN.href} className="k-shell__me">
              <CircleUserRound aria-hidden size={28} />
              <span className="k-shell__me-text">
                <span className="k-shell__me-name">Not signed in</span>
                <span className="k-shell__me-note">Sign in or create an account</span>
              </span>
            </Link>
          )}
        </aside>

        <div className="k-shell__main">
          {banner}
          <header className="k-shell__topbar">
            <Link href="/home" aria-label="Keo home" className="k-shell__topbar-logo">
              <KeoLogo height={26} title={null} />
            </Link>
            {viewer ? (
              <Link
                href={profile.href}
                className="k-shell__topbar-me"
                aria-label={
                  signedIn
                    ? `${viewer.name}, signed in. Profile`
                    : `${viewer.name}, ${viewer.role.toLowerCase()} (demo)`
                }
              >
                <Avatar name={viewer.name} size="sm" decorative />
              </Link>
            ) : (
              <Link href={SIGN_IN.href} className="k-shell__topbar-me" aria-label="Not signed in">
                <CircleUserRound aria-hidden size={28} />
              </Link>
            )}
          </header>
          <Main id={framed ? undefined : 'main'} className="k-shell__content" tabIndex={-1}>
            {children}
          </Main>
        </div>
      </div>

      <nav aria-label="App" className="k-shell__bottom">
        <ul>
          {APP_NAV.map((item) => {
            const Icon = item.icon!;
            const current = isActive(pathname, item);
            const create = item.href === CREATE.href;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className={`k-shell__tab${create ? ' k-shell__tab--create' : ''}`}
                  aria-current={current ? 'page' : undefined}
                >
                  <span className="k-shell__tab-icon">
                    <Icon aria-hidden size={create ? 24 : 22} strokeWidth={current ? 2.4 : 2} />
                  </span>
                  <span className="k-shell__tab-label">{item.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}

function CreateIcon() {
  const Icon = CREATE.icon!;
  return <Icon aria-hidden size={20} strokeWidth={2.25} />;
}

/** Contextual page header for authenticated-style pages. */
export function PageHeader({
  title,
  description,
  eyebrow,
  actions,
  mark,
}: {
  title: string;
  description?: ReactNode;
  eyebrow?: ReactNode;
  actions?: ReactNode;
  /** Decorative icon tile beside the title. Marks sit beside text, so they are hidden from AT. */
  mark?: ReactNode;
}) {
  return (
    <div className="k-page-header">
      <div className="k-page-header__text">
        {mark && (
          <span className="k-page-header__mark" aria-hidden="true">
            {mark}
          </span>
        )}
        {eyebrow && <div className="k-page-header__eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {description && <p className="k-page-header__desc">{description}</p>}
      </div>
      {actions && <div className="k-page-header__actions">{actions}</div>}
    </div>
  );
}
