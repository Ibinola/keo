// Interface checks (Prompt 19) against the PRODUCTION build: responsive layout, headings, touch
// targets, contrast, keyboard behaviour, and how the payment panel recovers from a lost connection.
//
// Everything is local and disposable: a seeded throwaway database (test/ui-seed.ts), random keys
// made for this run and a Stellar RPC address that cannot answer, so nothing reaches Testnet. The
// money-state steps replace the panel's API answers in the browser and use Chrome's virtual
// authenticator. They prove the interface's behaviour only, never a payment, Touch ID or a phone.
//
// Usage: npm run build && npm run test:ui   (needs Google Chrome; KEO_UI_PORT overrides port 3240)
import { execFileSync, spawn } from 'node:child_process';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { Keypair } from '@stellar/stellar-sdk';
import { chromium } from 'playwright-core';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');
const PORT = Number(process.env.KEO_UI_PORT ?? 3240);
const BASE = `http://localhost:${PORT}`;
const DB_DIR = `.local/ui-e2e-${process.pid}`;
const WIDTHS = [320, 375, 390, 768, 1024, 1440];
let failures = 0;
let passes = 0;

async function step(name, fn) {
  try {
    await fn();
    passes++;
    console.log(`ok - ${name}`);
  } catch (e) {
    failures++;
    console.log(`not ok - ${name}\n  ${String(e?.message ?? e).slice(0, 1500)}`);
  }
}

const portFree = () =>
  new Promise((r) => {
    const s = createServer();
    s.once('error', () => r(false));
    s.listen(PORT, () => s.close(() => r(true)));
  });

function seed() {
  const out = execFileSync(
    process.execPath,
    ['--import', 'tsx', 'apps/web/test/ui-seed.ts', DB_DIR],
    {
      cwd: ROOT,
      env: { ...process.env, TSX_TSCONFIG_PATH: 'apps/web/test/tsconfig.json' },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
    },
  );
  return JSON.parse(out.trim().split('\n').at(-1));
}

function startServer() {
  return spawn(resolve(ROOT, 'node_modules', '.bin', 'next'), ['start', '-p', String(PORT)], {
    cwd: resolve(ROOT, 'apps', 'web'),
    env: {
      ...process.env,
      NODE_ENV: 'production',
      KEO_APP_ENV: 'local',
      KEO_PGLITE_DIR: DB_DIR,
      KEO_WEBAUTHN_ORIGINS: BASE,
      DATABASE_URL: '',
      KEO_INDEXER: 'off',
      STELLAR_RPC_URL: 'https://127.0.0.1:9',
      FEE_SPONSOR_SECRET: Keypair.random().secret(),
      TEST_FUNDS_TREASURY_SECRET: Keypair.random().secret(),
      KEO_ENVELOPE_KEY: randomBytes(32).toString('base64'),
    },
    stdio: 'ignore',
    detached: true, // own process group, so stop() also ends next-server's child process
  });
}

async function stop(child) {
  if (child.exitCode !== null) return;
  const exited = new Promise((r) => child.once('exit', r));
  process.kill(-child.pid, 'SIGTERM');
  const timer = setTimeout(() => process.kill(-child.pid, 'SIGKILL'), 8_000);
  await exited;
  clearTimeout(timer);
}

/** Runs in the page: everything that is wrong with the current layout. */
function inspect() {
  const doc = document.documentElement;
  const visible = (e) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden';
  };
  const label = (e) =>
    `${e.tagName.toLowerCase()}.${e.className} "${e.textContent.trim().slice(0, 30)}"`;
  const problems = [];
  if (doc.scrollWidth > doc.clientWidth)
    problems.push(`page scrolls sideways (${doc.scrollWidth})`);
  const h1 = [...document.querySelectorAll('h1')].filter(visible).length;
  if (h1 !== 1) problems.push(`${h1} h1 headings`);
  let last = 0;
  for (const h of document.querySelectorAll('h1,h2,h3,h4')) {
    if (!visible(h)) continue;
    const n = Number(h.tagName[1]);
    if (n > last + 1) problems.push(`heading level skipped at ${label(h)}`);
    last = n;
  }
  for (const e of document.querySelectorAll('button,a[href],input,select,summary')) {
    // WCAG 2.5.8 exempts links inside a sentence.
    if (!visible(e) || e.closest('p') || e.classList.contains('k-skip-link')) continue;
    const r = e.getBoundingClientRect();
    if (r.width < 24 || r.height < 24) problems.push(`small target ${label(e)}`);
  }
  // Short labels must stay whole: a one-word label on two lines was broken inside the word.
  for (const e of document.querySelectorAll('button,.k-badge,nav a,ol li span')) {
    const text = e.textContent.trim();
    if (!visible(e) || e.children.length || !text || /\s/.test(text)) continue;
    const range = document.createRange();
    range.selectNodeContents(e);
    const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top)));
    if (lines.size > 1) problems.push(`word broken across lines ${label(e)}`);
  }
  return problems;
}

