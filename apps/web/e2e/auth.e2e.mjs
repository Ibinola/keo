// Prompt 14 browser test: passkey account journeys against the PRODUCTION build, using Chrome's
// DevTools VIRTUAL authenticator (CTAP2, internal, resident keys, user verification). This is
// automated evidence only; it is NOT real-device (Touch ID) evidence.
//
// Usage: npm run build && npm run test:e2e   (needs Google Chrome; starts its own server on
// port 3200 with a throwaway database at .local/e2e, removed before and after the run).
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');
const WEB = resolve(ROOT, 'apps', 'web');
const PORT = 3200;
const BASE = `http://localhost:${PORT}`;
const DB_DIR = '.local/e2e';
const results = [];
let serverLog = '';

function startServer() {
  const child = spawn(
    resolve(ROOT, 'node_modules', '.bin', 'next'),
    ['start', '-p', String(PORT)],
    {
      cwd: WEB,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        KEO_APP_ENV: 'local',
        KEO_PGLITE_DIR: DB_DIR,
        KEO_WEBAUTHN_ORIGINS: BASE,
        DATABASE_URL: '',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true, // own process group, so stop() also ends next-server's child process
    },
  );
  child.stdout.on('data', (d) => (serverLog += d));
  child.stderr.on('data', (d) => (serverLog += d));
  return child;
}

