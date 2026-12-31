// Regression tests for Prompt 13B: share links, currency presentation, FAQ content, demo viewers
// and the estimate disclosure.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildShareUrl, isDeviceLocal, parseOrigin, sharePath } from '../src/lib/share';
import { displayEstimate, estimateExplanation } from '../src/lib/present';
import { FAQ, FAQ_GROUPS, LANDING_FAQ } from '../src/lib/faq';
import { DEMO_CONTRIBUTOR, DEMO_ROLES, demoRole, ROLE_VIEWER } from '../src/lib/viewers';
import { homeData } from '../src/lib/home';
import { EstimatedAmount } from '../src/components/ui/Money';

test('share links come from the configured or current origin, never an invented domain', () => {
  assert.equal(
    buildShareUrl('demo-wedding', 'http://localhost:3000'),
    'http://localhost:3000/c/demo-wedding',
  );
  assert.equal(buildShareUrl('demo-wedding', 'https://keo.app'), 'https://keo.app/c/demo-wedding');
  assert.equal(sharePath('demo-wedding'), '/c/demo-wedding');
  assert.equal(parseOrigin('https://keo.app/'), 'https://keo.app');
  for (const bad of [
    '',
    'ftp://x.y',
    'javascript:alert(1)',
    'https://u:p@x.y',
    'https://x.y/path',
    'https://x.y?q=1',
    'not a url',
    undefined,
  ])
    assert.equal(parseOrigin(bad), null, String(bad));
  for (const code of ['', 'UPPER', '../x', 'a b', '-lead', 'x'.repeat(65)])
    assert.throws(() => buildShareUrl(code, 'http://localhost:3000'), code);
});

test('device-local origins are flagged so the page can say other devices cannot open them', () => {
  for (const o of [
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://[::1]:3000',
    'http://keo.localhost',
  ])
    assert.equal(isDeviceLocal(o), true, o);
  for (const o of ['https://keo.app', 'http://192.168.1.5:3000'])
    assert.equal(isDeviceLocal(o), false, o);
});

test('the minimum shows as ₦2,000 / £1.00 / $1.25 / €1.15 for exactly 1.25 test USDC', () => {
  const h = homeData();
  assert.equal(h.minimum.exact, '1.25 test USDC');
  assert.deepEqual(h.minimum.estimates, {
    NGN: '₦2,000',
    GBP: '£1.00',
    USD: '$1.25',
    EUR: '€1.15',
  });
  assert.equal(h.collected.exact, '33.75 test USDC');
  assert.equal(h.collected.estimates.NGN, '₦54,000');
  assert.equal(displayEstimate(100n, 'GBP'), '£1.00');
  assert.equal(displayEstimate(200000n, 'NGN'), '₦2,000');
});

test('the estimate explanation covers digital dollars, the example rate and the test network', () => {
  for (const c of ['NGN', 'GBP', 'USD', 'EUR'] as const) {
    const e = estimateExplanation(c);
    assert.match(e.digitalDollars, /digital dollar/i);
    assert.match(e.rate, /example rate/i);
    assert.match(e.rate, /not a live exchange rate/i);
    assert.match(e.testnet, /test network/i);
    assert.match(e.testnet, /no real value/i);
  }
  assert.match(estimateExplanation('NGN').rate, /pay out naira/);
});

test('EstimatedAmount keeps the exact settlement visible and discloses the rest accessibly', () => {
  const html = renderToStaticMarkup(
    <EstimatedAmount estimate="₦54,000" settlement="33.75 test USDC" currency="NGN" />,
  );
  assert.match(html, /₦54,000/);
  assert.match(html, /Estimated value/);
  assert.match(html, /33\.75 test USDC/);
  assert.match(html, /What does this mean\?/);
  assert.match(html, /aria-expanded="false"/);
  const controls = /aria-controls="([^"]+)"/.exec(html)?.[1];
  assert.ok(controls, 'button controls the panel');
  assert.match(html, new RegExp(`id="${controls}"[^>]*hidden`));
});

test('FAQ content: unique ids, every required question, a homepage subset', () => {
  const ids = FAQ.map((f) => f.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const f of FAQ) {
    assert.ok(f.group in FAQ_GROUPS, f.id);
    assert.ok(f.a.length > 0 && f.a.every((p) => p.trim()), f.id);
  }
  const qs = FAQ.map((f) => f.q).join('\n');
  for (const needle of [
    /What is Keo/,
    /more or less/,
    /another country/,
    /naira/i,
    /recipient/,
    /real money/,
    /USDC/,
    /Stellar/,
  ])
    assert.match(qs, needle);
  assert.deepEqual(
    LANDING_FAQ.map((f) => f.id),
    ['who-can-send', 'see-amounts', 'more-or-less', 'real-money', 'naira'],
  );
  const all = [...FAQ, ...LANDING_FAQ].flatMap((f) => [...f.a, ...(f.more ?? [])]).join(' ');
  assert.doesNotMatch(all, /insured|guaranteed|regulated by|audited/i, 'no unsupported assurances');
});

test('role-aware demo viewers: organizer Dorcas, recipient Nafiu, a fixture contributor, a visitor with no identity', () => {
  assert.equal(ROLE_VIEWER.organizer?.name, 'Dorcas');
  assert.equal(ROLE_VIEWER.recipient?.name, 'Nafiu');
  assert.equal(ROLE_VIEWER.contributor?.name, DEMO_CONTRIBUTOR);
  assert.equal(ROLE_VIEWER.public, null);
  assert.ok(!['Dorcas', 'Nafiu'].includes(DEMO_CONTRIBUTOR));
  assert.deepEqual(
    DEMO_ROLES.map((r) => r.role),
    ['organizer', 'contributor', 'recipient', 'public'],
  );
  assert.equal(demoRole('recipient').role, 'recipient');
  assert.equal(demoRole('admin').role, 'organizer');
  assert.equal(demoRole(undefined).role, 'organizer');
});

test('type explainers use the approved wording and distinguish asks from what arrives', () => {
  const t = homeData().types;
  assert.match(t.minimum.ask, /Contribute ₦2,000 or more/);
  assert.ok(t.minimum.statuses.some((s) => s.label === 'Reached the minimum'));
  assert.ok(t.minimum.statuses.some((s) => s.label === 'Below minimum'));
  assert.ok(t.minimum.statuses.some((s) => s.label === 'Awaiting contribution'));
  for (const k of ['fixed', 'minimum', 'flexible'] as const) assert.ok(t[k].arrival.length > 0);
});
