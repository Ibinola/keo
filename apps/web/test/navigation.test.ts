import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  APP_NAV,
  HOME,
  PROFILE,
  appTitle,
  CREATE,
  DEMO,
  isActive,
  PUBLIC_NAV,
  REVIEW_NAV,
  SIGN_IN,
} from '../src/lib/navigation';

const app = join(import.meta.dirname, '../src/app');

/** Resolves a path to a page.tsx inside any route group, as Next does. */
function hasPage(path: string): boolean {
  const groups = readdirSync(app).filter((d) => /^\(.+\)$/.test(d));
  const seg = path === '/' ? '' : path;
  return [app, ...groups.map((g) => join(app, g))].some((dir) =>
    existsSync(join(dir, seg, 'page.tsx')),
  );
}

test('every navigation destination is a real route (no dead links)', () => {
  for (const item of [
    ...PUBLIC_NAV,
    ...REVIEW_NAV,
    SIGN_IN,
    DEMO,
    CREATE,
    HOME,
    PROFILE,
    ...APP_NAV,
  ])
    assert.ok(hasPage(item.href), `${item.href} has no page`);
  assert.ok(hasPage('/'));
  assert.ok(existsSync(join(app, '(link)/c/[code]/page.tsx')), 'contribution link route');
  assert.ok(existsSync(join(app, 'api/health/route.ts')), '/api/health preserved');
});

test('the app has two primary destinations with home, create and profile in the header', () => {
  assert.deepEqual(
    APP_NAV.map((i) => i.label),
    ['Collections', 'Activity'],
  );
  assert.deepEqual([HOME.href, CREATE.href, PROFILE.href], ['/home', '/create', '/profile']);
});

test('active state: exact and prefix matching, trailing slashes, no false prefixes', () => {
  const home = HOME;
  const collections = APP_NAV[0]!;
  assert.equal(isActive('/home', home), true);
  assert.equal(isActive('/home/', home), true);
  assert.equal(isActive('/home/x', home), false);
  assert.equal(isActive('/collections/abc', collections), true);
  assert.equal(isActive('/collectionsx', collections), false);
  assert.equal(isActive('/', home), false);
});

test('contextual titles follow the active destination', () => {
  assert.equal(appTitle('/collections/demo'), 'Collections');
  assert.equal(appTitle('/create'), 'Create a collection');
  assert.equal(appTitle('/elsewhere'), 'Keo');
});

test('public navigation: How it works, FAQ and beta, with the demo as the primary action', () => {
  assert.deepEqual(
    PUBLIC_NAV.map((i) => i.href),
    ['/how-it-works', '/faq', '/beta'],
  );
  assert.equal(DEMO.href, '/start');
  assert.equal(DEMO.label, 'Try the demo');
  for (const p of ['/', '/how-it-works', '/faq', '/demo']) assert.ok(hasPage(p), p);
  assert.ok(!existsSync(join(app, 'design/logos')), 'unselected logo concepts removed');
});
