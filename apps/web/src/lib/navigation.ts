// Typed navigation definitions for the public and authenticated-style shells. Every href here is
// a route that exists in src/app; test/navigation.test.ts keeps it that way.
export type PublicPath =
  | '/'
  | '/beta'
  | '/how-it-works'
  | '/faq'
  | '/sign-in'
  | '/demo'
  | '/start'
  | '/evidence'
  | '/about-demo';
export type AppPath = '/home' | '/collections' | '/create' | '/activity' | '/profile';

export interface NavItem<P extends string> {
  readonly href: P;
  readonly label: string;
  /** `exact` for leaf pages; `prefix` also matches child routes (e.g. /collections/abc). */
  readonly match: 'exact' | 'prefix';
}

export const PUBLIC_NAV: readonly NavItem<PublicPath>[] = [
  { href: '/how-it-works', label: 'How it works', match: 'exact' },
  { href: '/faq', label: 'FAQ', match: 'exact' },
  { href: '/beta', label: 'Beta by invitation', match: 'exact' },
];

export const SIGN_IN: NavItem<PublicPath> = { href: '/sign-in', label: 'Sign in', match: 'exact' };

/** Primary public call to action: the hands-on simulated run needs no account or test funds. */
export const DEMO: NavItem<PublicPath> = { href: '/start', label: 'Try the demo', match: 'exact' };

/** For judges and reviewers: the entry page and what it leads to. Shown in the footer. */
export const REVIEW_NAV: readonly NavItem<PublicPath>[] = [
  { href: '/evidence', label: 'Testnet transactions', match: 'exact' },
  { href: '/about-demo', label: 'About this demo', match: 'exact' },
];

export const HOME: NavItem<AppPath> = { href: '/home', label: 'Home', match: 'exact' };
export const PROFILE: NavItem<AppPath> = { href: '/profile', label: 'Profile', match: 'prefix' };
export const CREATE: NavItem<AppPath> = {
  href: '/create',
  label: 'Create a collection',
  match: 'prefix',
};

export const APP_NAV: readonly NavItem<AppPath>[] = [
  { href: '/collections', label: 'Collections', match: 'prefix' },
  { href: '/activity', label: 'Activity', match: 'prefix' },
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
  const hit = [HOME, ...APP_NAV, CREATE, PROFILE].find((i) => isActive(pathname, i));
  return hit ? APP_TITLES[hit.href] : 'Keo';
}
