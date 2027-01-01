// Prompt 14 browser test: passkey account journeys against the PRODUCTION build, using Chrome's
// DevTools VIRTUAL authenticator (CTAP2, internal, resident keys, user verification). This is
// automated evidence only; it is NOT real-device (Touch ID) evidence.
//
// Usage: npm run build && npm run test:e2e   (needs Google Chrome; starts its own server on
// port 3200 (or KEO_E2E_PORT) with its own new database in .local, removed after the run).
//
// Offline by default: the chain secrets are blanked, so every network step must fail closed.
// KEO_E2E_TESTNET=1 (with FEE_SPONSOR_SECRET, KEO_ENVELOPE_KEY and, only with KEO_E2E_GRANT=refused
// or confirmed, TEST_FUNDS_TREASURY_SECRET in the environment; otherwise the treasury is blanked) also runs the real Stellar Testnet journey:
// wallets, invitation, acceptance, check code, revocation, activation and a self-collection.
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createDemoDatabase } from '../../../scripts/demo-db.mjs';
import { portIsFree } from '../../../scripts/demo-env.mjs';
import { startRates } from './rates.mjs';
import { BROWSER, startServer, withCleanup } from './suite-process.mjs';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');
const WEB = resolve(ROOT, 'apps', 'web');
const PORT = Number(process.env.KEO_E2E_PORT ?? 3200); // override when 3200 is taken
const BASE = `http://localhost:${PORT}`;
// Optional: run the app server on PostgreSQL (the hosted engine, D55) instead of PGlite. A fresh
// throwaway database is created on that server for this run and dropped afterwards.
const PG_URL = process.env.KEO_E2E_DATABASE_URL ?? '';
let pgDatabaseUrl = '';
async function pgAdmin(sql) {
  const { default: pg } = await import('pg');
  const c = new pg.Client({ connectionString: PG_URL });
  await c.connect();
  try {
    await c.query(sql);
  } finally {
    await c.end();
  }
}
const PG_DB = `keo_e2e_${randomBytes(8).toString('hex')}`;
const TESTNET = process.env.KEO_E2E_TESTNET === '1';
const evidence = [];
const results = [];
let serverLog = '';

