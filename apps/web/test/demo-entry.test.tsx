// The way into the demo (D80): one obvious thing to press, a named made-up person instead of
// "not signed in", and one guide that says whose turn it is.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { PathnameContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import Start from '../src/app/(public)/start/page';
import { AppChrome } from '../src/components/shell/Chrome';
import { PublicHeader } from '../src/components/shell/PublicHeader';
import { AccountProvider } from '../src/lib/account';
import type { Draft, DraftInput } from '../src/lib/draft';
import { ctxForDraft, emptyPart } from '../src/lib/participation';
import { exampleInput, friendPays, guideFor, othersTurn, payOut } from '../src/lib/practice';

const router = {} as ComponentProps<typeof AppRouterContext.Provider>['value'];
const render = (
  node: React.ReactNode,
  account: { id: string; displayName: string } | null = null,
  path = '/start',
) =>
  renderToStaticMarkup(
    <AppRouterContext.Provider value={router}>
      <PathnameContext.Provider value={path}>
        <AccountProvider account={account}>{node}</AccountProvider>
      </PathnameContext.Provider>
    </AppRouterContext.Provider>,
  );
const text = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const hrefs = (h: string) => [...h.matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => m[1]);

test('the start page has one main action, and everything else stays one tap away', () => {
  const html = render(<Start />);
  const primary = [...html.matchAll(/<(a|button)[^>]*k-btn--primary.*?<\/\1>/gs)].map((m) =>
    text(m[0]).trim(),
  );
  assert.deepEqual(primary, ['Start with the birthday']);
  assert.match(html, /<a class="k-tap" href="\/create">Use an empty form<\/a>/);
  for (const to of ['/create', '/evidence', '/c/demo-wedding', '/demo', '/home', '/about-demo'])
    assert.equal(hrefs(html).filter((h) => h === to).length, 1, to);
});

test('practice introduces the three roles and explains where the links work', () => {
  const t = text(render(<Start />));
  assert.match(t, /Try it with Amaka’s birthday/);
  assert.match(t, /Dorcas sets it up.*Amaka accepts.*A friend opens the link and contributes/);
  assert.match(t, /This practice and its links work only in this browser/);
});

test('an account cannot start or resume a practice collection', () => {
  const html = render(<Start />, { id: 'signed-in', displayName: 'Ada' });
  assert.match(text(html), /signed in as Ada/);
  assert.ok(hrefs(html).includes('/profile'));
  assert.ok(!hrefs(html).includes('/create'));
  assert.doesNotMatch(html, /Start with the birthday|Start over|k-start__cast/);
});

test('the start page keeps simulated and recorded apart', () => {
  const t = text(render(<Start />));
  assert.match(t, /Simulated No account, wallet or money needed\. No transaction is made/);
  assert.match(t, /Recorded on Testnet The same steps .*Your run does not create them\./);
  assert.ok(t.indexOf('Simulated') < t.indexOf('Recorded on Testnet'));
});

test('the header offers the demo, except where it would compete with the page', () => {
  const offers = (path: string) =>
    /k-btn[^>]*href="\/start"/.test(render(<PublicHeader pathname={path} />));
  for (const path of ['/', '/how-it-works', '/faq', '/evidence', '/demo'])
    assert.equal(offers(path), true, path);
  for (const path of ['/start', '/invite', '/invite/demo-abc-1', '/sign-in', '/beta'])
    assert.equal(offers(path), false, path);
});

test('signed out, the app names the made-up person it greets and still offers sign-in', () => {
  for (const path of ['/home', '/collections', '/create', '/activity']) {
    const html = render(<AppChrome>page</AppChrome>, null, path);
    const t = text(html);
    assert.doesNotMatch(t, /not signed in/i, path);
    assert.match(t, /Dorcas\s+Demo account/, path);
    assert.ok(hrefs(html).includes('/sign-in'), path);
  }
});

