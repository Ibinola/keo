// Typed navigation definitions for the public and authenticated-style shells. Every href here is
// a route that exists in src/app; test/navigation.test.ts keeps it that way.
import {
  Activity,
  CirclePlus,
  CircleUserRound,
  House,
  LayoutList,
  type LucideIcon,
} from 'lucide-react';

export type PublicPath =
  '/' | '/how-it-works' | '/faq' | '/sign-in' | '/demo' | '/start' | '/evidence' | '/about-demo';
export type AppPath = '/home' | '/collections' | '/create' | '/activity' | '/profile';

export interface NavItem<P extends string> {
  readonly href: P;
  readonly label: string;
  readonly icon?: LucideIcon;
  /** `exact` for leaf pages; `prefix` also matches child routes (e.g. /collections/abc). */
  readonly match: 'exact' | 'prefix';
}

export const PUBLIC_NAV: readonly NavItem<PublicPath>[] = [
  { href: '/how-it-works', label: 'How it works', match: 'exact' },
  { href: '/faq', label: 'FAQ', match: 'exact' },
];

export const SIGN_IN: NavItem<PublicPath> = { href: '/sign-in', label: 'Sign in', match: 'exact' };

/** Primary public call to action: the hands-on simulated run needs no account or test funds. */
export const DEMO: NavItem<PublicPath> = { href: '/start', label: 'Try the demo', match: 'exact' };

/** For judges and reviewers: the entry page and what it leads to. Shown in the footer. */
export const REVIEW_NAV: readonly NavItem<PublicPath>[] = [
  { href: '/evidence', label: 'Testnet transactions', match: 'exact' },
  { href: '/about-demo', label: 'About this demo', match: 'exact' },
];

/** Primary call to action in the app shell. */
export const CREATE: NavItem<AppPath> = {
  href: '/create',
  label: 'Create a collection',
  icon: CirclePlus,
  match: 'prefix',
};

/** Bottom navigation (mobile) and sidebar (tablet and desktop) share one definition. */
export const APP_NAV: readonly NavItem<AppPath>[] = [
  { href: '/home', label: 'Home', icon: House, match: 'exact' },
  { href: '/collections', label: 'Collections', icon: LayoutList, match: 'prefix' },
  { href: '/create', label: 'Create', icon: CirclePlus, match: 'prefix' },
  { href: '/activity', label: 'Activity', icon: Activity, match: 'prefix' },
  { href: '/profile', label: 'Profile', icon: CircleUserRound, match: 'prefix' },
];

/** Contextual page titles for the authenticated-style header. */
export const APP_TITLES: Record<AppPath, string> = {
  '/home': 'Home',
  '/collections': 'Collections',
  '/create': 'Create a collection',
  '/activity': 'Activity',
  '/profile': 'Profile',
};

export function isActive(pathname: string, item: NavItem<string>): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (item.match === 'exact') return path === item.href;
  return path === item.href || path.startsWith(`${item.href}/`);
}

export function appTitle(pathname: string): string {
  const hit = APP_NAV.find((i) => isActive(pathname, i));
  return hit ? APP_TITLES[hit.href] : 'Keo';
}