/** Runs in the page: text below WCAG AA contrast on a solid background. */
function contrast() {
  const rgb = (s) => (s.match(/[\d.]+/g) ?? []).map(Number);
  const lum = ([r, g, b]) =>
    [r, g, b]
      .map((v) => v / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
  const bad = new Set();
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const text = walk.currentNode.textContent.trim();
    const e = walk.currentNode.parentElement;
    if (!text || !e || e.closest('script,style,[aria-hidden="true"],:disabled,[hidden]')) continue;
    const style = getComputedStyle(e);
    if (!e.getClientRects().length || style.visibility === 'hidden') continue;
    let bg = null;
    for (let p = e; p && !bg; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.backgroundImage !== 'none') break;
      const c = rgb(s.backgroundColor);
      if (c.length === 3 || c[3] === 1) bg = c;
      else if (c[3] > 0) break; // translucent: not measurable this way
    }
    const fg = rgb(style.color);
    if (!bg || (fg.length === 4 && fg[3] < 1)) continue;
    const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x);
    const ratio = (a + 0.05) / (b + 0.05);
    const size = parseFloat(style.fontSize);
    const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
    if (ratio < (large ? 3 : 4.5)) bad.add(`${ratio.toFixed(2)} "${text.slice(0, 30)}"`);
  }
  return [...bad];
}

if (!(await portFree())) throw new Error(`port ${PORT} is in use; set KEO_UI_PORT`);
const data = seed();
const server = startServer();
const browser = await chromium.launch({ channel: 'chrome' });

