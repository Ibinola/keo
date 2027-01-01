'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { Menu, X } from 'lucide-react';
import { KeoLogo } from '../brand/Logo';
import { LinkButton } from '../ui/Button';
import { DEMO, isActive, PUBLIC_NAV, SIGN_IN } from '../../lib/navigation';
import { useAccount } from '../../lib/account';

/**
 * Public header. `pathname` is passed in (not read here) so the design preview can render it in
 * a frame; `framed` keeps it out of the page's sticky positioning.
 */
export function PublicHeader({ pathname, framed = false }: { pathname: string; framed?: boolean }) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const toggle = useRef<HTMLButtonElement>(null);

  // Close the menu after navigation.
  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        toggle.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  // Signed in: the account's own home instead of "Sign in".
  const account = useAccount();
  const me = account ? { ...SIGN_IN, href: '/home', label: 'Your collections' } : SIGN_IN;
  const links = [...PUBLIC_NAV, me];
  // Not on the page it leads to, nor beside an invitation, where the one thing to do is answer it.
  const offerDemo =
    pathname !== '/beta' &&
    pathname !== '/sign-in' &&
    !isActive(pathname, DEMO) &&
    !/^\/invite(\/|$)/.test(pathname);

  return (
    <div className={`k-pubhead${framed ? ' k-pubhead--framed' : ''}`}>
      <header className="k-pubhead__bar">
        <div className="k-pubhead__inner">
          <Link href="/" className="k-pubhead__logo" aria-label="Keo home">
            <KeoLogo height={30} title={null} />
          </Link>
          <nav aria-label="Main" className="k-pubhead__nav">
            <ul>
              {PUBLIC_NAV.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="k-pubhead__link"
                    aria-current={isActive(pathname, item) ? 'page' : undefined}
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <div className="k-pubhead__actions">
            <Link
              href={me.href}
              className="k-pubhead__link k-pubhead__signin"
              aria-current={isActive(pathname, me) ? 'page' : undefined}
            >
              {me.label}
            </Link>
            {offerDemo && (
              <LinkButton href={DEMO.href} size="sm" variant="secondary" aria-label={DEMO.label}>
                <span className="k-pubhead__create-long" aria-hidden>
                  {DEMO.label}
                </span>
                <span className="k-pubhead__create-short" aria-hidden>
                  Demo
                </span>
              </LinkButton>
            )}
            <button
              ref={toggle}
              type="button"
              className="k-icon-btn k-pubhead__toggle"
              aria-expanded={open}
              aria-controls={menuId}
              aria-label={open ? 'Close menu' : 'Open menu'}
              onClick={() => setOpen((o) => !o)}
            >
              {open ? <X aria-hidden size={22} /> : <Menu aria-hidden size={22} />}
            </button>
          </div>
        </div>
      </header>
      <nav id={menuId} aria-label="Menu" className="k-pubhead__menu" hidden={!open}>
        <ul>
          {links.map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                className="k-pubhead__menu-link"
                aria-current={isActive(pathname, item) ? 'page' : undefined}
                onClick={() => setOpen(false)}
              >
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
