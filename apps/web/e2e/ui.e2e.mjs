// Interface checks (Prompt 19) against the PRODUCTION build: responsive layout, headings, touch
// targets, contrast, keyboard behaviour, and how the payment panel recovers from a lost connection.
//
// Everything is local and disposable: a seeded throwaway database (test/ui-seed.ts), random keys
// made for this run and a Stellar RPC address that cannot answer, so nothing reaches Testnet. The
// money-state steps replace the panel's API answers in the browser and use Chrome's virtual
// authenticator. They prove the interface's behaviour only, never a payment, Touch ID or a phone.
//
// Usage: npm run build && npm run test:ui   (needs Google Chrome; KEO_UI_PORT overrides port 3240)
import { execFileSync } from 'node:child_process';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { Keypair } from '@stellar/stellar-sdk';
import { chromium } from 'playwright-core';
import { createDemoDatabase } from '../../../scripts/demo-db.mjs';
import { portIsFree } from '../../../scripts/demo-env.mjs';
import { startRates } from './rates.mjs';
import { BROWSER, startServer, withCleanup } from './suite-process.mjs';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');
const PORT = Number(process.env.KEO_UI_PORT ?? 3240);
const BASE = `http://localhost:${PORT}`;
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

function seed(dir) {
  const out = execFileSync(process.execPath, ['--import', 'tsx', 'apps/web/test/ui-seed.ts', dir], {
    cwd: ROOT,
    env: { ...process.env, TSX_TSCONFIG_PATH: 'apps/web/test/tsconfig.json' },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  return JSON.parse(out.trim().split('\n').at(-1));
}

let rates;
const startKeo = (dir) =>
  startServer(resolve(ROOT, 'node_modules', '.bin', 'next'), ['start', '-p', String(PORT)], {
    cwd: resolve(ROOT, 'apps', 'web'),
    env: {
      ...process.env,
      NODE_ENV: 'production',
      KEO_APP_ENV: 'local',
      KEO_PGLITE_DIR: dir,
      KEO_WEBAUTHN_ORIGINS: BASE,
      DATABASE_URL: '',
      KEO_INDEXER: 'off',
      STELLAR_RPC_URL: 'https://127.0.0.1:9',
      KEO_RATES: 'on',
      KEO_RATES_URL: rates.url,
      FEE_SPONSOR_SECRET: Keypair.random().secret(),
      TEST_FUNDS_TREASURY_SECRET: Keypair.random().secret(),
      KEO_ENVELOPE_KEY: randomBytes(32).toString('base64'),
    },
  });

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

if (!(await portIsFree(PORT))) throw new Error(`port ${PORT} is in use; set KEO_UI_PORT`);
await withCleanup(async (own) => {
  const db = createDemoDatabase(ROOT, PORT, undefined, 'ui-e2e');
  own(db.remove, db.remove);
  const data = seed(db.dir);
  rates = await startRates();
  own(rates.close);
  const server = startKeo(db.dir);
  own(server.stop, server.kill);
  const browser = await chromium.launch(BROWSER);
  own(() => browser.close());
  await server.ready(`${BASE}/api/health`);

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
    [null, '/start'],
    [null, '/evidence?step=4'],
    [null, '/about-demo'],
    [null, '/create'],
    [null, '/collections'],
    [null, '/home'],
    ['organizer', '/home'],
    [null, '/beta'],
    [null, '/sign-in'],
    [null, '/sign-in?mode=create'],
    [null, '/activity'],
    [null, '/does-not-exist'],
    [null, `/c/${c.minimum.code}`],
    ['newcomer', `/c/${c.minimum.code}`],
    ['newcomer', '/home'],
    ['member', `/c/${c.fixed.code}`],
    ['member', `/c/${c.flexible.code}`],
    ['member', '/collections'],
    ['organizer', '/collections?tab=history'],
    ['newcomer', '/collections?tab=drafts'],
    ['organizer', `/collections/${c.uninvited.id}`],
    ['organizer', `/collections/${c.cancelled.id}`],
    ['member', '/activity'],
    ['member', '/profile'],
    ['organizer', `/collections/${c.minimum.id}`],
    ['organizer', `/collections/${c.locked.id}`],
    ['recipient', `/collections/${c.minimum.id}`],
    ['flexOrganizer', `/collections/${c.flexible.id}`],
    ['progressOrganizer', `/collections/${c.progress.id}`],
    ['crowdOrganizer', `/collections/${c.crowd.id}`],
    ['crowdRecipient', `/collections/${c.crowd.id}`],
    ['progressRecipient', '/activity'],
    ['organizer', '/create'],
    ['organizerNoWallet', `/collections/${c.toInvite.id}`],
    ['recipientNoWallet', `/collections/${c.accepting.id}`],
    ['waitingRecipient', `/collections/${c.waiting.id}`],
    ['recipientNoWallet', `/c/${c.flexible.code}`],
  ];
  const settle = async (page, path) => {
    await page.goto(path, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready.then(() => null));
  };

  // Opened now, before its closing date, and looked at again at the end of this run, after it: one
  // page of the organizer's and one of somebody about to join. The server's own clock decides.
  const beforeClosing = await open('closingOrganizer', { viewport: { width: 375, height: 812 } });
  const openAcross = await beforeClosing.newPage();
  const visitorAcross = await open('newcomer', { viewport: { width: 375, height: 812 } });
  const joinAcross = await visitorAcross.newPage();
  await step('before the closing date: sharing, pausing and joining are offered', async () => {
    assert.ok(Date.now() < c.closing.closesAt * 1000, 'the run started too slowly for this check');
    await settle(openAcross, `/collections/${c.closing.id}`);
    await openAcross.getByRole('button', { name: 'Share link' }).waitFor();
    await openAcross.getByRole('button', { name: 'Pause contributions' }).waitFor();
    await openAcross.getByText('Share the contribution link to start.').waitFor();
    await settle(joinAcross, `/c/${c.closing.code}`);
    await joinAcross.getByRole('button', { name: 'Join this collection' }).waitFor();
    assert.ok(Date.now() < c.closing.closesAt * 1000, 'the pages opened too slowly');
  });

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
        if (path === '/' || path === '/create') {
          const theme = await page.evaluate(() => {
            const style = getComputedStyle(document.body);
            const token = (name) =>
              style
                .getPropertyValue('--color-' + name)
                .trim()
                .toLowerCase();
            return {
              page: style.backgroundColor,
              browser: document.querySelector('meta[name="theme-color"]')?.content.toLowerCase(),
              quiet: token('surface-sunken'),
              soft: token('surface-brand-soft'),
              divider: token('border'),
              control: token('border-control'),
            };
          });
          assert.deepEqual(
            theme,
            {
              page: 'rgb(255, 255, 255)',
              browser: '#ffffff',
              quiet: '#eef4f0',
              soft: '#eef4f0',
              divider: '#d5e0d9',
              control: '#74857b',
            },
            at,
          );
        }
        if (path === '/') {
          const fonts = await page.evaluate(() =>
            window.performance.getEntriesByType('resource').map((r) => new URL(r.name).pathname),
          );
          assert.ok(fonts.includes('/fonts/inter-naira-wght-normal.woff2'), 'Missing naira subset');
          assert.ok(
            !fonts.includes('/fonts/inter-latin-ext-wght-normal.woff2'),
            'Unexpected extended font',
          );
        }
        // Text at 200%, on a 1280 px window: nothing may need sideways scrolling.
        await page.setViewportSize({ width: 1280, height: 900 });
        await page.addStyleTag({ content: 'html{font-size:200% !important}' }).catch(() => null);
        await page.evaluate(() => document.documentElement.style.setProperty('font-size', '200%'));
        const wide = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        if (wide > 0) found.zoom.push(`${at}: ${wide}px`);
        if (path === '/') {
          // A split amount can fit the viewport and still be unreadable. Check
          // the actual lines and the edges of its sewn label at 200% text.
          for (const width of [320, 390, 900, 1280, 1440]) {
            await page.setViewportSize({ width, height: 900 });
            const fits = await page.locator('.k-gift__cloth .k-num').evaluate((amount) => {
              const label = amount.closest('.k-sewn');
              const box = label.getBoundingClientRect();
              const range = document.createRange();
              range.selectNodeContents(amount);
              const text = range.getBoundingClientRect();
              const tag = document.querySelector('.k-gift__cloth .k-gift__tag');
              range.selectNodeContents(tag);
              const name = range.getBoundingClientRect();
              const root = document.documentElement;
              return (
                getComputedStyle(root).fontSize === '32px' &&
                root.scrollWidth <= root.clientWidth &&
                text.width > 0 &&
                amount.clientHeight <= Math.ceil(parseFloat(getComputedStyle(amount).lineHeight)) &&
                text.left >= box.left &&
                text.right <= box.right &&
                text.top >= box.top &&
                text.bottom <= box.bottom &&
                box.left >= 0 &&
                box.right <= root.clientWidth &&
                box.bottom <= tag.getBoundingClientRect().top &&
                name.height < 1.5 * parseFloat(getComputedStyle(tag).lineHeight) &&
                name.right <= root.clientWidth
              );
            });
            if (!fits)
              found.zoom.push(`${at} at ${width}: wedding total or recipient does not fit`);
          }
        }
        if (['/', '/demo', '/how-it-works', '/collections', '/beta', '/sign-in'].includes(path)) {
          for (const width of [320, 390]) {
            await page.setViewportSize({ width, height: 812 });
            const issues = await page.evaluate((tabs) => {
              const errors = [];
              const root = document.documentElement;
              if (root.scrollWidth > root.clientWidth) {
                const offenders = [...document.querySelectorAll('body *')].filter(
                  (el) => el.getBoundingClientRect().right > root.clientWidth + 0.5,
                );
                errors.push(
                  `overflow by ${root.scrollWidth - root.clientWidth}px: ${offenders
                    .slice(-8)
                    .map((el) => el.getAttribute('class') || el.tagName)
                    .join(', ')}`,
                );
              }
              if (tabs) {
                const links = [...document.querySelectorAll('.k-shell__topbar a')];
                if (links.length !== 5) errors.push('missing header links');
                for (const link of links) {
                  const box = link.getBoundingClientRect();
                  if (
                    !box.width ||
                    box.height < 44 ||
                    box.left < 0 ||
                    box.right > root.clientWidth + 0.5 ||
                    link.scrollWidth > link.clientWidth + 1
                  )
                    errors.push(link.href);
                }
              }
              return errors;
            }, path === '/collections');
            for (const issue of issues) found.zoom.push(`${at} at ${width}: ${issue}`);
          }
        }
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

  await step('beta introduction, passkey help and return to practice', async () => {
    const context = await open(null, { viewport: { width: 375, height: 812 } });
    const page = await context.newPage();
    await settle(page, '/beta');
    const main = page.getByRole('main');
    const table = main.getByRole('table', { name: 'Practice demo and beta compared' });
    await table.waitFor();
    for (const width of [574, 1024, 375]) {
      await page.setViewportSize({ width, height: 812 });
      const rows = await table.evaluate(async (element) => {
        await document.fonts.ready;
        return Array.from(element.rows, (row) =>
          Array.from(row.cells, (cell) => {
            const { left, right } = cell.getBoundingClientRect();
            return [left, right];
          }),
        );
      });
      for (const row of rows.slice(1)) {
        assert.deepEqual(row, rows[0], `beta headings align with each row at ${width}px`);
      }
    }
    await main.getByRole('link', { name: 'I have an invitation' }).click();
    await main.getByRole('button', { name: 'Continue with a passkey' }).waitFor();
    await main.getByText('What is a passkey?').click();
    await main.getByText(/Keo cannot reset the account/).waitFor();
    await main.getByRole('link', { name: 'I have no invitation' }).click();
    await main.getByRole('link', { name: 'Try the practice demo' }).click();
    await page.waitForURL('**/start');
    await context.close();
  });

  await step('home separates examples from personal work and activity', async () => {
    const context = await open(null);
    const page = await context.newPage();
    await settle(page, '/home');
    await page.getByRole('heading', { name: 'Examples to look at' }).waitFor();
    assert.equal(await page.locator('.k-ccard--feature').count(), 0);
    await page
      .getByRole('navigation', { name: 'App' })
      .getByRole('link', { name: 'Activity' })
      .click();
    await page.getByText('Nothing has happened yet.').waitFor();
    await context.close();
    const signed = await open('organizer');
    const mine = await signed.newPage();
    await settle(mine, '/home');
    await mine.locator('.k-ccard--feature').waitFor();
    assert.equal(await mine.getByText('Examples to look at').count(), 0);
    await signed.close();
  });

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

  await step('collections: three tabs with counts, keyboard, address and no jumping', async () => {
    const context = await open('organizer', { viewport: { width: 375, height: 812 } });
    const page = await context.newPage();
    await settle(page, '/collections');
    const tabs = page.getByRole('tablist', { name: 'Your collections' }).getByRole('tab');
    assert.deepEqual(await tabs.allInnerTexts(), ['Active 4', 'Drafts 0', 'History 1']);
    const top = () => tabs.first().evaluate((e) => e.getBoundingClientRect().top + window.scrollY);
    const start = await top();
    await tabs.first().focus();
    await page.keyboard.press('ArrowRight');
    await page.getByRole('heading', { name: 'No drafts' }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('tab'), 'drafts');
    assert.deepEqual([await top(), await page.evaluate(() => window.scrollY)], [start, 0]);
    await page.keyboard.press('End');
    await page.getByRole('heading', { name: 'Archived' }).waitFor();
    assert.deepEqual([await top(), await page.evaluate(() => window.scrollY)], [start, 0]);
    await page.reload();
    await page.getByRole('link', { name: 'Old notice board, Cancelled, Archived' }).click();
    await page.locator('main a[href="/collections?tab=history"]').click();
    await page.getByRole('heading', { name: 'Archived' }).waitFor();
    await context.close();
  });

  await step(
    'closed, and the network cannot be reached: said plainly, and not archived',
    async () => {
      const context = await open('closedOrganizer', { viewport: { width: 375, height: 812 } });
      const page = await context.newPage();
      await settle(page, `/collections/${data.collections.closed.id}`);
      const flag = page.getByText('Balance not confirmed', { exact: true });
      await page.getByText('The closing date has passed and nothing was collected.').waitFor();
      assert.equal(await flag.count(), 0);
      // The server has no network here (see STELLAR_RPC_URL): the check archiving needs cannot finish.
      await page.getByRole('button', { name: 'Archive', exact: true }).click();
      await page.getByText(/so this collection was not archived/).waitFor();
      await flag.waitFor();
      await page.getByText('The network could not be reached').first().waitFor(); // the panel agrees
      await page.getByText(/money that arrived late may not show yet.*last confirmed on/).waitFor();
      assert.equal(await page.getByRole('button', { name: 'Restore', exact: true }).count(), 0);
      await settle(page, '/collections?tab=history');
      await page
        .getByRole('link', { name: 'Farewell card for Coach Bello, Closed, Balance not confirmed' })
        .waitFor();
      await context.close();
    },
  );

  await step('late money is easy to find: in Active, labelled, for everyone in it', async () => {
    for (const who of ['flexOrganizer', 'member']) {
      const context = await open(who);
      const page = await context.newPage();
      await settle(page, '/collections');
      const card = page.getByRole('link', { name: /^Support for Mama Ngozi, Open,/ });
      const label = await card.getAttribute('aria-label');
      assert.match(label, /2\.00 test USDC to send/);
      assert.doesNotMatch(label, /Paid out/);
      await context.close();
    }
  });

  await step(
    'a cancelled invitation explains itself; an old tab cannot undo a cancel',
    async () => {
      const context = await open('organizer', { viewport: { width: 375, height: 812 } });
      const page = await context.newPage();
      const old = await context.newPage();
      const path = `/collections/${c.uninvited.id}`;
      await settle(old, path);
      await settle(page, path);
      await page.getByRole('heading', { name: 'You cancelled the invitation' }).waitFor();
      for (const name of ['Invite again', 'Duplicate and edit', 'Cancel collection'])
        assert.equal(await page.getByRole('button', { name }).count(), 1, name);

      // Invite again, then cancel only the invitation: the same choices return, with focus on them.
      await page.getByRole('button', { name: 'Invite again' }).click();
      await page.getByText('Private invitation link').waitFor();
      await page.getByRole('button', { name: 'Cancel invitation' }).click();
      const heading = page.getByRole('heading', { name: 'You cancelled the invitation' });
      await heading.waitFor();
      assert.ok(await heading.evaluate((e) => e === document.activeElement));

      // Escape leaves the confirmation without cancelling, and focus returns to the button.
      const ask = page.getByRole('button', { name: 'Cancel collection' });
      await ask.click();
      await page.getByRole('heading', { name: 'Cancel this collection for good?' }).waitFor();
      await page.keyboard.press('Escape');
      assert.ok(await ask.evaluate((e) => e === document.activeElement));
      await ask.click();
      // Two quick taps are one cancellation.
      await page.getByRole('button', { name: 'Yes, cancel it' }).dblclick();
      await page.getByText('Cancelled', { exact: true }).first().waitFor();
      // The server-rendered status can update before the client fetches chain progress.
      const inviteAgain = (tab) => tab.getByRole('button', { name: 'Invite again' });
      await inviteAgain(page).waitFor({ state: 'detached', timeout: 5000 });

      // The other tab still shows the old choices: the server refuses, and the page catches up.
      const [refused] = await Promise.all([
        old.waitForResponse(
          (response) =>
            response.request().method() === 'POST' &&
            new URL(response.url()).pathname === `/api${path}/chain`,
        ),
        inviteAgain(old).click(),
      ]);
      assert.equal(refused.status(), 409);
      assert.equal((await refused.json()).error.code, 'INVALID_TRANSITION');
      await old.getByText('Cancelled', { exact: true }).first().waitFor();
      await inviteAgain(old).waitFor({ state: 'detached', timeout: 5000 });
      assert.equal(await old.getByText('Private invitation link').count(), 0);
      await context.close();
    },
  );

  // ---- Share progress (K16). WhatsApp is a stand-in page: nothing leaves this machine.
  const progressPage = async (who, id, init) => {
    const context = await open(who, { viewport: { width: 375, height: 812 } });
    if (init) await context.addInitScript(init);
    const opened = [];
    await context.route('https://wa.me/**', (route) => {
      opened.push(route.request().url());
      return route.fulfill({ contentType: 'text/html', body: 'stand-in' });
    });
    const page = await context.newPage();
    await settle(page, `/collections/${id}`);
    const ask = page.getByRole('button', { name: 'Share progress' });
    return {
      context,
      page,
      ask,
      opened,
      preview: page.getByRole('region', { name: 'Message preview' }),
    };
  };

  /** The preview shows the title bold; what is copied or handed over marks it with asterisks (F04). */
  const sent = (shown) => shown.replace(/^.+/, (title) => `*${title}*`);
  const shot = async (page, name) => {
    if (process.env.KEO_UI_SHOTS)
      await page.screenshot({ path: `${process.env.KEO_UI_SHOTS}/${name}.png`, fullPage: true });
  };
  const onPhone = { viewport: { width: 375, height: 812 }, reducedMotion: 'reduce' };

  await step('more people than expected: words on the page and in the message', async () => {
    const context = await open('crowdOrganizer', onPhone);
    const page = await context.newPage();
    await settle(page, `/collections/${c.crowd.id}`);
    // Three contributed where two were expected: two facts, each with its own label (F01, D78).
    const people = await page.locator('#overview .k-people').innerText();
    assert.match(
      people,
      /^3 people contributed\s+Paid in full\s+3\s+Based on people who joined\s+Joined\s+3\s+/,
    );
    assert.match(people, /Contributors expected\s+2$/);
    await page.getByText('3 confirmed payments from 3 people').waitFor();
    assert.equal(await page.getByText('3 of 2').count(), 0);
    await page.getByRole('button', { name: 'Share progress' }).click();
    const text = await page.getByRole('region', { name: 'Message preview' }).innerText();
    assert.match(text, /^3 people have contributed so far\.$/m);
    assert.match(text, /^2 contributors expected\.$/m);
    assert.ok(!/confirmed payment|Tayo|Efe|Musa/.test(text), text);
    assert.ok(
      await page
        .getByRole('region', { name: 'Message preview' })
        .getByText('Office farewell lunch')
        .evaluate((e) => e.tagName === 'STRONG'),
    );
    await shot(page, 'crowd-organizer');
    await context.close();
  });

  await step('the recipient is addressed as "you" and can find the way to contribute', async () => {
    const context = await open('crowdRecipient', onPhone);
    const page = await context.newPage();
    await settle(page, `/collections/${c.crowd.id}`);
    await page.getByText('Only you can receive this money.').waitFor();
    assert.equal(await page.getByText('confirmed payments from').count(), 0);
    await shot(page, 'crowd-recipient');
    await page.getByRole('link', { name: 'Contribute to this collection' }).click();
    await page.waitForURL((u) => u.pathname === `/c/${c.crowd.code}`);
    await page.getByText('You receive this collection.').waitFor();
    await shot(page, 'crowd-recipient-join');
    await context.close();
    const paid = await open('progressRecipient', onPhone);
    const p2 = await paid.newPage();
    await settle(p2, '/activity');
    await p2.getByText('You received', { exact: true }).waitFor();
    await p2.getByText('3.125 test USDC').waitFor();
    await shot(p2, 'recipient-activity');
    await paid.close();
  });

  await step('an invitation shows the estimate and end; declining is confirmed there', async () => {
    const context = await open('newcomer', onPhone);
    const page = await context.newPage();
    await settle(page, `/invite#${data.invitation}`);
    assert.equal(new URL(page.url()).hash, '', 'the token leaves the address bar');
    await page.getByText('About ₦2,000', { exact: true }).waitFor();
    await page.getByText(/^Rate of \d+ \w+ \d{4} \(WAT\)/).waitFor();
    await page.getByRole('link', { name: 'Rates By Exchange Rate API' }).waitFor();
    await page.getByText('Accept before').waitFor();
    assert.deepEqual(await page.evaluate(inspect), []);
    await shot(page, 'invitation');
    const image = await page.locator('meta[property="og:image"]').getAttribute('content');
    assert.match(image, /\/brand\/keo-share\.png$/);
    assert.equal(await page.locator('meta[property="og:url"]').count(), 0);
    await page.getByRole('button', { name: 'Decline' }).click();
    await page.getByRole('heading', { level: 1, name: 'You declined this invitation' }).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.tagName), 'H1');
    assert.equal(new URL(page.url()).pathname, '/invite');
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 812 });
      assert.deepEqual(await page.evaluate(inspect), [], `at ${width}`);
    }
    assert.deepEqual(await page.evaluate(contrast), []);
    await page.setViewportSize(onPhone.viewport);
    await shot(page, 'declined');
    // The link is spent: opening it again says so.
    const again = await context.newPage();
    await settle(again, `/invite#${data.invitation}`);
    await again.getByText('It was declined.').waitFor();
    await context.close();
  });

  /** The network card states what the network holds, and nothing about paying: the same words always. */
  const confirmed = async (page, when) => {
    const notice = page.locator('.k-notice', { hasText: 'Opened on the test network' });
    await notice.waitFor();
    assert.equal(
      (await notice.innerText()).replace(/\s+/g, ' ').trim(),
      'Opened on the test network The collection exists on the network with these locked terms and this recipient.',
      when,
    );
    assert.equal(await page.getByText(/can now pay/i).count(), 0, when);
  };

  await step('closed: the network confirmation does not say that members can pay', async () => {
    for (const who of ['closedOrganizer', 'closedRecipient']) {
      const context = await open(who, onPhone);
      const page = await context.newPage();
      await settle(page, `/collections/${c.closed.id}`);
      await page.getByText('Closed', { exact: true }).first().waitFor();
      await confirmed(page, who);
      await context.close();
    }
  });

  await step('pause and resume: asks first, everyone sees it, the way to pay is gone', async () => {
    const context = await open('crowdOrganizer', onPhone);
    const page = await context.newPage();
    await settle(page, `/collections/${c.crowd.id}`);
    const toggle = page.getByRole('button', { name: /^(Pause|Resume) contributions$/ });
    // What the organizer sends out (the share sheet and the progress message) follows the pause.
    const sharing = async () => {
      await page.evaluate(() => {
        window.shared = null;
        window.navigator.share = async (d) => void (window.shared = d);
      });
      await page.getByRole('button', { name: 'Share link' }).click();
      await page.waitForFunction(() => window.shared !== null);
      const preview = page.getByRole('region', { name: 'Message preview' });
      if (!(await preview.count()))
        await page.getByRole('button', { name: 'Share progress' }).click();
      const { text, url } = await page.evaluate(() => window.shared);
      assert.ok(url.endsWith(`/c/${c.crowd.code}`), url);
      return { invitation: text, progress: await preview.innerText() };
    };
    await page.getByRole('heading', { name: 'Invite people to contribute' }).waitFor();
    const before = await sharing();
    await confirmed(page, 'organizer, active');
    const recipient = await open('crowdRecipient', onPhone);
    const theirs = await recipient.newPage();
    await settle(theirs, `/collections/${c.crowd.id}`);
    await confirmed(theirs, 'recipient, active');
    assert.match(before.invitation, /^Contribute to Office farewell lunch on Keo/);
    assert.ok(!/paused/i.test(before.progress));
    await toggle.click();
    const ask = page.getByRole('dialog', { name: 'Pause contributions?' });
    await ask.getByText('Payments already submitted can still arrive and count.').waitFor();
    await ask.getByText(/still closes on .*2027/).waitFor();
    assert.deepEqual(await page.evaluate(inspect), []);
    if (process.env.KEO_UI_SHOTS)
      await page.screenshot({ path: `${process.env.KEO_UI_SHOTS}/pause-ask.png` });
    await ask.getByRole('button', { name: 'Yes, pause' }).click();
    await page.getByRole('button', { name: 'Resume contributions' }).waitFor();
    await ask.waitFor({ state: 'detached' });
    assert.equal(
      await page.evaluate(() => document.activeElement.textContent.trim()),
      'Resume contributions',
      'focus stays on the control',
    );
    await page.locator('.k-ccard__tags').getByText('Contributions paused').waitFor();
    assert.equal(
      await page.getByRole('link', { name: 'Contribute to this collection' }).count(),
      0,
    );
    await page.getByRole('heading', { name: 'Invite people to join' }).waitFor();
    assert.equal(await page.getByText('Invite people to contribute').count(), 0);
    await confirmed(page, 'organizer, paused');
    const during = await sharing();
    assert.match(
      during.invitation,
      /^Join Office farewell lunch .*Payments through Keo are paused/,
    );
    assert.match(during.progress, /^Contributions through Keo are paused for now\./m);
    assert.ok(!during.progress.includes('still to pay'));
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 812 });
      assert.deepEqual(await page.evaluate(inspect), [], `at ${width}`);
    }
    assert.deepEqual(await page.evaluate(contrast), []);
    await page.setViewportSize(onPhone.viewport);
    await shot(page, 'paused-organizer');

    // Somebody with the link and no account, and the recipient, who has no control.
    const visitor = await open(null, onPhone);
    const link = await visitor.newPage();
    await settle(link, `/c/${c.crowd.code}`);
    await link.getByText('The organizer has paused new payments through Keo').waitFor();
    await link.getByRole('link', { name: 'Sign in to join' }).waitFor();
    const title = await link.locator('meta[property="og:title"]').getAttribute('content');
    assert.equal(title, 'Keo: giving together', 'the shared preview stays generic');
    assert.deepEqual(await link.evaluate(inspect), []);
    assert.deepEqual(await link.evaluate(contrast), []);
    await shot(link, 'paused-visitor');
    await theirs.reload({ waitUntil: 'networkidle' });
    await theirs.getByText('The organizer has paused new payments through Keo').waitFor();
    await confirmed(theirs, 'recipient, paused');
    assert.equal(await theirs.getByRole('button', { name: /contributions$/ }).count(), 0);
    const refused = await theirs.evaluate(async (id) => {
      const r = await fetch(`/api/collections/${id}/chain`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-keo-request': '1' },
        body: JSON.stringify({ action: 'resume-contributions' }),
      });
      return [r.status, (await r.json()).error.code];
    }, c.crowd.id);
    assert.deepEqual(refused, [404, 'NOT_FOUND'], 'nor by asking the server directly');

    // A member who paid the full amount, on the shared link: both facts, once, and nothing to pay.
    const paidUp = await open('crowdMember', onPhone);
    const paid = await paidUp.newPage();
    const paidInFull = paid.getByText('You have paid the full amount. Nothing more is needed.');
    const pausedNotice = paid.getByText('Contributions paused');
    const pay = paid.getByRole('button', { name: /review payment|approve with passkey/i });
    await settle(paid, `/c/${c.crowd.code}`);
    await paidInFull.waitFor();
    assert.equal(await pausedNotice.count(), 1, 'the pause is said once');
    assert.equal(await pay.count(), 0);
    assert.deepEqual(await paid.evaluate(inspect), []);
    await shot(paid, 'paused-paid-in-full');
    // The closing date passes: closed is all it says, even if an answer still mentioned the pause.
    await paid.route(`**/api/collections/${c.crowd.id}/contributions`, async (route) => {
      const r = await route.fetch();
      const v = await r.json();
      if (v.release) v.release.deadlinePassed = true;
      assert.equal(v.paused, true);
      return route.fulfill({ response: r, json: v });
    });
    await paid.reload({ waitUntil: 'networkidle' });
    await paid.getByText('This collection has closed').waitFor();
    assert.equal(await pausedNotice.count(), 0, 'closed wins');
    assert.equal(await pay.count(), 0);

    await toggle.click();
    await page.getByRole('button', { name: 'Pause contributions' }).waitFor();
    await page.getByRole('link', { name: 'Contribute to this collection' }).waitFor();
    assert.equal(await page.getByText('Contributions paused', { exact: true }).count(), 0);
    await page.getByRole('heading', { name: 'Invite people to contribute' }).waitFor();
    assert.deepEqual(await sharing(), before, 'a resume restores both messages');
    await confirmed(page, 'organizer, resumed');
    await theirs.reload({ waitUntil: 'networkidle' });
    await confirmed(theirs, 'recipient, resumed');
    await link.reload({ waitUntil: 'networkidle' });
    assert.equal(await link.getByText('Contributions paused').count(), 0);
    for (const x of [context, visitor, recipient, paidUp]) await x.close();
  });

  await step('payout review: the reason is a left-aligned line under its label', async () => {
    const context = await open('crowdOrganizer', onPhone);
    const page = await context.newPage();
    const now = new Date().toISOString();
    let base = null;
    const paidOut = [
      { txHash: 'b'.repeat(64), ledger: 2, closedAt: now, amountBase: '31250000' },
      { txHash: 'a'.repeat(64), ledger: 1, closedAt: now, amountBase: '31250000' },
    ];
    await page.route(`**/api/collections/${c.crowd.id}/contributions`, async (route) => {
      const body = route.request().method() === 'GET' ? {} : route.request().postDataJSON();
      if (body.action === 'release-prepare')
        return route.fulfill({
          json: {
            requestId: 'r9',
            challenge: randomBytes(32).toString('base64url'),
            credentialId: randomBytes(16).toString('base64url'),
            rpId: 'localhost',
            review: {
              amountBase: '31250000',
              pot: `C${'A'.repeat(55)}`,
              recipient: `C${'B'.repeat(55)}`,
              caller: `C${'D'.repeat(55)}`,
              reason: 'late-funds',
              asset: 'USDC',
            },
          },
        });
      base ??= await (await route.fetch({ method: 'GET', postData: undefined })).json();
      return route.fulfill({
        json: {
          ...base,
          walletReady: true,
          verification: { ...base.verification, status: 'verified', checkedAt: now },
          reconciliation: { ...base.reconciliation, outcome: 'reconciled', checkedAt: now },
          release: {
            ...base.release,
            payouts: paidOut,
            balanceBase: '31250000',
            decision: { allowed: true, reason: 'late-funds' },
            requests: paidOut.map((p, i) => ({
              requestId: `done${i}`,
              state: 'done',
              amountBase: p.amountBase,
              txHash: p.txHash,
              createdAt: now,
            })),
          },
        },
      });
    });
    await settle(page, `/collections/${c.crowd.id}`);
    await page.getByText('payout 2', { exact: true }).waitFor();
    assert.equal(await page.getByRole('list', { name: 'Your payout requests' }).count(), 0);
    await shot(page, 'payouts');
    await page.getByRole('button', { name: /^Review payout/ }).click();
    const row = page.getByRole('dialog').locator('.k-summary__row--stacked');
    await row.waitFor();
    for (const width of [320, 375, 1440]) {
      await page.setViewportSize({ width, height: 812 });
      const r = await row.evaluate((e) => {
        const [dt, dd] = [e.querySelector('dt'), e.querySelector('dd')];
        const [a, b, all] = [dt, dd, e].map((x) => x.getBoundingClientRect());
        return {
          below: b.top >= a.bottom,
          left: Math.abs(b.left - all.left) < 1,
          full: b.width > all.width * 0.95,
          align: getComputedStyle(dd).textAlign,
        };
      });
      assert.deepEqual(r, { below: true, left: true, full: true, align: 'left' }, `at ${width}`);
      assert.deepEqual(await page.evaluate(inspect), [], `at ${width}`);
    }
    await page.setViewportSize(onPhone.viewport);
    if (process.env.KEO_UI_SHOTS)
      await page.screenshot({ path: `${process.env.KEO_UI_SHOTS}/payout-review.png` });
    await context.close();
  });

  await step('share progress: matches the page, and WhatsApp opens only on a tap', async () => {
    const p = await progressPage('progressOrganizer', c.progress.id);
    assert.equal(await p.preview.count(), 0);
    await p.ask.click();
    const text = await p.preview.innerText();
    const card = await p.page.locator('#overview .k-total').innerText();
    assert.match(card, /4\.125 test USDC/);
    assert.match(card, /About ₦6,600\s+Rate of/);
    assert.match(text, /^Total collected: 4\.125 test USDC\.$/m);
    assert.ok(!/[₦£€$]|estimate|rate|www\./i.test(text), text);
    assert.match(card, /3\.125 test USDC already sent to Nafiu/);
    assert.match(text, /Already sent to Nafiu: 3\.125 test USDC\./);
    assert.match(text, /2 people have contributed so far\./);
    assert.match(text, /1 person has paid in full\.\n1 person has paid part\./);
    assert.match(text, /^4 contributors expected\.$/m);
    assert.match(text, /still to pay: Benard, Halima\./);
    assert.ok(!text.includes(c.progress.code) && !text.includes('http'), text);
    for (const width of WIDTHS) {
      await p.page.setViewportSize({ width, height: 812 });
      assert.deepEqual(await p.page.evaluate(inspect), [], `at ${width}`);
    }
    assert.deepEqual(await p.page.evaluate(contrast), []);
    assert.deepEqual(p.opened, []);
    await p.page.setViewportSize({ width: 375, height: 812 });
    if (process.env.KEO_UI_SHOTS) {
      await p.preview.scrollIntoViewIfNeeded();
      await p.page.screenshot({ path: `${process.env.KEO_UI_SHOTS}/progress-375.png` });
    }
    const [chat] = await Promise.all([
      p.context.waitForEvent('page'),
      p.page.getByRole('link', { name: 'Open WhatsApp' }).click(),
    ]);
    await chat.waitForLoadState();
    assert.equal(p.opened.length, 1);
    assert.equal(new URL(p.opened[0]).searchParams.get('text'), sent(text));
    await p.context.close();
  });

  await step(
    'share progress: copy gives the same text; if blocked, it can be selected',
    async () => {
      const ok = await progressPage('progressOrganizer', c.progress.id, () => {
        Object.defineProperty(window.navigator, 'clipboard', {
          value: { writeText: async (t) => void (window.copied = t) },
        });
      });
      await ok.ask.click();
      await ok.page.getByRole('button', { name: 'Copy text' }).click();
      await ok.page.getByText('Copied. Paste it into WhatsApp or any chat.').waitFor();
      assert.equal(await ok.page.evaluate(() => window.copied), sent(await ok.preview.innerText()));
      await ok.context.close();

      const no = await progressPage('progressOrganizer', c.progress.id, () => {
        Object.defineProperty(window.navigator, 'clipboard', {
          value: { writeText: () => Promise.reject(new Error('blocked')) },
        });
        document.execCommand = () => false;
      });
      await no.ask.focus();
      await no.page.keyboard.press('Enter');
      await no.page.getByRole('button', { name: 'Copy text' }).press('Enter');
      const field = no.page.getByRole('textbox', { name: /Select this text and copy it/ });
      await field.waitFor();
      assert.equal(await field.inputValue(), sent(await no.preview.innerText()));
      assert.ok(
        await field.evaluate(
          (e) =>
            e === document.activeElement &&
            e.selectionStart === 0 &&
            e.selectionEnd === e.value.length,
        ),
      );
      assert.deepEqual(await no.page.evaluate(inspect), []);
      assert.deepEqual([...ok.opened, ...no.opened], []);
      await no.context.close();
    },
  );

  await step(
    'share progress: a lone gift stays private, and only the organizer has it',
    async () => {
      const p = await progressPage('flexOrganizer', c.flexible.id);
      await p.ask.click();
      const text = await p.preview.innerText();
      assert.match(text, /The total is not shown while only one person has contributed/);
      assert.ok(!/123|₦|Ada/.test(text), text);
      await p.context.close();
      for (const [who, id] of [
        ['member', c.flexible.id],
        ['progressRecipient', c.progress.id],
      ]) {
        const q = await progressPage(who, id);
        await q.page.getByRole('heading', { level: 1 }).waitFor();
        assert.equal(await q.ask.count(), 0, who);
        await q.context.close();
      }
    },
  );

  // ---- Payment panel. The answers below are scripted; the server is never asked to move money.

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
      open: !state.paused && !state.closed,
      paused: (state.paused && !state.closed) ?? false,
      release: base.release && {
        ...base.release,
        deadlineUnix: state.deadlineUnix ?? base.release.deadlineUnix,
        deadlinePassed: state.closed ?? base.release.deadlinePassed,
      },
      walletReady: script.walletReady ?? base.walletReady,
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
    const panel = `**/api/collections/${script.id ?? c.fixed.id}/contributions`;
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
        if (script.prepare) return script.prepare(route);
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
    return { context, page, log, cdp, authenticatorId, state };
  };
  await step('Enter prepares one valid payment and never approves it', async () => {
    const p = await paymentPage({ id: c.minimum.id, walletReady: true });
    const { page, log } = p;
    await page.goto(`/c/${c.minimum.code}`);
    const field = page.getByLabel('Amount (test USDC)');
    await field.fill('0.01');
    await field.press('Enter');
    assert.equal(
      log.some((b) => b.action === 'prepare'),
      false,
    );
    await field.fill('3.125');
    await field.press('Enter');
    const heading = page.getByRole('heading', { name: 'Check before you approve' });
    await heading.waitFor();
    await page.keyboard.press('Enter');
    assert.ok(await heading.isVisible());
    assert.equal(log.filter((b) => b.action === 'prepare').length, 1);
    assert.equal(
      log.some((b) => b.action === 'approve'),
      false,
    );
    await p.context.close();
  });

  const reviewAndApprove = async (page) => {
    await page.getByRole('button', { name: 'Review payment' }).click();
    await page.getByRole('heading', { name: 'Check before you approve' }).waitFor();
    await page.getByRole('button', { name: 'Approve with passkey' }).click();
  };

  for (const [width, height] of [
    [375, 667],
    [1440, 900],
  ]) {
    await step(
      `sign-in shows the passkey button on the first screen and keeps it in place at ${width}px`,
      async () => {
        const context = await open(null, { viewport: { width, height } });
        try {
          const page = await context.newPage();
          await page.addInitScript(() => {
            globalThis.navigator.credentials.get = async () => {
              throw new globalThis.DOMException('Cancelled', 'NotAllowedError');
            };
          });
          await settle(page, '/sign-in');
          const button = page.getByRole('button', { name: 'Continue with a passkey', exact: true });
          const place = () =>
            button.evaluate((el) => {
              const r = el.getBoundingClientRect();
              return [r.top + window.scrollY, r.bottom + window.scrollY];
            });
          const start = await place();
          assert.ok(start[1] <= height, `the button ends at ${start[1]}px of ${height}px`);
          const question = page.getByRole('main').locator('summary');
          assert.equal(await question.count(), 1, 'one question');
          await question.click();
          await page.getByText('If you lose it.').waitFor();
          assert.deepEqual(await place(), start, 'reading the answer moves nothing above it');
          await question.click();
          await button.click();
          await page.getByText('Sign-in was cancelled or timed out').waitFor();
          assert.deepEqual(await place(), start, 'cancelling the prompt keeps the button there');
          await page.getByRole('button', { name: 'Create your Keo account' }).click();
          const limit = await page
            .getByText('Keo cannot recover a lost passkey yet')
            .evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
          assert.ok(limit < (await place())[0], 'the recovery limit is read before the button');
        } finally {
          await context.close();
        }
      },
    );
  }

  await step('cover follows the occasion, manual choice or photo', async () => {
    const context = await open('organizer', { viewport: { width: 375, height: 812 } });
    try {
      const page = await context.newPage();
      await settle(page, '/create');
      const title = page.locator('[name=title]');
      const note = page.locator('.k-cover-note');
      for (const text of ['Hospital visit', 'Mosque renovation', 'Nafiu’s wedding']) {
        await title.fill(text);
        assert.match(await note.innerText(), /Suggested · Giving/);
      }
      await page.locator('[name=occasion]').selectOption({ label: 'Birthday' });
      assert.match(await note.innerText(), /Birthday/);
      // The choices stay folded away until asked for, and a photo of your own comes first (D80).
      assert.equal(await page.locator('.k-cover-grid').isVisible(), false);
      const change = page.getByRole('button', { name: 'Change cover' });
      assert.equal(await change.getAttribute('aria-expanded'), 'false');
      await change.click();
      assert.equal(await change.getAttribute('aria-expanded'), 'true');
      const above = async (a, b) =>
        (await page.locator(a).boundingBox()).y < (await page.locator(b).boundingBox()).y;
      assert.ok(await above('.k-upload', '.k-cover-grid'), 'upload first');
      await page.locator('.k-cover-grid button').filter({ hasText: 'Community' }).click();
      await title.fill('University reunion');
      assert.match(await note.innerText(), /Community/);
      await page.getByText('Use suggestion').click();
      assert.match(await note.innerText(), /Suggested · Birthday/);
      await page.locator('[name=occasion]').selectOption('');
      assert.match(await note.innerText(), /Suggested · Giving/);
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
      assert.match(await note.innerText(), /Suggested · Giving/);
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
      .filter({ hasText: /About \$.*1 test USDC is shown as 1 US dollar/ })
      .last()
      .waitFor();
    await p.page
      .getByRole('dialog')
      .getByText(/^About \$/)
      .waitFor();
    if (process.env.KEO_UI_SHOTS)
      await p.page.screenshot({ path: `${process.env.KEO_UI_SHOTS}/payment-review.png` });
    await p.context.close();
  });

  await step('payment works the same while no estimate can be had', async () => {
    const p = await paymentPage({ approve: (route) => route.abort('internetdisconnected') });
    await p.page.route('**/api/collections/*/estimates', (route) =>
      route.abort('internetdisconnected'),
    );
    await p.page.goto(`/c/${c.fixed.code}`);
    await p.page.getByText('Estimate unavailable').first().waitFor();
    assert.deepEqual(await p.page.evaluate(inspect), []);
    await reviewAndApprove(p.page);
    await p.page.getByText('Checking payment status').waitFor(); // it was sent on for payment
    assert.equal(p.log.filter((b) => b.action === 'approve').length, 1);
    await p.context.close();
  });

  await step('an estimate past its 48 hours never comes back, also not in the review', async () => {
    const p = await paymentPage({});
    const old = p.page.getByText(/^About ₦/);
    const answered = p.page.waitForResponse('**/api/collections/*/estimates');
    await p.page.goto(`/c/${c.fixed.code}`);
    assert.ok((await (await answered).json()).estimate.text.startsWith('₦'));
    await p.page.getByText('Working out an estimate…').waitFor({ state: 'detached' });
    const before = await old.count();
    const open = p.page.getByRole('button', { name: 'Review payment' });
    const dialog = p.page.getByRole('dialog');
    // From here the server gives no estimates.
    await p.page.route('**/api/collections/*/estimates', (route) => route.abort());
    // Two days later on the same open page, before any timer has run: the review is opened.
    await p.page.evaluate(() => {
      const now = Date.now;
      Date.now = () => now() + 48 * 3_600_000;
      window.seenOld = [];
      const look = () => {
        const t = document.querySelector('dialog')?.textContent ?? '';
        if (t.includes('About ₦')) window.seenOld.push(t);
      };
      new window.MutationObserver(look).observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    });
    await open.click();
    await dialog.getByText('Estimate unavailable').waitFor();
    assert.deepEqual(await p.page.evaluate(() => window.seenOld), []);
    assert.match(await dialog.innerText(), /test USDC/);
    // The figure already on the page goes too, as soon as the page is looked at again.
    await p.page.evaluate(() => document.dispatchEvent(new window.Event('visibilitychange')));
    await p.page.getByText('Estimate unavailable').nth(1).waitFor();
    assert.equal(await old.count(), before - 1);
    await dialog.getByRole('button', { name: 'Approve with passkey' }).waitFor();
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

  await step(
    'a review from before a pause: refused, said once, and no way to try again',
    async () => {
      const p = await paymentPage({
        approve: (route, state) => {
          state.paused = true;
          state.attempts = [];
          return route.fulfill({
            status: 409,
            json: {
              error: {
                code: 'CONTRIBUTIONS_PAUSED',
                message:
                  'The organizer has paused contributions, so Keo did not start a new payment.',
              },
            },
          });
        },
      });
      await p.page.goto(`/c/${c.fixed.code}`);
      await reviewAndApprove(p.page);
      await p.page.getByText('Your payment was not started').waitFor();
      assert.equal(await p.page.getByText('Contributions paused').count(), 1, 'said once');
      assert.equal(await p.page.locator('.k-notice--danger').count(), 0);
      for (const name of ['Review payment', 'Approve with passkey', 'Check payment status'])
        assert.equal(await p.page.getByRole('button', { name }).count(), 0, name);
      assert.deepEqual(await p.page.evaluate(inspect), []);
      await shot(p.page, 'paused-member');
      // Coming back to the tab after the organizer resumed: the usual way to pay, no old refusal.
      await p.page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { value: false, configurable: true });
      });
      const loads = p.state.loads;
      p.state.paused = false;
      await p.page.evaluate(() => document.dispatchEvent(new globalThis.Event('visibilitychange')));
      await p.page.getByRole('button', { name: 'Review payment' }).waitFor();
      assert.equal(await p.page.getByText('Contributions paused').count(), 0);
      assert.equal(await p.page.getByText('Your payment was not started').count(), 0);
      assert.ok(p.state.loads > loads);
      assert.equal(p.log.filter((b) => b.action === 'approve').length, 1);
      await p.context.close();
    },
  );

  // ---- The closing date passes while a page is open. The page's clock is moved by the test, and the
  // scripted server closes at the same moment.
  const closingPage = async (script) => {
    const p = await paymentPage(script);
    await p.page.clock.install({ time: new Date() });
    p.state.deadlineUnix = Math.floor(Date.now() / 1000) + 3_600;
    p.refreshes = 0;
    p.page.on('request', (r) => {
      if (r.headers().rsc && r.url().includes(`/c/${c.fixed.code}`)) p.refreshes++;
    });
    p.close = async () => {
      p.state.closed = true;
      await p.page.clock.fastForward(3_605_000);
    };
    p.hide = (hidden) =>
      p.page.evaluate((h) => {
        Object.defineProperty(document, 'hidden', { value: h, configurable: true });
        document.dispatchEvent(new window.Event('visibilitychange'));
      }, hidden);
    p.nothingToPay = async () => {
      for (const name of ['Review payment', 'Approve with passkey', 'Review the same payment'])
        assert.equal(await p.page.getByRole('button', { name }).count(), 0, name);
      assert.equal(await p.page.getByText('Left to pay').count(), 0);
      assert.equal(await p.page.getByText(/pay at least/i).count(), 0);
    };
    await p.page.goto(`/c/${c.fixed.code}`);
    await p.page.getByRole('button', { name: 'Review payment' }).waitFor();
    return p;
  };

  await step(
    'closing with a review open: it goes, says why, and the page is refreshed',
    async () => {
      const p = await closingPage({});
      await p.page.getByText('Left to pay').waitFor();
      await p.page.getByRole('button', { name: 'Review payment' }).click();
      await p.page.getByRole('button', { name: 'Approve with passkey' }).waitFor();
      const refreshes = p.refreshes;
      await p.close();
      await p.page.getByText('This collection has closed').waitFor();
      await p.page.getByText('The collection closed before you approved this payment.').waitFor();
      await p.nothingToPay();
      await p.page.waitForTimeout(500);
      assert.equal(p.refreshes, refreshes + 1, 'the page around it once, with no balance change');
      assert.equal(p.log.filter((b) => b.action === 'approve').length, 0);
      assert.deepEqual(await p.page.evaluate(inspect), []);
      await shot(p.page, 'closed-while-reviewing');
      await p.context.close();
    },
  );

  await step('closing with a payment on its way: it stays listed and is credited', async () => {
    const p = await closingPage({
      approve: (route, state, attempt) => {
        state.attempts = [attempt('submitted')];
        return route.fulfill({ json: { requestId: 'r1', state: 'submitted' } });
      },
      refresh: (state, attempt) => {
        if (state.arrived) state.attempts = [attempt('credited')];
      },
    });
    await reviewAndApprove(p.page);
    await p.page.getByText('Sent, waiting for the network').waitFor();
    // The page is in the background when the date passes, and looked at again later.
    await p.hide(true);
    const loads = p.state.loads;
    await p.close();
    assert.equal(p.state.loads, loads, 'a hidden page asks nothing');
    await p.hide(false);
    await p.page.getByText('This collection has closed').waitFor();
    await p.page.getByText('Sent, waiting for the network').waitFor();
    await p.nothingToPay();
    p.state.arrived = true;
    await p.page.getByRole('button', { name: 'Check payment status' }).first().click();
    await p.page.getByText('Sent, waiting for the network').waitFor({ state: 'detached' });
    assert.equal(p.log.filter((b) => b.action === 'approve').length, 1);
    await p.context.close();
  });

  await step(
    'closing with an approval unanswered: its status stays, a retry does not',
    async () => {
      const p = await closingPage({ approve: (route) => route.abort('internetdisconnected') });
      await reviewAndApprove(p.page);
      await p.page.getByText('Checking payment status').waitFor();
      await p.page.getByRole('button', { name: 'Check payment status' }).click();
      await p.page.getByRole('button', { name: 'Review the same payment' }).waitFor();
      await p.close();
      await p.page.getByText('This collection has closed', { exact: true }).waitFor();
      await p.page.getByText('Keo has no record of approval yet').waitFor();
      await p.nothingToPay();
      await p.page.getByRole('button', { name: 'Check payment status' }).waitFor();
      assert.deepEqual(await p.page.evaluate(inspect), []);
      await shot(p.page, 'closed-unanswered');
      await p.context.close();
    },
  );

  await step('a device clock that runs ahead asks again, and closes when Keo does', async () => {
    const p = await closingPage({});
    const loads = p.state.loads;
    await p.page.clock.fastForward(3_605_000);
    await p.page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'));
    await p.page.getByRole('button', { name: 'Review payment' }).waitFor();
    assert.equal(p.state.loads, loads + 1);
    p.state.closed = true;
    await p.page.clock.fastForward(10_000);
    await p.page.getByText('This collection has closed').waitFor();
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

  // ---- Wallet setup. The affordability answers are scripted except where a step says otherwise.
  const quote = (state, fee = null) => ({
    state,
    feeStroops: fee,
    capStroops: '1100000',
    checkedAt: new Date().toISOString(),
  });
  /** A phone-sized profile of an account without a wallet. `script.quote(n)` answers check n. */
  const walletPage = async (script, { anchoring = true } = {}) => {
    const context = await open('newcomer', {
      viewport: { width: 375, height: 667 },
      hasTouch: true,
      isMobile: true,
    });
    const page = await context.newPage();
    await page.clock.install();
    if (!anchoring)
      // Safari's position: no scroll anchoring, and the browser says so.
      await page.addInitScript(() => {
        const supports = globalThis.CSS.supports.bind(globalThis.CSS);
        globalThis.CSS.supports = (...a) => (a[0] === 'overflow-anchor' ? false : supports(...a));
        document.addEventListener('DOMContentLoaded', () => {
          document.documentElement.style.overflowAnchor = 'none';
          document.body.style.overflowAnchor = 'none';
        });
      });
    const seen = { quotes: 0, deploys: 0 };
    await page.route('**/api/wallet/affordability', async (route) => {
      seen.quotes++;
      const a = script.quote(seen.quotes);
      if (a === 'fail') return route.abort('internetdisconnected');
      return route.fulfill({ json: a });
    });
    await page.route('**/api/wallet', async (route) => {
      if (route.request().method() === 'GET') {
        if (!script.wallet) return route.continue();
        return route.fulfill({ json: script.wallet() });
      }
      seen.deploys++;
      return script.deploy(route);
    });
    await page.goto('/profile');
    /** Leaves for `ms`, then comes back to the tab. */
    const comeBack = async (ms) => {
      await page.clock.fastForward(ms);
      await page.evaluate(() => document.dispatchEvent(new globalThis.Event('visibilitychange')));
    };
    const card = page.locator('[data-wallet-setup]');
    const shows = (state) => page.locator(`[data-wallet-setup="${state}"]`).waitFor();
    return { context, page, seen, comeBack, card, shows };
  };
  const setUp = 'Set up my test wallet';

  await step('wallet: an unreachable network is said plainly (real server answer)', async () => {
    const context = await open('newcomer', { viewport: { width: 375, height: 667 } });
    const page = await context.newPage();
    await page.goto('/profile');
    await page.getByText('Keo cannot check the test network right now').waitFor();
    assert.equal(await page.getByRole('button', { name: setUp }).count(), 0);
    await context.close();
  });

  await step('wallet: too expensive says why, offers no setup and promises nothing', async () => {
    const p = await walletPage({ quote: () => quote('too-expensive', '336856211') });
    await p.shows('too-expensive');
    const text = await p.card.innerText();
    assert.match(text, /asks about 33\.686 test XLM/);
    assert.match(text, /pays up to 0\.11/);
    assert.match(text, /cannot notify you/);
    assert.equal(await p.page.getByRole('button', { name: setUp }).count(), 0);
    assert.equal(p.seen.deploys, 0);
    // A second tap straight away is answered here, without another request.
    await p.page.getByRole('button', { name: 'Check again' }).tap();
    await p.page.getByText('Keo checked a moment ago').waitFor();
    assert.equal(p.seen.quotes, 1);
    await p.context.close();
  });

  await step('wallet: paused shows its own status and never reads the network', async () => {
    const p = await walletPage({
      quote: () => quote('affordable', '426370'),
      wallet: () => ({ configured: false, paused: true, wallet: null, grant: null }),
    });
    await p.page.getByText('Wallet setup is paused').waitFor();
    await p.comeBack(20 * 60_000);
    assert.equal(p.seen.quotes, 0);
    assert.equal(await p.page.getByRole('button', { name: setUp }).count(), 0);
    await p.context.close();
  });

  await step(
    'wallet: coming back checks again only after the cooldown, and sends nothing',
    async () => {
      const p = await walletPage({
        quote: (n) =>
          n === 1 ? quote('too-expensive', '336856211') : quote('affordable', '426370'),
      });
      await p.shows('too-expensive');
      await p.comeBack(2 * 60_000);
      await p.page.waitForTimeout(150);
      assert.equal(p.seen.quotes, 1, 'too soon');
      await p.comeBack(4 * 60_000);
      await p.shows('affordable');
      assert.equal(p.seen.quotes, 2);
      assert.equal(p.seen.deploys, 0, 'an affordable answer never sets anything up by itself');
      await p.context.close();
    },
  );

  await step(
    'wallet: an old answer is read again on tap, and a higher price stops the setup',
    async () => {
      const p = await walletPage({
        quote: (n) =>
          n === 1 ? quote('affordable', '426370') : quote('too-expensive', '336856211'),
        deploy: (route) => route.abort(),
      });
      await p.shows('affordable');
      await p.page.clock.fastForward(6 * 60_000);
      await p.page.getByRole('button', { name: setUp }).tap();
      await p.shows('too-expensive');
      assert.equal(p.seen.quotes, 2);
      assert.equal(p.seen.deploys, 0);
      await p.context.close();
    },
  );

  await step(
    'wallet: repeated taps send one setup; a refusal is shown and not repeated',
    async () => {
      const p = await walletPage({
        quote: (n) =>
          n === 1 ? quote('affordable', '426370') : quote('too-expensive', '336856211'),
        deploy: async (route) => {
          await new Promise((r) => setTimeout(r, 200));
          return route.fulfill({
            status: 422,
            json: { error: { code: 'POLICY_REJECTED', message: 'The fee is too high right now.' } },
          });
        },
      });
      await p.shows('affordable');
      await p.page.getByRole('button', { name: setUp }).evaluate((b) => {
        for (let i = 0; i < 5; i++) b.click();
      });
      await p.page.getByText('The fee is too high right now.').waitFor();
      await p.shows('too-expensive');
      await p.comeBack(10 * 60_000);
      await p.page.waitForTimeout(150);
      assert.equal(p.seen.deploys, 1);
      await p.context.close();
    },
  );

  await step('wallet: a lost connection during setup is not retried by itself', async () => {
    const p = await walletPage({
      quote: () => quote('affordable', '426370'),
      deploy: (route) => route.abort('internetdisconnected'),
    });
    await p.shows('affordable');
    await p.page.getByRole('button', { name: setUp }).tap();
    await p.page.getByText('The connection dropped before Keo could confirm').waitFor();
    await p.comeBack(10 * 60_000);
    await p.page.evaluate(() => window.dispatchEvent(new globalThis.Event('online')));
    await p.page.waitForTimeout(150);
    assert.equal(p.seen.deploys, 1);
    await p.context.close();
  });

  for (const anchoring of [true, false])
    await step(
      `wallet: a new answer keeps the reader's place on a phone (${anchoring ? 'browser anchoring' : 'without anchoring, as Safari'})`,
      async () => {
        const p = await walletPage(
          {
            quote: (n) =>
              n === 2 ? quote('affordable', '426370') : quote('too-expensive', '336856211'),
          },
          { anchoring },
        );
        await p.shows('too-expensive');
        // Looking at the card: the page must not move, and focus stays on the pressed button.
        await p.card.scrollIntoViewIfNeeded();
        const button = p.card.getByRole('button').first();
        await button.focus();
        const y = await p.page.evaluate(() => window.scrollY);
        await p.comeBack(6 * 60_000);
        await p.shows('affordable');
        assert.equal(await p.page.evaluate(() => window.scrollY), y);
        assert.equal(await button.evaluate((b) => b === document.activeElement), true);
        // Reading below the card: what is on screen stays where it is while the card above grows.
        await p.page.addStyleTag({ content: 'body { padding-bottom: 1200px }' });
        const end = p.page.getByRole('button', { name: 'Sign out' }).first();
        await end.evaluate((b) =>
          window.scrollTo({
            top: b.getBoundingClientRect().top + window.scrollY - 80,
            behavior: 'instant',
          }),
        );
        const above = await p.card.evaluate((c) => c.getBoundingClientRect().bottom <= 0);
        assert.equal(above, true, 'the card is above the screen');
        const height = await p.card.evaluate((c) => c.offsetHeight);
        const top = await end.evaluate((b) => b.getBoundingClientRect().top);
        await p.comeBack(6 * 60_000);
        await p.shows('too-expensive');
        await p.page.waitForTimeout(100);
        assert.notEqual(await p.card.evaluate((c) => c.offsetHeight), height, 'the card grew');
        const moved = (await end.evaluate((b) => b.getBoundingClientRect().top)) - top;
        assert.ok(Math.abs(moved) <= 1, `moved ${moved}px`);
        await p.context.close();
      },
    );

  await step(
    'a member without a wallet is told what is missing instead of a pay button',
    async () => {
      const p = await paymentPage({ walletReady: false });
      await p.page.goto(`/c/${c.fixed.code}`);
      await p.page.getByText('Paying needs your test wallet').waitFor();
      assert.equal(await p.page.getByRole('button', { name: 'Review payment' }).count(), 0);
      await p.context.close();
    },
  );

  // ---- Steps that need a wallet. Real rows and real server answers unless a step says otherwise.
  const phone = { viewport: { width: 375, height: 812 } };
  /** Opens a page and counts passkey prompts, which none of these states may cause. */
  const visit = async (who, path, before) => {
    const context = await open(who, phone);
    const page = await context.newPage();
    await page.addInitScript(() => {
      globalThis.passkeyPrompts = 0;
      globalThis.navigator.credentials.get = async () => {
        globalThis.passkeyPrompts++;
        throw new globalThis.DOMException('Cancelled', 'NotAllowedError');
      };
    });
    await before?.(page);
    await settle(page, path);
    const button = (name) => page.getByRole('button', { name });
    const prompts = () => page.evaluate(() => globalThis.passkeyPrompts);
    return { context, page, button, prompts };
  };
  const toWallet = async (page, title) => {
    await page
      .locator('.k-notice', { hasText: title })
      .getByRole('link', { name: 'Go to your test wallet' })
      .click();
    await page.waitForURL('**/profile');
  };
  const tooDear = {
    status: 422,
    json: {
      error: {
        code: 'POLICY_REJECTED',
        message:
          'The test network fee is higher than Keo can cover right now. Nothing was sent. Please try again later.',
      },
    },
  };

  await step(
    'invitation: an organizer without a wallet is told what comes next and can still invite',
    async () => {
      const p = await visit('organizerNoWallet', `/collections/${c.toInvite.id}`);
      await p.page.getByText('You can invite the recipient now').waitFor();
      await p.page.getByText('Set up your own test wallet before they accept.').waitFor();
      await p.button('Invite the recipient').click();
      await p.page.getByText('Send it only to the person who will receive the money').waitFor();
      await p.button('Create a new invitation link').waitFor();
      await p.page.getByText('You can invite the recipient now').waitFor();
      await toWallet(p.page, 'You can invite the recipient now');
      await p.context.close();
    },
  );

  await step('invitation: an organizer with a wallet sees no wallet message', async () => {
    const p = await visit('organizer', `/collections/${c.accepting.id}`);
    await p.page.getByText('The recipient has joined and now needs to accept').waitFor();
    assert.equal(await p.page.getByText('You can invite the recipient now').count(), 0);
    await p.context.close();
  });

  await step('acceptance: a recipient without a wallet is not offered an approval', async () => {
    const p = await visit('recipientNoWallet', `/collections/${c.accepting.id}`);
    await p.page.getByText('Accepting needs your test wallet').waitFor();
    await p.page.getByText('Your place as the recipient is kept').waitFor();
    assert.equal(await p.button('Review and accept').count(), 0);
    assert.equal(await p.page.getByText('wallet is not ready').count(), 0);
    await toWallet(p.page, 'Accepting needs your test wallet');
    await p.context.close();
  });

  await step('acceptance: the recipient waits when the organizer has no wallet', async () => {
    const p = await visit('waitingRecipient', `/collections/${c.waiting.id}`);
    await p.page.getByText(/The organizer.s wallet is not ready/).waitFor();
    assert.equal(await p.page.getByText('Accepting needs your test wallet').count(), 0);
    assert.equal(await p.button('Review and accept').count(), 0);
    await p.context.close();
  });

  await step(
    'acceptance: with both wallets, a fee refusal is shown and no passkey is asked for',
    async () => {
      let posts = 0;
      const p = await visit('waitingRecipient', `/collections/${c.waiting.id}`, (page) =>
        page.route(`**/api/collections/${c.waiting.id}/chain`, async (route) => {
          if (route.request().method() !== 'GET') {
            posts++;
            return route.fulfill(tooDear);
          }
          const json = await (await route.fetch()).json();
          return route.fulfill({
            json: { ...json, wallets: { organizer: true, recipient: true } },
          });
        }),
      );
      await p.button('Review and accept').click();
      await p.page.getByText('The test network fee is higher').first().waitFor();
      await p.page.waitForTimeout(150);
      assert.equal(await p.prompts(), 0);
      assert.equal(posts, 1, 'the refusal is not retried by itself');
      await p.context.close();
    },
  );

  await step('payout: a member without a wallet is told why sending is not offered', async () => {
    const p = await visit('recipientNoWallet', `/c/${c.flexible.code}`);
    await p.page.getByText('Sending needs your test wallet').waitFor();
    await p.page.getByText('The money stays safely in the collection').waitFor();
    assert.equal(await p.button(/Review payout/).count(), 0);
    await toWallet(p.page, 'Sending needs your test wallet');
    await p.context.close();
  });

  await step(
    'payout: with a wallet, a fee refusal is shown and no passkey is asked for',
    async () => {
      const actions = [];
      const p = await visit('member', `/c/${c.flexible.code}`, (page) =>
        page.route(`**/api/collections/${c.flexible.id}/contributions`, async (route) => {
          if (route.request().method() === 'GET') return route.continue();
          actions.push(route.request().postDataJSON().action);
          return route.fulfill(tooDear);
        }),
      );
      assert.equal(await p.page.getByText('Sending needs your test wallet').count(), 0);
      await p.button(/Review payout/).click();
      await p.page.getByText('The test network fee is higher').first().waitFor();
      await p.button(/Review payout/).waitFor();
      assert.equal(await p.prompts(), 0);
      assert.deepEqual(actions, ['release-prepare']);
      await p.context.close();
    },
  );

  await step(
    'payment: a fee refusal at the review is shown and no passkey is asked for',
    async () => {
      const p = await paymentPage({ prepare: (route) => route.fulfill(tooDear) });
      await p.page.goto(`/c/${c.fixed.code}`);
      await p.page.getByRole('button', { name: 'Review payment' }).click();
      await p.page.getByText('The test network fee is higher').first().waitFor();
      assert.equal(await p.page.getByRole('button', { name: 'Approve with passkey' }).count(), 0);
      assert.deepEqual(
        p.log.map((b) => b.action),
        ['prepare'],
      );
      await p.context.close();
    },
  );

  await step('across the closing date: the open pages stop offering what has ended', async () => {
    const left = c.closing.closesAt * 1000 - Date.now();
    if (left > 0) await openAcross.waitForTimeout(left);
    // Nobody touches the organizer's page and no money moved: it follows by itself.
    await openAcross.getByText('Nobody joined before this collection closed.').waitFor();
    for (const name of ['Share link', 'Pause contributions'])
      assert.equal(await openAcross.getByRole('button', { name }).count(), 0, name);
    await openAcross.getByText('Closed', { exact: true }).first().waitFor();
    assert.equal(await openAcross.getByText('Share the contribution link to start').count(), 0);
    assert.deepEqual(await openAcross.evaluate(inspect), []);
    await shot(openAcross, 'closed-while-open');
    await joinAcross.getByRole('button', { name: 'Join this collection' }).click();
    await joinAcross.getByText('you were not added. Nothing was paid.').waitFor();
    assert.equal(await joinAcross.getByRole('button', { name: 'Join this collection' }).count(), 0);
    await shot(joinAcross, 'closed-while-joining');
    await beforeClosing.close();
    await visitorAcross.close();
  });
});
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
