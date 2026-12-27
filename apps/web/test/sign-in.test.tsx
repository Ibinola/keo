// Sign-in is one action (D81): say what will happen, show one button, and keep the rest behind one
// question. What Keo cannot do yet (recover a lost passkey) is said before an account exists.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { describeFailure, SignInPanel } from '../src/components/auth/SignInPanel';

const router = {} as ComponentProps<typeof AppRouterContext.Provider>['value'];
const panel = (mode: 'signin' | 'create', reason: string | null = null) =>
  renderToStaticMarkup(
    <AppRouterContext.Provider value={router}>
      <SignInPanel initialMode={mode} next="/home" reason={reason} />
    </AppRouterContext.Provider>,
  );
const text = (h: string) =>
  h
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const words = (s: string) => s.split(' ').filter(Boolean).length;
const BUTTON = 'Continue with a passkey';

test('signing in is a heading, a sentence and one button', () => {
  const html = panel('signin');
  assert.equal([...html.matchAll(/k-btn--primary/g)].length, 1);
  const before = text(html.slice(0, html.indexOf(BUTTON)));
  assert.match(
    before,
    /^Sign in to Keo Your device checks your fingerprint, face or screen lock\./,
  );
  assert.ok(words(before) <= 30, `${words(before)} words before the button`);
  assert.ok(html.indexOf('k-auth__art') > html.indexOf(BUTTON), 'the picture never pushes it down');
});

test('one question holds the rest, and still says what matters', () => {
  for (const mode of ['signin', 'create'] as const) {
    const html = panel(mode);
    assert.equal([...html.matchAll(/<summary/g)].length, 1, mode);
    const answer = text(html.slice(html.indexOf('<summary')));
    assert.match(answer, /What is a passkey\?/);
    assert.match(answer, /Keo never receives a private key/);
    assert.match(answer, /Keo cannot reset the account/);
    assert.match(answer, /does not approve payments/);
    assert.match(answer, /test network, so no real money moves/);
  }
});

test('the recovery limit is read before an account is created', () => {
  const html = panel('create');
  const limit = html.indexOf('Keo cannot recover a lost passkey yet');
  assert.ok(limit > 0 && limit < html.indexOf(BUTTON));
  assert.match(text(html), /you would need a new account/);
  // Someone who already has an account is not warned again beside the button.
  assert.ok(!panel('signin').includes('Keo cannot recover a lost passkey yet'));
});

test('someone sent here is told why, and that nothing is paid', () => {
  const why = 'This collection is visible only to the people in it.';
  for (const [mode, act] of [
    ['signin', 'Sign in'],
    ['create', 'Create an account'],
  ] as const)
    assert.ok(
      text(panel(mode, why)).includes(
        `${why} ${act} and you will come straight back. Nothing is paid or sent automatically.`,
      ),
      mode,
    );
});

test('a cancelled prompt says that nothing happened, in both modes', () => {
  const cancelled = Object.assign(new Error('x'), { name: 'NotAllowedError' });
  assert.match(describeFailure(cancelled, 'signin').body, /^Nothing changed\. Try again/);
  assert.match(describeFailure(cancelled, 'create').body, /^No account was created\./);
});