try {
  for (let i = 0; ; i++) {
    if (
      await fetch(`${BASE}/api/health`).then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    if (i > 80) throw new Error('server did not start');
    await new Promise((r) => setTimeout(r, 250));
  }

  const open = async (who, options = {}) => {
    const context = await browser.newContext({
      baseURL: BASE,
      viewport: { width: 1024, height: 900 },
      ...options,
    });
    if (who)
      await context.addCookies([{ name: 'keo_session', value: data.people[who], url: BASE }]);
    return context;
  };
  const c = data.collections;
  const PAGES = [
    [null, '/'],
    [null, '/how-it-works'],
    [null, '/faq'],
    [null, '/demo'],
    [null, '/sign-in?mode=create'],
    [null, '/activity'],
    [null, '/does-not-exist'],
    [null, `/c/${c.minimum.code}`],
    ['newcomer', `/c/${c.minimum.code}`],
    ['newcomer', '/home'],
    ['member', `/c/${c.fixed.code}`],
    ['member', `/c/${c.flexible.code}`],
    ['member', '/collections'],
    ['member', '/activity'],
    ['member', '/profile'],
    ['organizer', `/collections/${c.minimum.id}`],
    ['organizer', `/collections/${c.locked.id}`],
    ['recipient', `/collections/${c.minimum.id}`],
    ['flexOrganizer', `/collections/${c.flexible.id}`],
    ['organizer', '/create'],
  ];
  const settle = async (page, path) => {
    await page.goto(path, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready.then(() => null));
  };

  // Three pages at a time keeps the run short without crowding a small CI machine.
  const found = { layout: [], zoom: [], contrast: [] };
  const queue = [...PAGES];
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [who, path] = next;
      const at = `${path} (${who ?? 'signed out'})`;
      const context = await open(who, { reducedMotion: 'reduce' });
      const page = await context.newPage();
      try {
        await settle(page, path);
        for (const width of WIDTHS) {
          await page.setViewportSize({ width, height: width < 600 ? 812 : 900 });
          for (const p of await page.evaluate(inspect))
            found.layout.push(`${at} at ${width}: ${p}`);
        }
        for (const p of await page.evaluate(contrast)) found.contrast.push(`${at}: ${p}`);
        // Text at 200%, on a 1280 px window: nothing may need sideways scrolling.
        await page.setViewportSize({ width: 1280, height: 900 });
        await page.addStyleTag({ content: 'html{font-size:200% !important}' }).catch(() => null);
        await page.evaluate(() => document.documentElement.style.setProperty('font-size', '200%'));
        const wide = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        if (wide > 0) found.zoom.push(`${at}: ${wide}px`);
      } catch (e) {
        found.layout.push(`${at}: ${String(e.message).split('\n')[0]}`);
      } finally {
        await context.close();
      }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  const none = (list) => assert.equal(list.length, 0, list.slice(0, 12).join('\n  '));
  await step(`${PAGES.length} pages at ${WIDTHS.join(', ')} px: layout, headings, targets`, () =>
    none(found.layout),
  );
  await step('text at 200% never scrolls sideways', () => none(found.zoom));
  await step('text contrast meets WCAG AA', () => none(found.contrast));

  await step(
    'keyboard: skip link first; the menu closes with Escape and returns focus',
    async () => {
      const context = await open(null, { viewport: { width: 375, height: 812 } });
      const page = await context.newPage();
      await settle(page, '/');
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement.getAttribute('href')), '#main');
      await page.getByRole('button', { name: 'Open menu' }).click();
      await page.getByRole('navigation', { name: 'Menu' }).waitFor();
      await page.keyboard.press('Escape');
      const focused = await page.evaluate(() => document.activeElement.getAttribute('aria-label'));
      assert.equal(focused, 'Open menu');
      await context.close();
    },
  );

  await step(
    'the link page says who organizes, who receives and what is asked, before sign-in',
    async () => {
      const context = await open(null);
      const page = await context.newPage();
      await settle(page, `/c/${c.minimum.code}`);
      await page.getByText('Organized by Dorcas.').waitFor();
      await page.getByText('The money goes to Nafiu.').waitFor();
      await page.getByRole('heading', { name: 'Give at least 1.25 test USDC' }).waitFor();
      assert.equal(await page.getByText('Ada').count(), 0, 'no contributor is named to a visitor');
      await context.close();
    },
  );

  await step('activity lists only what this account may see', async () => {
    const context = await open('organizer');
    const page = await context.newPage();
    await settle(page, '/activity');
    await page.getByText('No payments yet').waitFor(); // Ada paid; the organizer did not
    await context.close();
    const mine = await open('member');
    const p2 = await mine.newPage();
    await settle(p2, '/activity');
    assert.equal(await p2.getByText('You paid').count(), 3);
    await p2.getByText('Sent to Nafiu').waitFor();
    await mine.close();
  });

  // ---- Payment panel. The answers below are scripted; the server is never asked to move money.
  const panel = `**/api/collections/${c.fixed.id}/contributions`;

  /** The member's page with a passkey and a scripted API. `script.approve` decides each approval. */
  const paymentPage = async (script) => {
    const context = await open('member', { viewport: { width: 375, height: 812 } });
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
    const credentialId = randomBytes(16);
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    await cdp.send('WebAuthn.addCredential', {
      authenticatorId,
      credential: {
        credentialId: credentialId.toString('base64'),
        isResidentCredential: true,
        rpId: 'localhost',
        userHandle: randomBytes(16).toString('base64'),
        privateKey: privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'),
        signCount: 0,
      },
    });
    const now = new Date().toISOString();
    const log = [];
    const state = { attempts: [], loads: 0 };
    let base = null;
    const view = () => ({
      ...base,
      open: true,
      verification: { ...base.verification, status: 'verified', checkedAt: now },
      reconciliation: {
        outcome: 'reconciled',
        checkedAt: now,
        onChainBalanceBase: '0',
        projectedBase: '0',
        balanceLedger: 1,
        coveredLedger: 1,
      },
      bounds: { minBase: '31250000', maxBase: '31250000', allowed: true },
      attempts: state.attempts,
    });
    const attempt = (s) => ({
      id: 'a1',
      requestId: 'r1',
      state: s,
      amountBase: '31250000',
      txHash: null,
      createdAt: now,
      creditedAt: null,
      secondsToCredit: null,
    });
    await page.route(panel, async (route) => {
      const request = route.request();
      if (request.method() === 'GET') {
        state.loads++;
        if (script.load?.(state.loads) === 'fail') return route.abort('internetdisconnected');
        base ??= await (await route.fetch()).json();
        const snapshot = view();
        if (script.stale && state.loads === 1) snapshot.reconciliation = null;
        return route.fulfill({ json: snapshot });
      }
      const body = request.postDataJSON();
      log.push(body);
      if (body.action === 'verify') return route.fulfill({ json: view() });
      if (body.action === 'prepare') {
        state.attempts = [attempt('awaiting_approval')];
        return route.fulfill({
          json: {
            requestId: 'r1',
            challenge: randomBytes(32).toString('base64url'),
            credentialId: credentialId.toString('base64url'),
            rpId: 'localhost',
            review: {
              amountBase: '31250000',
              asset: 'USDC',
              pot: `C${'A'.repeat(55)}`,
              recipient: `C${'B'.repeat(55)}`,
              destination: `M${'A'.repeat(68)}`,
              memberNumber: '1',
              payer: `C${'D'.repeat(55)}`,
            },
          },
        });
      }
      if (body.action === 'approve') return script.approve(route, state, attempt);
      if (body.action === 'refresh') {
        script.refresh?.(state, attempt);
        return route.fulfill({ json: view() });
      }
      return route.abort();
    });
    return { context, page, log, cdp, authenticatorId };
  };
  const reviewAndApprove = async (page) => {
    await page.getByRole('button', { name: 'Review payment' }).click();
    await page.getByRole('heading', { name: 'Check before you approve' }).waitFor();
    await page.getByRole('button', { name: 'Approve with passkey' }).click();
  };

  for (const width of [375, 1440]) {
    await step(
      `sign-in art stays anchored through FAQ and passkey cancellation at ${width}px`,
      async () => {
        const context = await open(null, { viewport: { width, height: 900 } });
        try {
          const page = await context.newPage();
          await page.addInitScript(() => {
            globalThis.navigator.credentials.get = async () => {
              throw new globalThis.DOMException('Cancelled', 'NotAllowedError');
            };
          });
          await settle(page, '/sign-in');
          const top = () =>
            page
              .locator('.k-auth__art')
              .evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
          const start = await top();
          const faq = page.locator('.k-auth summary').first();
          await faq.click();
          assert.equal(await top(), start);
          await faq.click();
          await page.locator('button[type=submit]').click();
          await page.getByText('Sign-in was cancelled or timed out').waitFor();
          assert.equal(await top(), start);
        } finally {
          await context.close();
        }
      },
    );
  }

  await step('cover follows suggestions, respects manual selection and saves a photo', async () => {
    const context = await open('organizer', { viewport: { width: 375, height: 812 } });
    try {
      const page = await context.newPage();
      await settle(page, '/create');
      const title = page.locator('[name=title]');
      await title.fill('Nafiu’s wedding');
      const note = page.locator('.k-cover-note');
      assert.match(await note.innerText(), /Wedding/i);
      await page.locator('[name=occasion]').selectOption({ label: 'Birthday' });
      assert.match(await note.innerText(), /Birthday/);
      await page.locator('.k-cover-grid button').filter({ hasText: 'Community' }).click();
      await title.fill('University reunion');
      assert.match(await note.innerText(), /Community/);
      await page.getByText('Use suggestion').click();
      await page.locator('[name=occasion]').selectOption('');
      assert.match(await note.innerText(), /Reunion/);
      await page.locator('input[type=file]').setInputFiles({
        name: 'cover.png',
        mimeType: 'image/png',
        buffer: await page.screenshot(),
      });
      const photo = page.getByText('Your photo', { exact: true });
      await photo.waitFor();
      await page.getByRole('button', { name: 'Save draft' }).click();
      await page.waitForURL(/draft=/);
      await page.reload();
      await photo.waitFor();
      await page.getByText('Use suggestion').click();
      assert.match(await note.innerText(), /Reunion/);
    } finally {
      await context.close();
    }
  });

  await step(
    'a stale collection triggers verification once without a payment or payout',
    async () => {
      const p = await paymentPage({ stale: true });
      try {
        await p.page.goto(`/c/${c.fixed.code}`);
        await p.page.getByRole('button', { name: 'Review payment' }).waitFor();
        assert.deepEqual(p.log, [{ action: 'verify' }]);
      } finally {
        await p.context.close();
      }
    },
  );

  await step('a panel that cannot load says so and recovers with Try again', async () => {
    const p = await paymentPage({ load: (n) => (n === 1 ? 'fail' : 'ok') });
    await p.page.goto(`/c/${c.fixed.code}`);
    await p.page.getByText('Payments could not be loaded').waitFor();
    await p.page.getByRole('button', { name: 'Try again' }).click();
    await p.page.getByRole('button', { name: 'Review payment' }).waitFor();
    await p.context.close();
  });

  await step(
    'connection lost after approval: no second payment is offered, then it settles',
    async () => {
      const p = await paymentPage({
        approve: (route) => route.abort('internetdisconnected'),
        refresh: (state, attempt) => (state.attempts = [attempt('submitted')]),
      });
      await p.page.goto(`/c/${c.fixed.code}`);
      await reviewAndApprove(p.page);
      await p.page.getByText('Checking payment status').waitFor();
      assert.equal(await p.page.getByRole('button', { name: 'Review payment' }).count(), 0);
      assert.equal(await p.page.getByRole('button', { name: 'Approve with passkey' }).count(), 0);
      await p.page.getByRole('button', { name: 'Check payment status' }).first().click();
      await p.page.getByText('Sent, waiting for the network').waitFor();
      assert.equal(await p.page.getByText('Checking payment status').count(), 0);
      assert.equal(await p.page.getByRole('button', { name: 'Review payment' }).count(), 0);
      assert.equal(p.log.filter((b) => b.action === 'approve').length, 1);
      await p.context.close();
    },
  );

  await step('payment review keeps the selected currency after a reload', async () => {
    const p = await paymentPage({});
    await p.page.goto(`/c/${c.fixed.code}`);
    await p.page.getByText('Estimates in NGN').click();
    await p.page.getByLabel('Show estimates in').selectOption('USD');
    await p.page.reload();
    await p.page.getByText('Estimates in USD').waitFor();
    await p.page.getByRole('button', { name: 'Review payment' }).click();
    await p.page.getByRole('heading', { name: 'Check before you approve' }).waitFor();
    await p.page
      .locator('.k-summary__sub')
      .filter({ hasText: /about .*\$/ })
      .last()
      .waitFor();
    await p.context.close();
  });

  await step('the approval never arrived: reviewing again resumes the same payment', async () => {
    const p = await paymentPage({ approve: (route) => route.abort('internetdisconnected') });
    await p.page.goto(`/c/${c.fixed.code}`);
    await reviewAndApprove(p.page);
    await p.page.getByRole('button', { name: 'Check payment status' }).click();
    await p.page.getByText('Your approval did not arrive').waitFor();
    await p.page.getByRole('button', { name: 'Review the same payment' }).click();
    await p.page.getByRole('heading', { name: 'Check before you approve' }).waitFor();
    const keys = p.log.filter((b) => b.action === 'prepare').map((b) => b.idempotencyKey);
    assert.equal(keys.length, 2);
    assert.equal(keys[0], keys[1], 'the same idempotency key');
    await p.context.close();
  });

  await step('a cancelled passkey sends nothing and leaves the review open', async () => {
    const p = await paymentPage({ approve: (route) => route.abort() });
    await p.page.goto(`/c/${c.fixed.code}`);
    await p.cdp.send('WebAuthn.setUserVerified', {
      authenticatorId: p.authenticatorId,
      isUserVerified: false,
    });
    await reviewAndApprove(p.page);
    await p.page.getByText('Nothing was signed or sent.').waitFor();
    await p.page.getByRole('button', { name: 'Approve with passkey' }).waitFor();
    assert.equal(p.log.filter((b) => b.action === 'approve').length, 0);
    await p.context.close();
  });
} finally {
  await browser.close();
  await stop(server);
  rmSync(resolve(ROOT, DB_DIR), { recursive: true, force: true });
}
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