test('signed in, the app names the account once and never calls it a demo', () => {
  const html = render(<AppChrome>page</AppChrome>, { id: 'a1', displayName: 'Ngozi' }, '/home');
  assert.match(text(html), /Ngozi\s+Signed in/);
  assert.doesNotMatch(text(html), /Demo account|Dorcas/);
  assert.ok(!hrefs(html).includes('/sign-in'));
  // Profile is reachable exactly once, alongside the two primary links.
  const topbar = /<header class="k-shell__topbar">.*?<\/header>/s.exec(html)![0];
  assert.deepEqual(hrefs(topbar), ['/home', '/collections', '/activity', '/create', '/profile']);
  assert.equal(hrefs(html).filter((h) => h === '/profile').length, 1);
});

// ----------------------------------------------------------------------------------- the guide

const NOW = Date.parse('2026-12-22T10:00:00Z');
const iso = new Date(NOW).toISOString();
const draft = (state: Draft['state'], input: Partial<DraftInput> = {}, more = {}): Draft =>
  ({
    v: 1,
    id: 'abcdef123',
    createdAt: iso,
    updatedAt: iso,
    revision: 1,
    state,
    step: 4,
    input: { ...exampleInput('Africa/Lagos', NOW), ...input },
    frozen: {
      amountBase: '12500000',
      goalBase: '0',
      deadlineUnix: NOW / 1000 + 14 * 86_400,
      termsHash: 'ab'.repeat(32),
    },
    invitation: { sentAt: iso, expiresAt: iso, round: 1 },
    ...more,
  }) as Draft;

test('the guide tells one person what to do and everyone else who is next', () => {
  const says = (d: Draft, part = emptyPart()) => {
    const g = guideFor(d, part);
    return [g.who, g.text, g.next];
  };
  assert.deepEqual(says(draft('invitation_pending')), [
    'recipient',
    'Read the terms and accept.',
    'Next, Amaka reads the terms and accepts.',
  ]);
  assert.deepEqual(says(draft('accepted')), [
    'organizer',
    'Enter the check code from Amaka’s screen, then open the collection.',
    'Next, Dorcas opens the collection so people can pay.',
  ]);
  const active = draft('active');
  const ctx = ctxForDraft(active)!;
  assert.deepEqual(says(active), [
    'contributor',
    'Pay into the collection.',
    'Next, a contributor pays into the collection.',
  ]);
  const paid = friendPays(ctx, emptyPart(), 'one', iso);
  assert.deepEqual(says(active, paid), [
    'organizer',
    'Send the money to Amaka.',
    'Next, Dorcas sends the money to Amaka.',
  ]);
  const out = payOut(ctx, paid, 'organizer', 'p1', new Date(NOW));
  assert.match(says(active, out)[1]!, /^You finished\./);
  // Switching is the one next step only while the run waits for someone else (D83).
  const waits = (d: Draft, part = emptyPart()) =>
    (['organizer', 'recipient', 'contributor'] as const).filter((p) =>
      othersTurn(guideFor(d, part), p),
    );
  assert.deepEqual(waits(draft('invitation_pending')), ['organizer', 'contributor']);
  assert.deepEqual(waits(active), ['organizer', 'recipient']);
  assert.deepEqual(waits(active, paid), ['recipient', 'contributor']);
  assert.deepEqual(waits(active, out), []);
});

test('nobody is told to do another person’s step', () => {
  const states = ['invitation_pending', 'acceptance_pending', 'accepted', 'active'] as const;
  for (const state of states)
    for (const recipientKind of ['other', 'self'] as const) {
      if (recipientKind === 'self' && state === 'invitation_pending') continue; // no invitation
      const g = guideFor(draft(state, { recipientKind }), emptyPart());
      assert.notEqual(g.next, g.text, `${state} (${recipientKind})`);
      assert.match(g.next, /^Next, /, `${state} (${recipientKind})`);
    }
});

test('before anything is typed, the guide points at the form and nothing else', () => {
  const g = guideFor(null, emptyPart());
  assert.deepEqual(
    [g.done, g.who, g.text],
    [0, 'organizer', 'Set up the collection in four short steps.'],
  );
});