let rates; // the stand-in exchange rate provider
function startKeo(dir) {
  const server = startServer(
    resolve(ROOT, 'node_modules', '.bin', 'next'),
    ['start', '-p', String(PORT)],
    {
      cwd: WEB,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        KEO_APP_ENV: 'local',
        KEO_PGLITE_DIR: dir,
        KEO_WEBAUTHN_ORIGINS: BASE,
        KEO_RATES: 'on',
        KEO_RATES_URL: rates.url,
        DATABASE_URL: pgDatabaseUrl,
        KEO_DATABASE_TLS: pgDatabaseUrl ? 'off' : '',
        ...(TESTNET
          ? // The server also reads apps/web/.env.local, so the treasury is blanked explicitly
            // unless a grant outcome was requested: the test's mode must match the server's.
            process.env.KEO_E2E_GRANT
            ? {}
            : { TEST_FUNDS_TREASURY_SECRET: '' }
          : { FEE_SPONSOR_SECRET: '', TEST_FUNDS_TREASURY_SECRET: '', KEO_ENVELOPE_KEY: '' }),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  for (const s of [server.child.stdout, server.child.stderr]) s.on('data', (d) => (serverLog += d));
  return server;
}

/**
 * Stops the server before a restart. `next start` may keep serving open keep-alive connections
 * after SIGTERM (seen on Linux CI); it is then killed: a restart must still keep the data.
 */
async function stopForRestart(server) {
  if ((await server.stop()) === 'killed')
    console.log('  (server did not stop within 10 s of SIGTERM; killed)');
  for (let i = 0; !(await portIsFree(PORT)); i++) {
    if (i > 40) throw new Error('old server still answering');
    await new Promise((r) => setTimeout(r, 250));
  }
  // PGlite is single-process: two servers must never open the same directory at once.
  await new Promise((r) => setTimeout(r, 2000));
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

/** A draft as saved after its organizer saw the test USDC figures, and those figures (D73). */
const withFigures = async (page, draft) => {
  const { type, currency, amount, goal, expectedMembers } = draft.input;
  const r = await call(page, '/api/drafts/figures', 'POST', {
    ...{ type, currency, amount, goal, expectedMembers },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const { rate, amountBase, goalBase } = r.body;
  draft.input.rateId = rate.id;
  return { draft, confirmed: { amountBase, goalBase } };
};

// Clicks "Check now" with the check request held back, so the busy state is observed
// deterministically (no fixed waits): the status line names the check, every other panel action
// is disabled, and once the response arrives the panel reports ready again.
async function checkNow(page, T = 150_000) {
  let open;
  const gate = new Promise((r) => (open = r));
  const handler = async (route) => {
    const req = route.request();
    if (req.method() === 'POST' && req.postData()?.includes('"action":"check"')) await gate;
    await route.continue();
  };
  await page.route('**/api/collections/*/contributions', handler);
  try {
    if (!(await page.getByRole('button', { name: 'Check now' }).isVisible()))
      await page.getByText('Verification details').click();
    await page.getByRole('button', { name: 'Check now' }).first().click();
    const panel = page.locator('[data-panel-state]').first();
    await page.locator('[data-panel-state="busy"]').first().waitFor({ timeout: T });
    assert.match(
      await panel.getByRole('status').first().innerText(),
      /Checking the collection on the Stellar test network/,
    );
    for (const name of ['Review payment', 'Review payout', 'Approve with passkey']) {
      for (const b of await page.getByRole('button', { name }).all())
        assert.equal(await b.isDisabled(), true, `${name} must be disabled during a check`);
    }
  } finally {
    open();
  }
  await page.locator('[data-panel-state="ready"]').first().waitFor({ timeout: T });
  await page.unroute('**/api/collections/*/contributions', handler);
}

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

const shoot = (page, name) =>
  process.env.KEO_E2E_SHOTS
    ? page.screenshot({ path: `${process.env.KEO_E2E_SHOTS}/${name}.png`, fullPage: true })
    : null;

// ------------------------------------------------------------------ run
if (!(await portIsFree(PORT))) throw new Error(`port ${PORT} is already in use; set KEO_E2E_PORT`);
await withCleanup(async (own) => {
  const db = createDemoDatabase(ROOT, PORT, undefined, 'e2e');
  own(db.remove, db.remove);
  if (PG_URL) {
    // `create database` fails on a name that exists, so only a database made here is ever dropped.
    let made = false;
    const creating = pgAdmin(`create database ${PG_DB}`).then(() => (made = true));
    own(async () => {
      await creating.catch(() => undefined);
      if (made) await pgAdmin(`drop database if exists ${PG_DB} with (force)`);
    });
    await creating;
    const u = new URL(PG_URL);
    u.pathname = `/${PG_DB}`;
    pgDatabaseUrl = u.toString();
    console.log('database: PostgreSQL (throwaway database for this run)');
  }
  rates = await startRates();
  own(rates.close);
  const start = () => {
    const s = startKeo(db.dir);
    own(s.stop, s.kill);
    return s;
  };
  let server = start();
  const browser = await chromium.launch({ ...BROWSER, headless: true });
  own(() => browser.close());
  await server.ready(`${BASE}/api/health`);
  const dorcas = await person(browser);
  const { page } = dorcas;
  let draftCollection = null;
  let confirmed = null;

  await step('public routes and the demo work signed out', async () => {
    for (const path of ['/', '/how-it-works', '/faq', '/demo', '/c/demo-wedding', '/sign-in']) {
      const r = await page.goto(path);
      assert.equal(r.status(), 200, path);
    }
    await page.goto('/home');
    await page.getByText('Simulated · only in this browser').waitFor();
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
    // Wallet: offline the server says it cannot reach the network; nothing is created.
    await page
      .getByText(TESTNET ? 'Set up my test wallet' : 'Wallets are not available here')
      .first()
      .waitFor();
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
    const seen = await withFigures(page, draftBody('e2ewed01', "Nafiu's wedding"));
    confirmed = seen.confirmed;
    const r = await call(page, '/api/drafts', 'POST', { draft: seen.draft });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const r2 = await call(page, '/api/drafts', 'POST', {
      draft: draftBody('e2ewed02', 'Choir travel fund'),
    });
    assert.equal(r2.status, 201);
    await page.goto('/collections?tab=drafts');
    await page.getByText("Nafiu's wedding").first().waitFor();
    await page.getByText('Saved to your Keo account.').waitFor();
    // The account view never mixes in the demonstration examples.
    assert.equal(await page.getByText('Simulated · made-up examples').count(), 0);
    await page.goto('/create');
    await page.getByRole('heading', { level: 1 }).waitFor();
  });

  await step(
    'locking terms creates a collection record owned by the account (off-chain only)',
    async () => {
      const lock = (figures) =>
        call(page, '/api/drafts/e2ewed01/lock', 'POST', { expectedRevision: 1, ...figures });
      // ₦2,000 at the made-up 1,500.50 naira to the dollar, rounded up.
      assert.deepEqual(confirmed, { amountBase: '13328891', goalBase: null });
      for (const wrong of [{}, { confirmed: { amountBase: '12500000', goalBase: null } }]) {
        const refused = await lock(wrong);
        assert.deepEqual([refused.status, refused.body.error.code], [409, 'RATE_REVIEW']);
      }
      const r = await lock({ confirmed });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.ok, true);
      draftCollection = r.body.collectionId;
      const res = await page.goto(`/collections/${draftCollection}`);
      assert.equal(res.status(), 200, page.url());
      await page.getByText('Awaiting recipient').first().waitFor();
      if (!TESTNET) await page.getByText('Nothing has been sent').first().waitFor();
      const again = await lock({ confirmed });
      assert.equal(again.body.collectionId, draftCollection, 'idempotent');
    },
  );

  await step('a recipient invitation binds only on the invitee’s explicit choice', async () => {
    const r = await call(page, `/api/collections/${draftCollection}/chain`, 'POST', {
      action: 'invite',
    });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.match(r.body.token, /^[A-Za-z0-9_-]{43}$/);
    // The organizer cannot take the recipient role with their own link.
    await page.goto(`/invite#${r.body.token}`);
    await page.getByText('This is your own invitation').waitFor();
    assert.equal(new URL(page.url()).hash, '', 'token removed from the address bar');
    // A second person in another browser signs up from the link and joins explicitly.
    const yusuf = await person(browser);
    await yusuf.page.goto(`/invite#${r.body.token}`);
    await yusuf.page.getByRole('link', { name: 'Continue' }).waitFor();
    // The token waits in this tab's session storage while the person creates an account.
    await createAccount(yusuf, 'Yusuf', '/invite');
    await yusuf.page.getByRole('button', { name: 'Join as recipient' }).waitFor();
    assert.equal(
      (await yusuf.page.goto(`/collections/${draftCollection}`)).status(),
      404,
      'not before joining',
    );
    await yusuf.page.goto('/invite');
    await yusuf.page.getByRole('button', { name: 'Join as recipient' }).click();
    await yusuf.page.waitForURL((u) => u.pathname === `/collections/${draftCollection}`);
    await yusuf.page.getByText('Recipient').first().waitFor();
    // The link is single use: another person cannot use it afterwards.
    const amina = await person(browser);
    await createAccount(amina, 'Amina');
    const reuse = await call(amina.page, '/api/recipient-invitations', 'POST', {
      token: r.body.token,
      decision: 'bind',
    });
    assert.notEqual(reuse.status, 200);
    if (!TESTNET) {
      // Offline, network steps fail closed with a plain message and nothing is signed.
      const prep = await call(yusuf.page, `/api/collections/${draftCollection}/chain`, 'POST', {
        action: 'prepare',
        operation: 'accept',
      });
      assert.equal(prep.status, 503);
      assert.equal(prep.body.error.code, 'CHAIN_NOT_CONFIGURED');
    }
    // Replacement: a new invitation releases the unaccepted recipient; a decline binds nobody.
    const again = await call(page, `/api/collections/${draftCollection}/chain`, 'POST', {
      action: 'invite',
    });
    assert.equal(again.status, 200);
    assert.equal((await yusuf.page.goto(`/collections/${draftCollection}`)).status(), 404);
    await amina.page.goto(`/invite#${again.body.token}`);
    await amina.page.getByRole('button', { name: 'Decline' }).click();
    await amina.page.getByRole('heading', { name: 'You declined this invitation' }).waitFor();
    assert.equal((await amina.page.goto(`/collections/${draftCollection}`)).status(), 404);
    await yusuf.context.close();
    await amina.context.close();
  });

  await step(
    'the create form saves to the account and locks terms from the review step',
    async () => {
      await page.goto('/create');
      await page.getByLabel('Collection title').fill('Ward thanksgiving');
      await page.getByRole('button', { name: 'Save draft' }).click();
      await page.waitForURL((u) => u.searchParams.has('draft'));
      await page.getByText('Saved to your Keo account', { exact: true }).waitFor();
      await page.goto('/collections?tab=drafts');
      await page.getByText('Ward thanksgiving').first().waitFor();
      const r = await call(page, '/api/drafts', 'POST', {
        draft: draftBody('e2ewed03', 'Youth retreat'),
      });
      assert.equal(r.status, 201);
      await page.goto('/create?draft=e2ewed03&step=4');
      const reviewCards = page.locator('.k-create .k-lastlook');
      const firstCard = reviewCards.first();
      const cardIdentity = await firstCard.evaluate((el) => el);
      await page.locator('[name="acknowledged"]').check();
      assert.equal(await firstCard.evaluate((el) => el), cardIdentity);
      await page.locator('[name="acknowledged"]').uncheck();
      assert.equal(await firstCard.evaluate((el) => el), cardIdentity);
      await page.locator('[name="acknowledged"]').check();
      await page.getByRole('button', { name: 'Lock terms and save' }).click();
      await page.waitForURL((u) => /^\/collections\/[0-9a-f-]{36}$/.test(u.pathname));
      await page.getByRole('heading', { name: 'Youth retreat' }).waitFor();
      await page.getByText('Awaiting recipient').first().waitFor();
    },
  );

  await step('the draft and session survive a server restart', async () => {
    await stopForRestart(server);
    server = start();
    await server.ready(`${BASE}/api/health`);
    await page.goto('/collections?tab=drafts');
    await page.getByText('Choir travel fund').waitFor();
    await page.getByRole('tab', { name: /^Active/ }).click();
    await page.getByText("Nafiu's wedding").first().waitFor();
  });

  await step(
    'changing your mind: cancel the invitation, copy, receive it yourself, cancel the old one',
    async () => {
      const act = (id, path, body) => call(page, `/api/collections/${id}/${path}`, 'POST', body);
      const seen = await withFigures(page, draftBody('e2ewed04', 'Thanksgiving dinner'));
      const r = await call(page, '/api/drafts', 'POST', { draft: seen.draft });
      assert.equal(r.status, 201);
      const lock = await call(page, '/api/drafts/e2ewed04/lock', 'POST', {
        expectedRevision: 1,
        confirmed: seen.confirmed,
      });
      const old = lock.body.collectionId;
      if (TESTNET) {
        const invite = await act(old, 'chain', { action: 'invite' });
        assert.equal(invite.status, 200);
        assert.equal((await act(old, 'chain', { action: 'cancel-invite' })).status, 200);
      }
      await page.goto(`/collections/${old}`);
      await page.getByRole('button', { name: 'Duplicate and edit' }).click();
      await page.waitForURL((u) => u.searchParams.get('copied') === '1');
      await page.getByText('This is a new copy').waitFor();
      assert.equal(await page.locator('[name="title"]').inputValue(), 'Thanksgiving dinner');
      const id = new URL(page.url()).searchParams.get('draft');
      const all = (await call(page, '/api/drafts')).body.drafts;
      const mine = all.find((d) => d.id === id);
      assert.equal(mine.state, 'draft');
      assert.deepEqual([mine.input.deadlineLocal, mine.input.recipientName], ['', '']);

      // Cancel the original for good, with a confirmation, and find it in History.
      await page.goto(`/collections/${old}`);
      await page.getByRole('button', { name: 'Cancel collection' }).click();
      await page.getByRole('button', { name: 'Keep it' }).click();
      assert.equal(await page.getByText('Cancelled', { exact: true }).count(), 0);
      await page.getByRole('button', { name: 'Cancel collection' }).click();
      await page.getByRole('button', { name: 'Yes, cancel it' }).click();
      await page.getByText('Cancelled', { exact: true }).waitFor();
      const again = await act(old, 'chain', { action: 'cancel-collection' });
      assert.deepEqual([again.status, again.body.cancelled], [200, false]);
      const invite = await act(old, 'chain', { action: 'invite' });
      assert.equal(invite.status, 409, JSON.stringify(invite.body));

      // Put it away, reload, and bring it back.
      await page.getByRole('button', { name: 'Archive', exact: true }).click();
      await page.getByRole('button', { name: 'Restore', exact: true }).waitFor();
      await page.goto('/collections?tab=history');
      await page.getByRole('heading', { name: 'Archived' }).waitFor();
      await page.getByRole('link', { name: /^Thanksgiving dinner, Cancelled/ }).click();
      await page.getByRole('button', { name: 'Restore', exact: true }).click();
      await page.getByRole('button', { name: 'Archive', exact: true }).waitFor();
      const live = await act(draftCollection, 'archive', { archived: true });
      assert.equal(live.status, 409, 'an unfinished collection cannot be put away');
    },
  );

  await step(
    'daily rate: an outage keeps what was typed; a switch shows the new amounts first; the lock keeps them',
    async () => {
      // A draft from before daily rates, in euros and already ticked.
      const old = draftBody('e2erate01', 'Lagos to Berlin');
      Object.assign(old.input, { currency: 'EUR', amount: '10', goal: '450.50' });
      assert.equal((await call(page, '/api/drafts', 'POST', { draft: old })).status, 201);
      const figures = '**/api/drafts/figures';
      await page.route(figures, (route) =>
        route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ error: { code: 'RATE_UNAVAILABLE', message: 'No rate.' } }),
        }),
      );
      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto('/create?draft=e2erate01&step=2');
      await page.getByText('Estimate unavailable').first().waitFor();
      const amount = page.locator('[name="amount"]');
      const goal = page.locator('[name="goal"]');
      assert.deepEqual([await amount.inputValue(), await goal.inputValue()], ['10', '450.50']);
      await shoot(page, 'rates-unavailable');
      await page.unroute(figures);
      await page.getByRole('button', { name: 'Try again' }).click();
      await page.getByText('Check the new figures').waitFor();
      await page.getByText(`Rate of ${rates.day} (WAT)`).first().waitFor();
      await page.getByRole('link', { name: 'Rates By Exchange Rate API' }).first().waitFor();
      await shoot(page, 'rates-old-draft');

      // The proposal comes first. Keeping euros changes nothing; converting applies what was shown.
      const pick = () => page.locator('label[for="currency-NGN"]').click();
      await pick();
      await page.getByText('Change from EUR to NGN?').waitFor();
      await page.getByText('₦16,672.22', { exact: true }).waitFor();
      await page.getByText('₦751,083.61', { exact: true }).waitFor();
      assert.equal(await amount.inputValue(), '10');
      await shoot(page, 'rates-switch');
      await page.getByRole('button', { name: 'Keep EUR' }).click();
      assert.equal(await amount.inputValue(), '10');

      // Too large in naira: said for that entry, nothing can be applied, and nothing typed is lost.
      // The second goal would not even fit the database once converted.
      for (const large of ['900000000', '90000000000000']) {
        await goal.fill(large);
        await pick();
        await page
          .getByText('Goal: too large in NGN. The most Keo accepts is ₦1,000,000,000.')
          .waitFor();
        assert.equal(await page.getByRole('button', { name: 'Convert my amounts' }).count(), 0);
        assert.deepEqual([await amount.inputValue(), await goal.inputValue()], ['10', large]);
        if (large.length < 10) await shoot(page, 'rates-too-large');
        await page.getByRole('button', { name: 'Keep EUR' }).click();
        assert.deepEqual([await amount.inputValue(), await goal.inputValue()], ['10', large]);
      }
      // A goal kept from another type is not dropped by a switch either.
      await page.locator('label').filter({ hasText: 'Fixed' }).first().click();
      await pick();
      await page.getByText('Goal (not used by this type): too large in NGN.').waitFor();
      await page.getByRole('button', { name: 'Keep EUR' }).click();
      await page.locator('label').filter({ hasText: 'Minimum' }).first().click();
      assert.equal(await goal.inputValue(), '90000000000000');
      await goal.fill('450.50');
      await pick();
      await page.getByRole('button', { name: 'Convert my amounts' }).click();
      assert.deepEqual(
        [await amount.inputValue(), await goal.inputValue()],
        ['16672.22', '751083.61'],
      );
      await page
        .getByText(/11\.1111097/)
        .first()
        .waitFor();

      // The tick given for other figures is gone. A lock with figures the server does not have is
      // refused, and says so; the right ones are then confirmed.
      await page.getByRole('button', { name: 'Continue' }).click();
      await page.waitForURL((u) => u.searchParams.get('step') === '3');
      await page.getByRole('button', { name: 'Continue' }).click();
      await page.waitForURL((u) => u.searchParams.get('step') === '4');
      const tick = page.locator('[name="acknowledged"]');
      assert.equal(await tick.isChecked(), false);
      await page
        .getByText(/11\.1111097/)
        .first()
        .waitFor();
      await shoot(page, 'rates-review');
      const finish = page.getByRole('button', { name: /^Lock/ });
      const lockUrl = '**/api/drafts/*/lock';
      await page.route(lockUrl, (route) =>
        route.continue({
          postData: JSON.stringify({
            ...route.request().postDataJSON(),
            confirmed: { amountBase: '1', goalBase: '1' },
          }),
        }),
      );
      await tick.check({ force: true });
      await finish.click();
      await page.getByText('Nothing was locked.').first().waitFor();
      assert.equal(await tick.isChecked(), false);
      await page.unroute(lockUrl);
      await page
        .getByText(/11\.1111097/)
        .first()
        .waitFor();
      await tick.check({ force: true });
      await finish.click();
      await page.waitForURL((u) => u.pathname.startsWith('/collections/'));
      await page.getByText('Entered by the organizer').waitFor();
      await page.getByText('₦16,672.22').first().waitFor();
      await shoot(page, 'rates-locked');
      await noOverflow(page, new URL(page.url()).pathname);
      await page.setViewportSize({ width: 1280, height: 900 });
      assert.equal(rates.asked(), 1, 'one provider answer served the whole run');
    },
  );

  await step('sign out ends the session and clears account data from the screen', async () => {
    await page.goto('/profile');
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await page.waitForURL((u) => u.pathname === '/sign-in');
    await page.goto('/home');
    await page.getByText('Simulated · only in this browser').waitFor();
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
      await page.getByRole('tab', { name: /^Drafts/ }).click();
      await page.getByText('Choir travel fund').waitFor();
      await page.goto('/home');
      await page.getByRole('heading', { name: 'Your collections' }).waitFor();
      await page.getByText('Saved to your Keo account, Dorcas.').waitFor();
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
    // Cancelling, copying and archiving someone else's collection look like it does not exist.
    for (const [path, body] of [
      ['chain', { action: 'cancel-collection' }],
      ['chain', { action: 'cancel-invite' }],
      ['duplicate', { draftId: 'stolencopy1' }],
      ['archive', { archived: true }],
    ]) {
      const r = await call(yusuf.page, `/api/collections/${draftCollection}/${path}`, 'POST', body);
      assert.equal(r.status, 404, `${path}: ${JSON.stringify(r.body)}`);
    }
    await yusuf.context.close();
    await page.goto('/collections?tab=drafts');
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

  if (TESTNET) {
    const T = 150_000; // Testnet steps: simulation, signing, inclusion and read-back
    const org = await person(browser);
    const rec = await person(browser);
    const progress = (p, id) => call(p.page, `/api/collections/${id}/chain`).then((r) => r.body);
    const passkeyStep = async (p, id, open, approve) => {
      await p.page.goto(`/collections/${id}`);
      await p.page.getByRole('button', { name: open }).click({ timeout: T });
      // Report the actual refusal instead of timing out on a page that never reloads.
      const loaded = p.page.waitForEvent('load', { timeout: T }).catch(() => false);
      const [response] = await Promise.all([
        p.page.waitForResponse(
          (r) =>
            new URL(r.url()).pathname.startsWith('/api/approvals/') &&
            r.request().method() === 'POST',
          { timeout: T },
        ),
        p.page.getByRole('button', { name: approve }).click({ timeout: T }),
      ]);
      assert.equal(response.status(), 200, open + ' approval returned HTTP ' + response.status());
      assert.notEqual(await loaded, false, 'missing approval reload');
    };
    let live = null;

    await step('testnet: each account deploys its passkey wallet, verified on-chain', async () => {
      await createAccount(org, 'Dorcas live');
      await createAccount(rec, 'Yusuf live');
      for (const p of [org, rec]) {
        await p.page.goto('/profile');
        await p.page.getByRole('button', { name: 'Set up my test wallet' }).click();
        await p.page.getByText('Ready').waitFor({ timeout: T });
        const w = (await call(p.page, '/api/wallet')).body.wallet;
        assert.equal(w.status, 'deployed');
        evidence.push(['wallet', w.address, w.txHash]);
      }
    });

    // Both people share one connection. Start the second scenario after the
    // 20-mutation window containing the wallet deployments, even on fast ledgers.
    const selfStart = Date.now() + 61_000;
    let selfCollectionId = null;
    // The treasury is configured for the server only when KEO_E2E_GRANT asks for it (startServer).
    const grantMode = process.env.KEO_E2E_GRANT || 'unconfigured';
    await step('testnet: grant outcome matches ' + grantMode, async () => {
      assert.ok(
        ['refused', 'confirmed', 'unconfigured'].includes(grantMode),
        'KEO_E2E_GRANT must be refused or confirmed (it needs TEST_FUNDS_TREASURY_SECRET)',
      );
      const r = await call(org.page, '/api/wallet', 'POST', { action: 'grant' });
      evidence.push(['grant', r.status, r.body?.error?.code ?? r.body?.grant?.status]);
      if (grantMode === 'confirmed') {
        assert.equal(r.status, 200);
        assert.equal(r.body.grant.status, 'confirmed');
        assert.equal(r.body.grant.amountBase, '50000000');
        assert.match(r.body.grant.txHash, /^[0-9a-f]{64}$/);
        const again = await call(org.page, '/api/wallet', 'POST', { action: 'grant' });
        assert.equal(again.body.grant.txHash, r.body.grant.txHash);
      } else {
        const disabled = grantMode === 'unconfigured';
        assert.equal(r.status, disabled ? 503 : 409);
        assert.equal(r.body.error.code, disabled ? 'CHAIN_NOT_CONFIGURED' : 'GRANT_REFUSED');
        const state = await call(org.page, '/api/wallet');
        assert.equal(state.status, 200);
        assert.equal(state.body.grant?.status ?? null, disabled ? null : 'none');
      }
    });

    await step(
      'testnet: invite, accept, check code, revoke (D34), accept again, open',
      async () => {
        const seen = await withFigures(org.page, draftBody('e2elive1', 'Live wedding'));
        const d = await call(org.page, '/api/drafts', 'POST', { draft: seen.draft });
        assert.equal(d.status, 201);
        const l = await call(org.page, '/api/drafts/e2elive1/lock', 'POST', {
          expectedRevision: 1,
          confirmed: seen.confirmed,
        });
        live = l.body.collectionId;
        const inv = await call(org.page, `/api/collections/${live}/chain`, 'POST', {
          action: 'invite',
        });
        await rec.page.goto(`/invite#${inv.body.token}`);
        await rec.page.getByRole('button', { name: 'Join as recipient' }).click();
        await rec.page.waitForURL((u) => u.pathname === `/collections/${live}`);
        // Wrong role is refused by the server.
        const wrong = await call(org.page, `/api/collections/${live}/chain`, 'POST', {
          action: 'prepare',
          operation: 'accept',
        });
        assert.equal(wrong.status, 403);
        await passkeyStep(rec, live, 'Review and accept', 'Accept with passkey');
        await rec.page.getByRole('button', { name: /check code/ }).waitFor({ timeout: T });
        assert.equal((await progress(rec, live)).state, 'accepted');
        // Take it back, confirmed and read back from the factory, then invite and accept again.
        await passkeyStep(rec, live, 'Take back my acceptance', 'Take back with passkey');
        for (let i = 0; i < 30 && (await progress(rec, live)).state !== 'revoked'; i++)
          await rec.page.waitForTimeout(3000);
        assert.equal((await progress(org, live)).state, 'revoked');
        const inv2 = await call(org.page, `/api/collections/${live}/chain`, 'POST', {
          action: 'invite',
        });
        await rec.page.goto(`/invite#${inv2.body.token}`);
        await rec.page.getByRole('button', { name: 'Join as recipient' }).click();
        await rec.page.waitForURL((u) => u.pathname === `/collections/${live}`);
        await passkeyStep(rec, live, 'Review and accept', 'Accept with passkey');
        await rec.page.getByRole('button', { name: /check code/ }).click({ timeout: T });
        const code = (
          await rec.page
            .locator('.k-num')
            .filter({ hasText: /^\d{6}$/ })
            .first()
            .textContent()
        ).trim();
        await org.page.goto(`/collections/${live}`);
        await org.page.getByLabel('Check code').fill(code === '000000' ? '111111' : '000000');
        await org.page.getByRole('button', { name: 'Confirm code' }).click();
        await org.page.getByText('That check code does not match').waitFor({ timeout: 20_000 });
        await org.page.getByLabel('Check code').fill(code);
        await org.page.getByRole('button', { name: 'Confirm code' }).click();
        await passkeyStep(org, live, 'Review and open', 'Open with passkey');
        await org.page.getByText('Opened on the test network').waitFor({ timeout: T });
        const p = await progress(org, live);
        assert.equal(p.state, 'active');
        evidence.push(['pot', p.potAddress, p.createdTxHash]);
        for (const r of p.requests) evidence.push([r.operation, r.status, r.hash]);
        // The recipient sees the same active collection.
        assert.equal((await progress(rec, live)).state, 'active');
        // Mobile and desktop: no overflow on the real collection and wallet screens. Screenshots
        // for review go to .local (git-ignored, not committed).
        for (const [who, p, path] of [
          ['org', org, `/collections/${live}`],
          ['rec', rec, `/collections/${live}`],
          ['org', org, '/profile'],
        ]) {
          await noOverflow(p.page, path);
          for (const width of [375, 1440]) {
            await p.page.setViewportSize({ width, height: 1000 });
            await p.page.goto(path);
            await p.page
              .getByText(path === '/profile' ? 'Ready' : 'Opened on the test network')
              .first()
              .waitFor({ timeout: T });
            const name = path === '/profile' ? 'profile' : 'active';
            await p.page.screenshot({
              path: resolve(ROOT, '.local', `shot-${who}-${name}-${width}.png`),
              fullPage: true,
            });
          }
          await p.page.setViewportSize({ width: 1280, height: 900 });
        }
      },
    );

    await step('testnet: a self-collection needs both passkey approvals', async () => {
      if (Date.now() < selfStart) await org.page.waitForTimeout(selfStart - Date.now());
      const d = draftBody('e2eself1', 'My own fund');
      d.input.recipientKind = 'self';
      const seen = await withFigures(org.page, d);
      await call(org.page, '/api/drafts', 'POST', { draft: seen.draft });
      const l = await call(org.page, '/api/drafts/e2eself1/lock', 'POST', {
        expectedRevision: 1,
        confirmed: seen.confirmed,
      });
      assert.equal(l.body.ok, true, JSON.stringify(l.body));
      const id = l.body.collectionId;
      selfCollectionId = id;
      await passkeyStep(org, id, 'Review and accept', 'Accept with passkey');
      await org.page.getByRole('button', { name: 'Review and open' }).waitFor({ timeout: T });
      await passkeyStep(org, id, 'Review and open', 'Open with passkey');
      await org.page.getByText('Opened on the test network').waitFor({ timeout: T });
      const p = await progress(org, id);
      assert.equal(p.state, 'active');
      const accepted = p.requests.find(
        (r) => r.operation === 'factory.accept' && r.status === 'confirmed',
      );
      assert.match(accepted.hash, /^[0-9a-f]{64}$/);
      evidence.push(['self-accept', accepted.hash], ['self-pot', p.potAddress, p.createdTxHash]);

      // Release panel (D04, D53) on the real, empty pot. A funded release needs test USDC and a
      // real passkey approval; it is covered by the offline release tests and the live run.
      const path = `/api/collections/${id}/contributions`;
      await org.page.goto(`/collections/${id}`);
      await org.page.getByRole('heading', { name: 'Send the money' }).waitFor({ timeout: T });
      const card = org.page.locator('section, div').filter({
        has: org.page.getByRole('heading', { name: 'Send the money' }),
      });
      // Opening the page verifies the collection without asking the organizer to click.
      await org.page.getByText('In the collection now').waitFor({ timeout: T });
      assert.equal(await org.page.getByRole('button', { name: 'Review payout' }).count(), 0);
      await checkNow(org.page);
      await org.page.getByText('In the collection now').waitFor({ timeout: T });
      await org.page.getByText('There is nothing in the collection to send right now.').waitFor();
      assert.equal(await org.page.getByRole('button', { name: 'Review payout' }).count(), 0);
      assert.equal((await card.getByText('0.00 test USDC').count()) > 0, true);
      // The server refuses the same request made directly: a zero balance unlocks nothing.
      const none = await call(org.page, path, 'POST', {
        action: 'release-prepare',
        idempotencyKey: 'e2erelease00000001',
      });
      assert.equal(none.status, 409, JSON.stringify(none.body));
      assert.match(JSON.stringify(none.body), /NOTHING_TO_RELEASE/);
      // Someone who is not in the collection cannot see it or act on it.
      const outsider = await call(rec.page, path, 'POST', {
        action: 'release-prepare',
        idempotencyKey: 'e2erelease00000002',
      });
      assert.equal(outsider.status, 404, JSON.stringify(outsider.body));
      // A release approval cannot be forged without a request of this collection.
      const forged = await call(org.page, path, 'POST', {
        action: 'release-approve',
        requestId: '00000000-0000-4000-8000-000000000000',
        response: {},
      });
      assert.equal(forged.status, 404, JSON.stringify(forged.body));
    });

    // Funded release in the browser (D04, D53). Needs the treasury grant (5 test USDC to the
    // organizer's wallet), so it runs only with KEO_E2E_GRANT=confirmed. The organizer is also the
    // recipient: the payout goes back to the organizer's own wallet.
    if (grantMode === 'confirmed' && selfCollectionId) {
      await step(
        'testnet: a funded payment is released to the recipient with a passkey',
        async () => {
          const id = selfCollectionId;
          const path = `/api/collections/${id}/contributions`;
          const base = 20_000_000n; // 2.00 test USDC, above the Minimum floor, below the grant
          await org.page.goto(`/collections/${id}`);
          const link = await org.page.getByTestId('contribution-link').inputValue();
          const publicCode = link.match(/\/c\/([a-z0-9]+)/)[1];
          const joined = await call(org.page, `/api/c/${publicCode}/join`, 'POST', {});
          assert.ok([200, 201].includes(joined.status), JSON.stringify(joined.body));
          await org.page.goto(`/collections/${id}`);
          // While the check runs, conflicting buttons are disabled and the status line says why.
          await checkNow(org.page);
          await org.page
            .getByText('Every payment Keo has counted matches the balance')
            .waitFor({ timeout: T });

          // Pay with the passkey.
          await org.page.getByLabel('Amount (test USDC)').fill('2');
          await org.page.getByRole('button', { name: 'Review payment' }).click();
          // Report the panel's own refusal instead of timing out when no approval appears.
          await org.page
            .getByRole('button', { name: 'Approve with passkey' })
            .waitFor({ timeout: 30_000 })
            .catch(async () => {
              const alert = await org.page.getByRole('alert').allTextContents();
              const note = await org.page.locator('main').innerText();
              throw new Error(
                `no payment approval: ${alert.join(' | ')} :: ${JSON.stringify(note.slice(note.indexOf('Send the money'), note.indexOf('Your payments')))}`,
              );
            });
          await org.page
            .getByRole('button', { name: 'Approve with passkey' })
            .click({ timeout: T });
          let view;
          for (let i = 0; i < 40; i++) {
            await call(org.page, path, 'POST', { action: 'refresh' });
            view = (await call(org.page, path)).body;
            if (view.receipts?.length >= 1) break;
            await org.page.waitForTimeout(3000);
          }
          assert.equal(view.receipts.length, 1, 'the payment was never credited');
          assert.equal(view.receipts[0].amountBase, base.toString());
          assert.match(view.receipts[0].txHash, /^[0-9a-f]{64}$/);
          evidence.push(['funded-payment', view.receipts[0].txHash]);

          // Release: before the deadline the organizer may, and the panel shows the exact amount.
          await org.page.goto(`/collections/${id}`);
          await checkNow(org.page);
          await org.page
            .getByText('As the organizer, you can send the money before the closing date.')
            .first()
            .waitFor({ timeout: T });
          await org.page.getByRole('button', { name: 'Review payout' }).click();
          await org.page
            .getByRole('heading', { name: 'Check before you approve' })
            .waitFor({ timeout: T });
          await org.page.getByText('2.00 test USDC').first().waitFor();
          await org.page
            .getByRole('button', { name: 'Approve with passkey' })
            .click({ timeout: T });
          let rel;
          for (let i = 0; i < 40; i++) {
            await call(org.page, path, 'POST', { action: 'release-refresh' });
            rel = (await call(org.page, path)).body.release;
            if (rel.payouts.length >= 1) break;
            await org.page.waitForTimeout(3000);
          }
          assert.equal(rel.payouts.length, 1, 'the release was never indexed');
          assert.equal(rel.payouts[0].amountBase, base.toString());
          assert.match(rel.payouts[0].txHash, /^[0-9a-f]{64}$/);
          assert.equal(rel.balanceBase, '0');
          evidence.push(['release', rel.payouts[0].txHash]);
          await org.page.reload();
          await org.page
            .getByRole('heading', { name: 'Sent to the recipient' })
            .waitFor({ timeout: T });
          await org.page
            .getByText('There is nothing in the collection to send right now.')
            .waitFor();
          // A second release is refused: a zero balance unlocks nothing.
          const again = await call(org.page, path, 'POST', {
            action: 'release-prepare',
            idempotencyKey: 'e2erelease00000003',
          });
          assert.equal(again.status, 409, JSON.stringify(again.body));
        },
      );
    }
    await org.context.close();
    await rec.context.close();
  }

  await step('no horizontal overflow at 320, 375, 390 and 1440 px', async () => {
    for (const path of [
      '/sign-in',
      '/sign-in?mode=create',
      '/profile',
      '/home',
      '/collections',
      '/create',
      '/invite',
    ])
      await noOverflow(page, path);
  });
});

if (evidence.length) {
  console.log('\nTestnet evidence (public identifiers):');
  for (const e of evidence) console.log(`  ${e.join(' ')}`);
}
const failed = results.filter((r) => r[0] === 'FAIL');
console.log(
  `\n${results.length - failed.length} passed, ${failed.length} failed (virtual authenticator)`,
);
if (failed.length) {
  console.log(serverLog.slice(-4000));
  process.exit(1);
}