async function waitUp() {
  for (let i = 0; i < 120; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch {
      /* not yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('server did not start');
}

async function stop(child) {
  if (child.exitCode !== null) return;
  const exited = new Promise((r) => child.once('exit', () => r('exited')));
  process.kill(-child.pid, 'SIGTERM');
  // next start may keep serving open keep-alive connections after SIGTERM (seen on Linux CI).
  // After 10 s the process group is killed: a restart after a hard stop must still keep the data.
  const how = await Promise.race([
    exited,
    new Promise((r) => setTimeout(() => r('timeout'), 10_000)),
  ]);
  if (how === 'timeout') {
    console.log('  (server did not stop within 10 s of SIGTERM; killed)');
    process.kill(-child.pid, 'SIGKILL');
    await exited;
  }
  // Wait until the port is free so a restart never talks to the old process.
  for (let i = 0; i < 40; i++) {
    try {
      await fetch(`${BASE}/api/health`);
    } catch {
      // Port closed; give the old process time to release the embedded database (PGlite is
      // single-process: two servers must never open the same directory at once).
      await new Promise((r) => setTimeout(r, 2000));
      return;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('old server still answering');
}

async function step(name, fn) {
  try {
    await fn();
    results.push(['ok', name]);
    console.log(`ok - ${name}`);
  } catch (e) {
    results.push(['FAIL', name, e]);
    console.log(
      `not ok - ${name}\n  ${String(e?.message ?? e)
        .split('\n')
        .slice(0, 6)
        .join('\n  ')}`,
    );
  }
}

/** A browser context with its own virtual platform authenticator. */
async function person(browser) {
  const context = await browser.newContext({ baseURL: BASE });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return { context, page, cdp, authenticatorId };
}

async function createAccount(p, name, next = '') {
  await p.page.goto(`/sign-in?mode=create${next ? `&next=${encodeURIComponent(next)}` : ''}`);
  await p.page.getByLabel('Your name').fill(name);
  await p.page.getByRole('button', { name: 'Continue with a passkey' }).click();
  await p.page.waitForURL((u) => !u.pathname.startsWith('/sign-in'), { timeout: 20_000 });
}

async function signIn(p, next = '') {
  await p.page.goto(`/sign-in${next ? `?next=${encodeURIComponent(next)}` : ''}`);
  await p.page.getByRole('button', { name: 'Continue with a passkey' }).click();
  await p.page.waitForURL((u) => !u.pathname.startsWith('/sign-in'), { timeout: 20_000 });
}

/** Same-origin API call from the page (real cookies, real CSRF header). */
const call = (page, path, method = 'GET', body) =>
  page.evaluate(
    async ([path, method, body]) => {
      const r = await fetch(path, {
        method,
        headers:
          method === 'GET' ? {} : { 'content-type': 'application/json', 'x-keo-request': '1' },
        body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
      });
      return { status: r.status, body: await r.json().catch(() => null) };
    },
    [path, method, body],
  );

const future = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 16);
const draftBody = (id, title) => ({
  v: 1,
  id,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  revision: 1,
  state: 'draft',
  step: 4,
  input: {
    title,
    description: '',
    occasion: 'Wedding',
    expectedMembers: '20',
    deadlineLocal: future,
    timeZone: 'Africa/Lagos',
    type: 'minimum',
    currency: 'NGN',
    amount: '2000',
    goal: '',
    recipientKind: 'other',
    recipientName: 'Nafiu',
    acknowledged: true,
  },
});

async function noOverflow(page, path) {
  for (const width of [320, 375, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(path);
    if (path === '/create') {
      const labels = page.locator('.k-create-progress__name');
      await labels.first().waitFor();
      await page.evaluate(() => document.fonts.ready);
      assert.equal(await labels.count(), 4);
      const split = await labels.evaluateAll((nodes) =>
        nodes
          .filter(
            (n) =>
              n.getBoundingClientRect().height >
              parseFloat(window.getComputedStyle(n).lineHeight) + 1,
          )
          .map((n) => n.textContent),
      );
      assert.deepEqual(split, [], 'split progress labels at ' + width);
    }
    const over = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    assert.ok(over <= 0, `${path} overflows by ${over}px at ${width}px`);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}

// ------------------------------------------------------------------ run
rmSync(resolve(ROOT, DB_DIR), { recursive: true, force: true });
try {
  await fetch(`${BASE}/api/health`);
  throw new Error(`port ${PORT} is already in use; stop that server first`);
} catch (e) {
  if (String(e?.message).startsWith('port')) throw e;
}
let server = startServer();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  await waitUp();
  const dorcas = await person(browser);
  const { page } = dorcas;
  let draftCollection = null;

  await step('public routes and the demo work signed out', async () => {
    for (const path of ['/', '/how-it-works', '/faq', '/demo', '/c/demo-wedding', '/sign-in']) {
      const r = await page.goto(path);
      assert.equal(r.status(), 200, path);
    }
    await page.goto('/home');
    await page.getByText('Demo user · made-up examples').waitFor();
  });

  await step(
    'protected routes send a signed-out visitor to sign in with a safe return path',
    async () => {
      await page.goto('/profile');
      assert.equal(new URL(page.url()).pathname, '/sign-in');
      assert.equal(new URL(page.url()).searchParams.get('next'), '/profile');
      await page.getByText('Your profile belongs to your Keo account.').waitFor();
      const api = await call(page, '/api/drafts');
      assert.equal(api.status, 401);
    },
  );

  await step('create an account with a passkey and return to the intended page', async () => {
    await createAccount(dorcas, 'Dorcas', '/profile');
    assert.equal(new URL(page.url()).pathname, '/profile');
    await page.getByRole('heading', { name: 'Profile' }).waitFor();
    assert.equal(await page.getByLabel('Name').inputValue(), 'Dorcas');
    await page.getByText('Not set up yet').waitFor(); // wallet pending, no address
  });

  await step(
    'the session cookie is HttpOnly, SameSite=Lax and never readable by scripts',
    async () => {
      const cookies = await dorcas.context.cookies();
      const s = cookies.find((c) => c.name === 'keo_session');
      assert.ok(s, 'session cookie');
      assert.equal(s.httpOnly, true);
      assert.equal(s.sameSite, 'Lax');
      assert.equal(
        cookies.find((c) => c.name === 'keo_ceremony'),
        undefined,
        'ceremony cookie cleared',
      );
      const visible = await page.evaluate(() => [document.cookie, JSON.stringify(localStorage)]);
      assert.ok(!visible[0].includes('keo_session'));
      assert.ok(!visible[1].includes(s.value));
    },
  );

  await step('state changes need the configured origin and the Keo header', async () => {
    const evil = await dorcas.context.request.post(`${BASE}/api/account`, {
      headers: {
        origin: 'https://evil.example',
        'content-type': 'application/json',
        'x-keo-request': '1',
      },
      data: { displayName: 'Hacked' },
    });
    assert.equal(evil.status(), 403);
    const noHeader = await dorcas.context.request.post(`${BASE}/api/account`, {
      headers: { origin: BASE, 'content-type': 'application/json' },
      data: { displayName: 'Hacked' },
    });
    assert.equal(noHeader.status(), 403);
    const form = await dorcas.context.request.post(`${BASE}/api/auth/logout`, {
      headers: {
        origin: BASE,
        'content-type': 'application/x-www-form-urlencoded',
        'x-keo-request': '1',
      },
      data: 'everywhere=true',
    });
    assert.equal(form.status(), 403);
    await page.goto('/profile');
    assert.equal(await page.getByLabel('Name').inputValue(), 'Dorcas');
  });

  await step('an account draft is saved to the account and shown in its collections', async () => {
    const r = await call(page, '/api/drafts', 'POST', {
      draft: draftBody('e2ewed01', "Nafiu's wedding"),
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const r2 = await call(page, '/api/drafts', 'POST', {
      draft: draftBody('e2ewed02', 'Choir travel fund'),
    });
    assert.equal(r2.status, 201);
    await page.goto('/collections');
    await page.getByText("Nafiu's wedding").first().waitFor();
    await page.getByText('Saved to your Keo account.').waitFor();
    // The account view never mixes in the demonstration examples.
    assert.equal(await page.getByText('Demo user · made-up examples').count(), 0);
    await page.goto('/create');
    await page.getByText('Drafts are saved to your Keo account.').waitFor();
  });

  await step(
    'locking terms creates a collection record owned by the account (off-chain only)',
    async () => {
      const r = await call(page, '/api/drafts/e2ewed01/lock', 'POST', { expectedRevision: 1 });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.ok, true);
      draftCollection = r.body.collectionId;
      const res = await page.goto(`/collections/${draftCollection}`);
      assert.equal(res.status(), 200, page.url());
      await page.getByText('Terms locked').first().waitFor();
      await page.getByText('Nothing has been sent').waitFor();
      const again = await call(page, '/api/drafts/e2ewed01/lock', 'POST', { expectedRevision: 1 });
      assert.equal(again.body.collectionId, draftCollection, 'idempotent');
    },
  );

  await step(
    'the create form saves to the account and locks terms from the review step',
    async () => {
      await page.goto('/create');
      await page.getByLabel('Collection title').fill('Ward thanksgiving');
      await page.getByRole('button', { name: 'Save draft' }).click();
      await page.waitForURL((u) => u.searchParams.has('draft'));
      await page.getByText('Saved to your Keo account', { exact: true }).waitFor();
      await page.goto('/collections');
      await page.getByText('Ward thanksgiving').first().waitFor();
      const r = await call(page, '/api/drafts', 'POST', {
        draft: draftBody('e2ewed03', 'Youth retreat'),
      });
      assert.equal(r.status, 201);
      await page.goto('/create?draft=e2ewed03&step=4');
      await page.getByRole('button', { name: 'Lock terms and save' }).click();
      await page.waitForURL((u) => /^\/collections\/[0-9a-f-]{36}$/.test(u.pathname));
      await page.getByRole('heading', { name: 'Youth retreat' }).waitFor();
      await page.getByText('Terms locked').first().waitFor();
    },
  );

  await step('the draft and session survive a server restart', async () => {
    await stop(server);
    server = startServer();
    await waitUp();
    await page.goto('/collections');
    await page.getByText('Choir travel fund').waitFor();
    await page.getByText("Nafiu's wedding").first().waitFor();
  });

  await step('sign out ends the session and clears account data from the screen', async () => {
    await page.goto('/profile');
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await page.waitForURL((u) => u.pathname === '/sign-in');
    await page.goto('/home');
    await page.getByText('Demo user · made-up examples').waitFor();
    assert.equal(await page.getByText('Choir travel fund').count(), 0);
    const api = await call(page, '/api/drafts');
    assert.equal(api.status, 401);
    await page.goto('/profile');
    assert.equal(new URL(page.url()).pathname, '/sign-in');
  });

  await step(
    'returning sign-in with the same passkey recovers the same account and drafts',
    async () => {
      await signIn(dorcas, '/collections');
      assert.equal(new URL(page.url()).pathname, '/collections');
      await page.getByText('Choir travel fund').waitFor();
      await page.goto('/home');
      await page.getByRole('heading', { name: /, Dorcas$/ }).waitFor();
    },
  );

  await step('an unsafe return address falls back to home', async () => {
    await page.goto('/profile');
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await page.waitForURL((u) => u.pathname === '/sign-in');
    await signIn(dorcas, 'https://evil.example/steal');
    assert.equal(new URL(page.url()).origin, BASE);
    assert.equal(new URL(page.url()).pathname, '/home');
  });

  await step('a cancelled passkey prompt signs nobody in and explains what happened', async () => {
    await page.goto('/profile');
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await page.waitForURL((u) => u.pathname === '/sign-in');
    await dorcas.cdp.send('WebAuthn.setUserVerified', {
      authenticatorId: dorcas.authenticatorId,
      isUserVerified: false,
    });
    await page.getByRole('button', { name: 'Continue with a passkey' }).click();
    await page.getByText('Sign-in was cancelled or timed out').waitFor({ timeout: 20_000 });
    assert.equal((await call(page, '/api/auth/session')).body.signedIn, false);
    await dorcas.cdp.send('WebAuthn.setUserVerified', {
      authenticatorId: dorcas.authenticatorId,
      isUserVerified: true,
    });
    await page.getByRole('button', { name: 'Continue with a passkey' }).click();
    await page.waitForURL((u) => u.pathname === '/home');
  });

  await step('a different person on another device sees none of Dorcas’s data', async () => {
    const yusuf = await person(browser);
    await createAccount(yusuf, 'Yusuf');
    const drafts = await call(yusuf.page, '/api/drafts');
    assert.equal(drafts.status, 200);
    assert.equal(drafts.body.drafts.length, 0);
    const r = await yusuf.page.goto(`/collections/${draftCollection}`);
    assert.equal(r.status(), 404);
    // Changing an id in the URL or API reveals nothing either.
    const write = await call(yusuf.page, '/api/drafts/e2ewed02', 'PUT', {
      draft: draftBody('e2ewed02', 'Hijacked'),
      expectedRevision: 1,
    });
    assert.equal(write.status, 404);
    const lock = await call(yusuf.page, '/api/drafts/e2ewed02/lock', 'POST', {
      expectedRevision: 1,
    });
    assert.equal(lock.status, 404);
    await yusuf.context.close();
    await page.goto('/collections');
    await page.getByText('Choir travel fund').waitFor();
    assert.equal(await page.getByText('Hijacked').count(), 0);
  });

  await step('a second person with the SAME name is a separate account', async () => {
    const other = await person(browser);
    await createAccount(other, 'Dorcas');
    const d = await call(other.page, '/api/drafts');
    assert.equal(d.body.drafts.length, 0);
    assert.equal((await other.page.goto(`/collections/${draftCollection}`)).status(), 404);
    await other.context.close();
  });

  await step(
    'switching accounts on one browser: the next person never sees the previous one',
    async () => {
      // Dorcas signs out; a new person signs up in the same browser context.
      await page.goto('/profile');
      await page.getByRole('button', { name: 'Sign out', exact: true }).click();
      await page.waitForURL((u) => u.pathname === '/sign-in');
      await createAccount(dorcas, 'Amina');
      await page.goto('/collections');
      await page.getByText('Saved to your Keo account.').waitFor();
      assert.equal(await page.getByText('Choir travel fund').count(), 0);
      assert.equal((await page.goto(`/collections/${draftCollection}`)).status(), 404);
    },
  );

  await step('no horizontal overflow at 320, 375, 390 and 1440 px', async () => {
    for (const path of [
      '/sign-in',
      '/sign-in?mode=create',
      '/profile',
      '/home',
      '/collections',
      '/create',
    ])
      await noOverflow(page, path);
  });
} finally {
  await browser.close();
  await stop(server);
  rmSync(resolve(ROOT, DB_DIR), { recursive: true, force: true });
}

const failed = results.filter((r) => r[0] === 'FAIL');
console.log(
  `\n${results.length - failed.length} passed, ${failed.length} failed (virtual authenticator)`,
);
if (failed.length) {
  console.log(serverLog.slice(-4000));
  process.exit(1);
}
