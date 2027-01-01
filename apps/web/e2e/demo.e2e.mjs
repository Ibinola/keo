// The judge journey, end to end, through the real `npm run demo` command on a phone-sized screen.
//
// Fake credentials are planted in the shell and must be ignored. The browser refuses every request
// that leaves this computer, so the run also shows that the pages work offline. All collections,
// payments and payouts here are SIMULATED: this proves the demo, never a Stellar transaction.
//
// Usage: npm run test:demo   (needs Google Chrome; KEO_DEMO_TEST_PORT overrides 3349;
//        KEO_DEMO_SHOTS=<folder> saves a picture of each stage)
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { withDemo } from './demo-process.mjs';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');
const PORT = Number(process.env.KEO_DEMO_TEST_PORT ?? 3349);
const BASE = `http://localhost:${PORT}`;
const LOCAL = resolve(ROOT, '.local');
/** What this port's demo runs have left in .local. */
const leftovers = () =>
  existsSync(LOCAL) ? readdirSync(LOCAL).filter((f) => f.startsWith(`demo-${PORT}`)) : [];
const SHOTS = process.env.KEO_DEMO_SHOTS;
const RECORDS = JSON.parse(readFileSync(resolve(ROOT, 'evidence/replay/verified.json'), 'utf8'));
let passes = 0;
let failures = 0;
let stopped = false;

async function step(name, fn) {
  if (stopped) return;
  try {
    await fn();
    passes++;
    console.log(`ok - ${name}`);
  } catch (e) {
    failures++;
    stopped = true; // each stage builds on the one before
    console.log(`not ok - ${name}\n  ${String(e?.message ?? e).slice(0, 1500)}`);
  }
}

/** The folder the running demo says it uses. */
const database = (demo) => /\.local\/(demo-\d+-[0-9a-f]+)/.exec(demo.output)?.[1] ?? 'none';

const before = leftovers();
const planted = {
  FEE_SPONSOR_SECRET: 'planted-sponsor',
  TEST_FUNDS_TREASURY_SECRET: 'planted-treasury',
  KEO_ENVELOPE_KEY: 'planted-envelope',
  DATABASE_URL: 'postgres://planted:planted@127.0.0.1:1/planted',
  KEO_APP_ENV: 'hosted',
  KEO_BETA: 'on',
  KEO_INDEXER: 'on',
};

/** Everything that needs a browser. The server is stopped by `withDemo`, whatever happens here. */
async function journey(demo) {
  const browser = await chromium.launch({ channel: 'chrome' });
  const blocked = [];
  const errors = [];
  try {
    const context = await browser.newContext({
      baseURL: BASE,
      viewport: { width: 375, height: 812 },
      reducedMotion: 'reduce',
    });
    await context.route(
      (url) => url.origin !== BASE,
      (route) => {
        blocked.push(route.request().url());
        return route.abort();
      },
    );
    context.setDefaultTimeout(8_000);
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    let shots = 0;
    let changed = ''; // the collection whose organizer changed their mind
    /** Amounts a line break cuts in two, such as "98,765,432." above "50". */
    const splitAmounts = () =>
      page.evaluate(() => {
        const split = [];
        const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        while (texts.nextNode()) {
          const text = texts.currentNode;
          if (!text.parentElement.offsetParent) continue;
          for (const m of text.data.matchAll(/\d{1,3}(?:,\d{3})+(?:\.\d+)?/g)) {
            const range = document.createRange();
            range.setStart(text, m.index);
            range.setEnd(text, m.index + m[0].length);
            const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top)));
            if (lines.size > 1) split.push(m[0]);
          }
        }
        return split;
      });
    const shot = async (name) => {
      for (const width of [320, 375]) {
        await page.setViewportSize({ width, height: 812 });
        const over = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        assert.ok(over <= 0, `${name} scrolls sideways at ${width} by ${over}`);
        assert.deepEqual(await splitAmounts(), [], `${name} splits an amount at ${width}`);
      }
      // The filled button is the one next step, so a screen never has two (D83). Judged by colour,
      // so the guide's switch to the next person counts too.
      const filled = await page.evaluate(() => {
        const probe = document.body.appendChild(document.createElement('i'));
        probe.style.background = 'var(--color-brand)';
        const brand = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return [...document.querySelectorAll('main a, main button, .k-practice__action')]
          .filter((e) => e.checkVisibility())
          .filter(
            (e) =>
              e.matches('.k-btn--primary') ||
              getComputedStyle(e).backgroundColor === brand ||
              (e.matches('.k-practice__action') &&
                getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)'),
          )
          .map((e) => e.innerText.replace(/\s+/g, ' ').trim());
      });
      assert.ok(filled.length <= 1, `${name} has two main buttons: ${filled.join(', ')}`);
      if (SHOTS)
        await page.screenshot({
          path: resolve(SHOTS, `${String(++shots).padStart(2, '0')}-${name}.png`),
          fullPage: true,
        });
      return filled;
    };
    const guide = page.getByRole('complementary', { name: 'Practice run' });
    const button = (name) => page.getByRole('button', { name });
    const previewOnly = async (label) => {
      await page.getByText(label, { exact: true }).click();
      await page.locator('main .k-wa').waitFor();
      assert.equal(await page.locator('a[href*="wa.me"]').count(), 0);
      assert.equal(await button(/^Share (invitation|collection)$/).count(), 0);
      await page.getByText(label, { exact: true }).click();
    };
    const cloth = page.locator('.k-loom');
    const strips = cloth.locator('[data-pattern]');
    let folded;
    const options = guide.getByRole('button', { name: /Practice options/ });
    const people = guide.getByRole('navigation', { name: 'Switch person' });
    const be = async (who) => {
      await options.click();
      await people.getByText(who, { exact: true }).click();
    };
    /** How many people the open page says have contributed: a count of its own (D78). */
    const contributed = (n) =>
      page
        .locator('.k-summary__row', { hasText: 'People who contributed' })
        .getByText(String(n), { exact: true })
        .waitFor();

    await step('the demo ignores planted credentials and reports a local setup', async () => {
      const health = await (await fetch(`${BASE}/api/health`)).json();
      assert.equal(health.environment, 'local');
      assert.equal(health.database, 'local');
      assert.ok(!demo.output.includes('planted'));
      assert.ok(!before.includes(database(demo)), 'a database of its own');
      assert.ok(existsSync(resolve(LOCAL, database(demo), 'PG_VERSION')), 'which the app uses');
    });

    await step('start page: one main button on the first screen, then evidence', async () => {
      await page.goto('/start');
      assert.deepEqual(await page.locator('main h2').allTextContents(), [
        'The same steps on the real test network',
        'More to look at',
      ]);
      assert.equal(await guide.count(), 0);
      await page.evaluate(() => (document.documentElement.style.fontSize = '32px'));
      for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 812 });
        assert.ok(
          await page.locator('.k-start').evaluate((el) => el.scrollWidth <= el.clientWidth),
        );
        for (const role of await page.locator('.k-start__cast li').all()) {
          assert.ok(
            await role.evaluate(
              (row) =>
                row.lastElementChild.getBoundingClientRect().top >=
                row.firstElementChild.getBoundingClientRect().bottom,
            ),
            'role and description stack at 200% text',
          );
        }
      }
      await page.evaluate(() => document.documentElement.style.removeProperty('font-size'));
      await shot('start');
      const main = page.locator('main .k-btn--primary');
      assert.deepEqual(await main.allTextContents(), ['Start with the birthday']);
      const box = await main.boundingBox();
      assert.ok(box.y + box.height < 812, 'no scrolling to find it');
    });

    await step('a blank collection can be set up and customised', async () => {
      await page.getByRole('link', { name: 'Use an empty form' }).click();
      await guide.getByText('You are Dorcas, the organizer.').waitFor();
      // The app around the page names the same made-up person (D80).
      await page.getByRole('banner').getByText('Demo account').waitFor();
      assert.equal(await page.getByText(/not signed in/i).count(), 0);
      await page.locator('[name="title"]').fill('Class of 2010 reunion');
      await page.getByRole('heading', { name: 'What are you collecting for?' }).waitFor();
      await button(/^Medical support$/).click();
      assert.match(await page.locator('.k-cover-note').innerText(), /Plain/);
      assert.equal(await button(/Use the Medical/).count(), 0);
      await button(/^Birthday$/).click();
      assert.match(await page.locator('.k-cover-note').innerText(), /Plain/);
      await button('Use the Birthday picture').click();
      assert.match(await page.locator('.k-cover-note [role=status]').innerText(), /Birthday/);
      await shot('create');
      await page.goto('/start');
    });

    await step('the example opens on the review and can still be changed', async () => {
      await button('Start with the birthday').click();
      await page.waitForURL(/\/create\?draft=/);
      await page.getByText('Amaka’s 60th birthday').first().waitFor();
      await shot('review');
      const cover = await page.locator('.k-lastlook .k-art').boundingBox();
      assert.ok(cover && cover.height > 0 && cover.height < 64, 'compact review cover');
      await button(/^Change collection$/i).click();
      await page.waitForURL(/step=1/);
      await page.locator('[name="title"]').fill('Judge’s own party');
      await button('Continue').click();
      await page.waitForURL(/step=2/);
      await button(/^₦5,000$/).click();
      assert.equal(await page.locator('[name=amount]').inputValue(), '5000');
      await button(/^₦2,000$/).click();
      await page.getByText(/Keo counts this as 1.25 test USDC/).waitFor();
      await shot('setup-amount');
      await button('Continue').click();
      await page.waitForURL(/step=3/);
      await shot('setup-recipient');
      await button('Continue').click();
      await page.waitForURL(/step=4/);
      await page.getByRole('checkbox').check();
      await page.locator('form button[type="submit"]').click();
      await page.waitForURL(/\/collections\//);
      await guide.getByText('Next, Amaka reads the terms and accepts.').waitFor();
      await previewOnly('Preview invitation');
      const organizer = page.url();
      const invite = await guide
        .getByRole('link', { name: 'Switch to Amaka' })
        .getAttribute('href');
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.goto('/start');
      await page.getByText('Judge’s own party', { exact: true }).waitFor();
      const resume = page.getByRole('link', { name: 'Continue', exact: true });
      assert.equal(await resume.getAttribute('href'), invite);
      assert.equal(await page.locator('.k-start__cast').count(), 0);
      // Even on a slow first paint the dark label must never animate off a green surface.
      const birthday = button('Start with the birthday');
      assert.ok(await birthday.isVisible());
      assert.ok(
        await birthday.evaluate((el) => {
          const style = getComputedStyle(el);
          const probe = document.createElement('span');
          probe.style.cssText = 'color:var(--color-text);background:var(--color-surface)';
          el.after(probe);
          const expected = getComputedStyle(probe);
          const matches =
            style.color === expected.color &&
            style.backgroundColor === expected.backgroundColor &&
            !/all|background/.test(style.transitionProperty);
          probe.remove();
          return matches;
        }),
        'saved birthday button switches to dark on light immediately',
      );
      assert.deepEqual(await shot('saved-run'), ['Continue']);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(organizer);
      await guide.getByText('Next, Amaka reads the terms and accepts.').waitFor();
      assert.deepEqual(await shot('invited'), ['Switch to Amaka']);
      await guide.getByText(/Practice step 2 of 5, Accept/).waitFor();
      assert.ok(
        await guide.evaluate((el) =>
          Boolean(
            el.compareDocumentPosition(document.querySelector('main')) &
            window.Node.DOCUMENT_POSITION_FOLLOWING,
          ),
        ),
      );
      assert.equal(await options.getAttribute('aria-expanded'), 'false');
      await options.press('Enter');
      await people.getByRole('link', { name: 'Dorcas Organizer' }).waitFor();
      assert.equal(await options.getAttribute('aria-expanded'), 'true');
      assert.match(await people.locator('[aria-current="page"]').innerText(), /Dorcas/);
      await people.getByRole('link', { name: 'Amaka Recipient' }).press('Escape');
      assert.ok(await options.evaluate((el) => document.activeElement === el));
      assert.equal(await people.count(), 0);
    });

    await step('the recipient reads the terms and accepts', async () => {
      await guide.getByRole('link', { name: 'Switch to Amaka' }).click();
      await page.waitForURL(/\/invite\//);
      await page
        .getByRole('heading', { level: 1, name: 'Dorcas would like you to receive this money' })
        .waitFor();
      await page.getByText('Judge’s own party', { exact: true }).waitFor();
      const digits = page.locator('.k-j-code');
      const accept = button('I am Amaka, and I accept');
      await shot('recipient');
      await button(/^Decline$/).click();
      await button('Yes, decline').waitFor();
      assert.equal(await accept.count(), 0);
      await button('Go back').click();
      await accept.click();
      await page.getByRole('heading', { name: 'Your acceptance is being confirmed' }).waitFor();
      assert.equal(await digits.count(), 0);
      await button('Simulate it not going through').click();
      await page.getByText(/Your acceptance did not go through/).waitFor();
      await accept.click();
      await button('Simulate the network confirming').click();
      await page.getByRole('heading', { name: 'You have accepted' }).waitFor();
      const grouped = await digits.innerText();
      assert.match(grouped, /^\d{3} \d{3}$/);
      assert.equal(
        await digits.getAttribute('aria-label'),
        'Check code ' + grouped.replace(' ', '').split('').join(' '),
      );
      await page.locator('.k-loom-line--loose span').waitFor();
      await shot('recipient-code');
      await button('Take back my acceptance').click();
      await page.getByText(/you’ll need a new invitation/).waitFor();
      await button('Keep it').click();
      await button('Take back my acceptance').click();
      await button('Take it back').click();
      await page.getByRole('heading', { name: 'Taking back your acceptance' }).waitFor();
      assert.equal(await digits.count(), 0);
      await button('Simulate it not going through').click();
      await page.getByText(/Your acceptance still stands/).waitFor();
      assert.equal(await digits.innerText(), grouped);
    });

    await step('the organizer confirms the check code and opens the collection', async () => {
      const code = (await page.locator('.k-j-code').textContent()).replace(/\D/g, '');
      await page.getByRole('link', { name: 'Continue as Dorcas', exact: true }).click();
      const field = page.getByRole('textbox', { name: 'Check code' });
      const wrong = code === '123456' ? '123457' : '123456';
      const mismatch = page.getByText(/That code does not match/);
      await field.fill(code + '7');
      await page.getByText('Enter six digits. Spaces are fine.').waitFor();
      assert.ok(await button('Confirm code').isDisabled());
      await field.fill(wrong);
      await button('Confirm code').click();
      await mismatch.waitFor();
      await field.fill(code);
      await mismatch.waitFor({ state: 'hidden' });
      await field.fill(wrong);
      await button('Confirm code').click();
      await mismatch.waitFor();
      // The demo can fetch the code, as a phone call would; it is the one Amaka's screen shows.
      await button('Get the code from Amaka').click();
      await mismatch.waitFor({ state: 'hidden' });
      assert.equal((await field.inputValue()).replace(/\D/g, ''), code);
      await field.fill(code.slice(0, 3) + ' ' + code.slice(3));
      assert.equal(await field.inputValue(), code);
      await button('Confirm code').click();
      await button('Open the collection').click();
      await page.locator('.k-practice-total').getByText('No contributions yet.').waitFor();
      await guide.getByText('Next, a contributor pays into the collection.').waitFor();
      await page.getByRole('link', { name: 'Share the link' }).click();
      await page.getByRole('heading', { name: 'Share it with the group' }).waitFor();
      await page.reload();
      const preview = page.getByRole('region', { name: 'Group message' });
      await preview.waitFor();
      assert.equal(await page.locator('a[href*="wa.me"]').count(), 0);
      assert.equal(await preview.locator('.k-art').count(), 1);
      const text = await preview.locator('strong, span').allTextContents();
      const title = text.shift();
      assert.equal(title, 'Judge’s own party');
      const message = [`*${title}*`, ...text].join('\n');
      assert.match(message, /for Amaka/);
      assert.match(message, /at least ₦2,000/);
      assert.match(message, /Closes .+/);
      assert.ok(message.includes(BASE + '/c/new-' + new URL(page.url()).pathname.split('/').pop()));
      assert.match(message, /only in this browser/);
      assert.ok(!message.includes('/invite/'));
      await shot('group-message');
      await page.evaluate(() => {
        Object.defineProperty(window.navigator, 'clipboard', {
          configurable: true,
          value: {
            writeText: async (value) => {
              window.copiedMessage = value;
            },
          },
        });
      });
      await button('Copy the message').click();
      await button('Copied').waitFor();
      await page.getByRole('status').filter({ hasText: 'Message copied.' }).waitFor();
      assert.equal(await page.evaluate(() => window.copiedMessage), message);
      await page.reload();
      await preview.waitFor();
      await page.evaluate(() => {
        Object.defineProperty(window.navigator, 'clipboard', {
          configurable: true,
          value: undefined,
        });
        document.execCommand = () => false;
      });
      await button('Copy the message').click();
      const manual = page.getByRole('textbox', { name: /Copying was blocked/ });
      await manual.waitFor();
      assert.equal(await manual.inputValue(), message);
      assert.ok(
        await manual.evaluate(
          (el) => document.activeElement === el && el.selectionEnd === el.value.length,
        ),
      );
      // Restore the browser's native clipboard and selection APIs before continuing.
      await page.reload();
      await page.getByRole('link', { name: 'Done', exact: true }).click();
      await page.locator('.k-practice-total').waitFor();
      assert.deepEqual(await shot('open'), ['Switch to Contributor']);
    });

    await step('a contributor joins and pays, and the balance rises', async () => {
      await page.getByRole('link', { name: 'Try contributing' }).click();
      await page.waitForURL(/\/c\/new-/);
      await page.getByRole('link', { name: 'Contribute', exact: true }).waitFor();
      assert.equal(await cloth.count(), 0);
      await page.getByRole('link', { name: 'Contribute', exact: true }).click();
      await page.waitForURL(/\/pay/);
      await page.getByRole('heading', { name: 'What is your name?' }).waitFor();
      await shot('contributor-name');
      await page.getByLabel(/name/i).fill('Kemi');
      await page.locator('form button[type="submit"]').click();
      await shot('pay');
      const amount = page.getByLabel('Amount in NGN');
      await button('Pay the minimum').click();
      assert.equal(await amount.inputValue(), '2000');
      await page.getByLabel('Currency', { exact: true }).selectOption('USD');
      assert.equal(await page.getByLabel('Amount in USD').inputValue(), '1.25');
      await page.getByLabel('Currency', { exact: true }).selectOption('NGN');
      await amount.fill('1000');
      await amount.press('Enter');
      await page.getByText(/The minimum is 1.25 test USDC/).waitFor();
      await button('₦5,000').click();
      assert.equal(await amount.inputValue(), '5000');
      await amount.press('Enter'); // the Go key on a phone keyboard
      await page.getByRole('heading', { name: 'Check before you pay' }).waitFor();
      await button('Change amount').click();
      assert.equal(await amount.inputValue(), '5000');
      await button('Review').click();
      await page.locator('select[name=outcome]').selectOption('uncertain');
      await button('Confirm contribution').click();
      await page.getByRole('heading', { name: 'There is no final answer yet' }).waitFor();
      await button('Check again').click();
      await page.getByText(/Still checking/).waitFor();
      assert.equal(await button('Try again').count(), 0);
      assert.equal(await cloth.count(), 0);
      await button('Simulate it failing').click();
      await button('Try again').click();
      assert.equal(await page.locator('select[name=outcome]').inputValue(), 'confirm');
      await button('Confirm contribution').click();
      await page.getByRole('heading', { name: 'Thank you, Kemi.' }).waitFor();
      const receipt = page.getByRole('link', { name: /receipt/i }).first();
      await receipt.waitFor();
      await page.getByText(/about ₦5,000\) for Amaka is confirmed\./).waitFor();
      await button('Contribute again').waitFor();
      assert.equal(await strips.count(), 1);
      assert.equal(await strips.first().getAttribute('data-pattern'), 'own');
      assert.deepEqual(await shot('paid'), ['Switch to Dorcas']);
      const payoutLink = page.getByRole('link', { name: 'Continue as Dorcas to pay out' });
      assert.equal(
        await payoutLink.getAttribute('href'),
        await guide.getByRole('link', { name: 'Switch to Dorcas' }).getAttribute('href'),
      );
      await receipt.click();
      await page.waitForURL(/\/receipt\//);
      await guide.getByText('Next, Dorcas sends the money to Amaka.').waitFor();
      const slip = page.locator('.k-give-receipt section');
      await slip.getByText('About ₦5,000', { exact: true }).waitFor();
      await slip.getByText('3.125 test USDC', { exact: true }).waitFor();
      await slip.getByText(/No real payment was made/).waitFor();
      await shot('receipt');
      const printLogo = slip.locator(':scope > svg');
      assert.equal(await printLogo.isVisible(), false);
      await page.emulateMedia({ media: 'print' });
      assert.equal(await printLogo.isVisible(), true);
      assert.equal(await guide.isVisible(), false);
      assert.equal(await button('Copy receipt').isVisible(), false);
      assert.equal(await slip.isVisible(), true);
      await page.emulateMedia({ media: 'screen' });
      await page.goto(new URL(page.url()).pathname.split('/receipt/')[0]);
      await page.getByRole('link', { name: 'Contribute again', exact: true }).click();
      await page.getByRole('heading', { name: 'How much more would you like to give?' }).waitFor();
      assert.equal(await amount.inputValue(), '');
      await be('Dorcas');
      await contributed(1);
      await page.getByText('Kemi').waitFor();
    });

    const payout = page.getByRole('dialog');
    const confirmPayout = payout.getByRole('button', { name: /^Send ₦/ });
    const donePayout = payout.getByRole('button', { name: 'Done', exact: true });
    await step('friends pay, then the organizer sends the whole balance', async () => {
      await button('Let Tunde pay').click();
      await contributed(2);
      await button('Let Amina pay').click();
      await contributed(3);
      assert.equal(await strips.count(), 3);
      const heights = await strips.evaluateAll((rows) =>
        rows.map((row) => row.getBoundingClientRect().height),
      );
      assert.ok(Math.min(...heights) > 0 && Math.max(...heights) - Math.min(...heights) < 1);
      assert.equal(await cloth.locator('[data-pattern=own]').count(), 0);
      await page.getByText('All of it is waiting for Amaka. Nothing has been sent yet.').waitFor();
      const terms = page
        .locator('details')
        .filter({ has: page.getByText('What was agreed', { exact: true }) });
      assert.equal(await terms.getAttribute('open'), null);
      await terms.locator('summary').first().click();
      await terms.getByText('Collection terms', { exact: true }).waitFor();
      await terms.locator('summary').first().click();
      await shot('balance');
      await page.setViewportSize({ width: 390, height: 812 });
      await page.evaluate(() => (document.documentElement.style.fontSize = '32px'));
      const amounts = page.locator('.k-person__money strong');
      assert.ok((await amounts.count()) >= 3);
      const wrapped = await amounts.evaluateAll((items) =>
        items
          .filter((item) => item.offsetHeight > parseFloat(getComputedStyle(item).lineHeight) + 1)
          .map((item) => item.textContent),
      );
      assert.deepEqual(wrapped, [], 'contributor amounts at 200% text');
      assert.ok(
        await page
          .locator('.k-person')
          .evaluateAll((rows) => rows.every((row) => row.scrollWidth <= row.clientWidth)),
        'contributor rows and badges fit at 200% text',
      );
      await page.evaluate(() => document.documentElement.style.removeProperty('font-size'));
      await page.setViewportSize({ width: 375, height: 812 });
      // The organizer's own payment page keeps the guide too, so nobody loses the way back.
      await page.getByRole('link', { name: 'Make my contribution' }).click();
      await page.waitForURL(/\/contribute$/);
      await guide.getByText('You are Dorcas, the organizer.').waitFor();
      await shot('organizer-pays');
      await be('Dorcas');
      await be('Amaka');
      await page.getByText('Only Dorcas can send the first payout for now').waitFor();
      assert.equal(await button(/^Send ₦/).count(), 0, 'the recipient cannot send yet');
      await be('Dorcas');
      await button(/^Send ₦.* to Amaka$/).click();
      await payout.getByRole('heading', { name: 'Send this to Amaka?' }).waitFor();
      await payout.getByText(/After this first payout/).waitFor();
      await payout.getByText('Everything that is waiting').waitFor();
      const exact = await payout
        .locator('dd')
        .last()
        .evaluate((el) => el.firstChild.textContent);
      assert.match(exact, /test USDC/);
      await page.setViewportSize({ width: 320, height: 740 });
      await page.evaluate(() => (document.documentElement.style.fontSize = '32px'));
      assert.ok(
        await payout.evaluate((el) => el.scrollWidth <= el.clientWidth),
        'payout fits at 200%',
      );
      await page.evaluate(() => document.documentElement.style.removeProperty('font-size'));
      await page.setViewportSize({ width: 375, height: 812 });
      await payout.getByRole('button', { name: 'Not now' }).click();
      await button(/^Send ₦.* to Amaka$/).click();
      await confirmPayout.click();
      await payout.getByRole('heading', { name: /was sent to Amaka/ }).waitFor();
      await payout.getByText(exact, { exact: true }).waitFor();
      await payout.locator('.k-loom-gift').waitFor();
      await donePayout.click();
      await guide.getByText('You finished.').waitFor();
      await guide.getByText('Practice complete').waitFor();
      for (const [name, to] of [
        ['See one collection as four different people', '/demo'],
        ['See the transactions recorded on Testnet', '/evidence'],
      ])
        assert.equal(await guide.getByRole('link', { name }).getAttribute('href'), to);
      await shot('paid-out');
      await cloth.locator('.k-loom-gift').waitFor();
      folded = await cloth.innerHTML();
    });

    await step('late money: a contributor can send it, still only to the recipient', async () => {
      await button(/^Let \w+ pay$/).click();
      await guide.getByText('Late money arrived.').waitFor();
      await be('Contributor');
      // Both roles can send late funds. Wait for the contributor view before checking privacy.
      await page.getByText('Welcome back, Kemi', { exact: true }).waitFor();
      await button(/^Send ₦.* to Amaka$/).waitFor();
      assert.deepEqual(await page.locator('.k-practice-balances dt').allTextContents(), [
        'Sent to Amaka',
        'Waiting for Amaka',
      ]);
      assert.equal(await page.locator('.k-person').count(), 0);
      await shot('late-money');
      assert.equal(await cloth.innerHTML(), folded);
      await button(/^Send ₦.* to Amaka$/).click();
      await payout.getByText(/You pay nothing/).waitFor();
      assert.equal(await payout.getByText(/After this first payout/).count(), 0);
      await confirmPayout.click();
      await payout.getByRole('heading', { name: /was sent to Amaka/ }).waitFor();
      await donePayout.click();
      await page.getByText('Payouts (2)', { exact: true }).click();
      await page.getByText(/Sent by a contributor/).waitFor();
      await be('Amaka');
      await page.getByText('2 (simulated)').waitFor();
      assert.equal(await page.locator('h1 + .k-badge').innerText(), 'Open');
      await shot('recipient-paid');
      assert.equal(await cloth.innerHTML(), folded);
    });

    await step('no simulated screen shows a transaction hash or explorer link', async () => {
      const hash = /\b[0-9a-f]{64}\b/;
      // Client navigation can leave the previous page network-idle while the next view loads.
      for (const [who, identity] of [
        ['Dorcas', 'You are Dorcas, the organizer.'],
        ['Amaka', 'You are Amaka, the recipient.'],
        ['Contributor', 'You are a contributor with the link.'],
      ]) {
        await be(who);
        await guide.getByText(identity, { exact: true }).waitFor();
        await page.locator('main .k-loom-gift').waitFor();
        const html = await page.locator('main').innerHTML();
        assert.ok(!html.includes('stellar.expert'), `${who}: explorer link`);
        for (const r of RECORDS) assert.ok(!html.includes(r.hash), `${who}: recorded hash`);
        if (who !== 'Dorcas') assert.ok(!hash.test(html), `${who}: a hash`);
      }
    });

    await step(
      'closing stops guided payments but preserves receipts and direct late transfers',
      async () => {
        await be('Dorcas');
        await button('Skip to after the closing date').click();
        const late = button(/^Let .* send money late$/);
        await late.waitFor();
        const organizer = new URL(page.url()).pathname;
        assert.equal(await page.getByRole('link', { name: 'Share the link' }).count(), 0);
        await page.goto(organizer + '?share=group');
        await page.getByText(/This collection is closed. No new contributions/).waitFor();
        assert.equal(await button('Copy the message').count(), 0);
        await page.getByRole('link', { name: 'Done', exact: true }).click();
        await page.locator('.k-practice-total').waitFor();
        assert.equal(
          await page.getByRole('link', { name: /Make my contribution|Try contributing/ }).count(),
          0,
        );
        await be('Contributor');
        await page.getByText('This collection is closed', { exact: true }).waitFor();
        const landing = new URL(page.url()).pathname;
        assert.equal(await page.getByRole('link', { name: /^Contribute( again)?$/ }).count(), 0);
        await page.getByRole('link', { name: 'Receipt', exact: true }).first().waitFor();
        // A fresh tab shares the collection but has no saved payment result.
        const direct = await context.newPage();
        for (const path of [organizer + '/contribute', landing + '/pay']) {
          await direct.goto(path);
          await direct.getByRole('heading', { name: 'This collection is closed' }).waitFor();
          assert.equal(
            await direct
              .getByRole('button', {
                name: /^(Continue|Review|Confirm contribution|Contribute again)$/,
              })
              .count(),
            0,
          );
        }
        await direct.close();
        await page.goto(organizer);
        await late.click();
        await button(/^Send ₦.* to Amaka$/).waitFor();
        await be('Amaka');
        await guide.getByText('You are Amaka, the recipient.').waitFor();
        assert.equal(await page.locator('h1 + .k-badge').innerText(), 'Closed');
        await button(/^Send ₦.* to you$/).click();
        await payout.getByRole('heading', { name: 'Send this to your account?' }).waitFor();
        await page.keyboard.press('Escape');
        await payout.waitFor({ state: 'hidden' });
        await button(/^Send ₦.* to you$/).waitFor();
        await be('Dorcas');
      },
    );

    await step('practice money appears on Home and Activity after reload', async () => {
      const dashboard = await context.newPage();
      try {
        await dashboard.goto('/home');
        await dashboard.locator('.k-ccard--feature .k-ccard__progress').waitFor();
        // The earlier review was dismissed. Claim the late balance as the recipient.
        await be('Amaka');
        await button(/^Send ₦.* to you$/).click();
        await confirmPayout.click();
        await donePayout.click();
        await be('Dorcas');
        await dashboard.goto('/activity');
        const log = dashboard.locator('.k-log');
        await log.getByText('Kemi contributed', { exact: true }).first().waitFor();
        await log.getByText('You sent the money to Amaka', { exact: true }).first().waitFor();
        await log.getByText('Amaka claimed the payout', { exact: true }).first().waitFor();
        await dashboard.reload();
        await log.getByText('You opened the collection').first().waitFor();
      } finally {
        await dashboard.close();
      }
    });

    await step('nothing reached the server: no account, collection or payment there', async () => {
      const session = await (await context.request.get('/api/auth/session')).json();
      assert.ok(!session.account, 'still signed out');
      const wallet = await context.request.get('/api/wallet');
      assert.equal(wallet.status(), 401);
    });

    await step('start over clears the run', async () => {
      await options.click();
      await guide.getByRole('button', { name: 'Start over' }).click();
      await button('Keep it').click();
      await guide.getByRole('button', { name: 'Start over' }).click();
      await button('Clear and start over').click();
      await page.waitForURL(/\/start$/);
      assert.equal(await page.getByRole('link', { name: /^Continue/ }).count(), 0);
      const left = await page.evaluate(() => [
        JSON.parse(localStorage.getItem('keo.demo.drafts.v1')).drafts.length,
        localStorage.getItem('keo.demo.participation.v1'),
      ]);
      assert.deepEqual(left, [0, null]);
    });

    await step('changing your mind: cancel the invitation, see the choices, copy it', async () => {
      await button('Start with the birthday').click();
      await page.waitForURL(/\/create\?draft=/);
      await page.getByRole('checkbox').check();
      await page.locator('form button[type="submit"]').click();
      await page.waitForURL(/\/collections\//);
      changed = new URL(page.url()).pathname;
      const link = await guide.getByRole('link', { name: 'Switch to Amaka' }).getAttribute('href');
      await button('Cancel invitation').click();
      await page.getByRole('heading', { name: 'You cancelled the invitation' }).waitFor();
      for (const name of ['Invite again', 'Duplicate and edit', 'Cancel collection'])
        assert.equal(await button(name).count(), 1, name);
      await shot('invitation-cancelled');
      await page.goto(link);
      await page.getByRole('heading', { name: 'This invitation was cancelled' }).waitFor();
      await page.goto(changed);
      await button('Duplicate and edit').click();
      await page.waitForURL(/copied=1/);
      await page.getByText('This is a new copy').waitFor();
      await shot('copied');
    });

    await step('the copy opens with yourself as the recipient', async () => {
      assert.match(await page.locator('[name="title"]').inputValue(), /60th birthday/);
      await button('Continue').click();
      await page.waitForURL(/step=2/);
      await page.getByText('The same for everyone', { exact: true }).click();
      await page.locator('[name="amount"]').fill('2000');
      await button('Continue').click();
      await page.waitForURL(/step=3/);
      await page.getByText('Myself', { exact: true }).click();
      const closing = page.locator('[name=deadlineLocal]');
      assert.equal(await closing.inputValue(), '', 'chosen again');
      await button('Continue').click();
      await page.getByText('Choose a closing date and time.').waitFor();
      await button(/^In a week$/).click();
      assert.match(await closing.inputValue(), /T18:00$/);
      await button('Continue').click();
      await page.waitForURL(/step=4/);
      await page.getByRole('checkbox').check();
      await button('Review and accept as recipient').click();
      await page.waitForURL(/\/collections\//);
      await button('Simulate the network confirming').click();
      await button('Open the collection').click();
      // The practice guide also has a step called "Open", so look at the status badge itself.
      await page
        .locator('main .k-badge')
        .filter({ hasText: /^Open$/ })
        .waitFor();
      await shot('own-collection');
      await be('Contributor');
      await page.getByRole('link', { name: 'Contribute', exact: true }).click();
      await page.getByLabel(/name/i).fill('Kemi');
      await page.locator('form button[type="submit"]').click();
      await page.getByRole('button', { name: 'Review', exact: true }).click();
      await button('Confirm contribution').click();
      await page.getByRole('link', { name: 'View receipt' }).waitFor();
      assert.equal(await button('Contribute again').count(), 0);
      await page.getByRole('link', { name: 'Back to the collection', exact: true }).last().click();
      await page.getByText('You have paid in full. Your receipts are below.').waitFor();
      assert.equal(await page.getByRole('link', { name: 'Contribute again' }).count(), 0);
      await page.getByRole('link', { name: 'Receipt', exact: true }).waitFor();
    });

    await step(
      'the original is cancelled, archived and restored, and survives a reload',
      async () => {
        await page.goto('/collections');
        await page.getByRole('link', { name: /60th birthday, Awaiting recipient, Inv/ }).waitFor();
        await shot('active-tab');
        await page.goto(changed);
        await button('Cancel collection').click();
        await shot('confirm-cancel');
        await button('Yes, cancel it').click();
        await page.getByText('Cancelled', { exact: true }).first().waitFor();
        await shot('cancelled');
        await button('Archive').click();
        await button('Restore').waitFor();
        await page.goto('/collections?tab=history');
        const card = page.getByRole('link', { name: /60th birthday, Cancelled, Archived/ });
        await card.waitFor();
        await shot('history-tab');
        await page.reload();
        await card.click();
        await button('Restore').click();
        await page.goto('/collections?tab=history');
        await page.getByRole('link', { name: /60th birthday, Cancelled$/ }).waitFor();
        await page.getByRole('tab', { name: /^Drafts/ }).click();
        await page.getByRole('heading', { name: 'No drafts' }).waitFor();
        await shot('drafts-empty');
        await page.goto('/start');
      },
    );

    await step('very large amounts and long names stay whole on a narrow phone', async () => {
      await button('Start with the birthday').click();
      await page.waitForURL(/\/create\?draft=/);
      const url = new URL(page.url());
      url.searchParams.set('step', '2');
      await page.goto(url.href);
      await page.locator('[name="amount"]').fill('98765432.50');
      await page.locator('summary').filter({ hasText: 'Add a goal' }).click();
      await page.locator('[name="goal"]').fill('987654321');
      await shot('large-amounts');
      await button('Continue').click();
      await page.waitForURL(/step=3/);
      const long = 'Oluwa'.repeat(12); // one word, as long as a name may be
      await page.locator('[name="recipientName"]').fill(long);
      await button('Continue').click();
      await page.waitForURL(/step=4/);
      await shot('large-review');
      await page.getByRole('checkbox').check();
      await page.locator('form button[type="submit"]').click();
      await page.waitForURL(/\/collections\//);
      await guide.getByRole('link', { name: `Switch to ${long}` }).waitFor();
      await shot('large-invited');
      await options.click();
      await page.evaluate(() => (document.documentElement.style.fontSize = '32px'));
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 812 });
        assert.ok(
          await guide.evaluate((el) => el.scrollWidth <= el.clientWidth),
          `large practice guide at ${width}`,
        );
      }
      await page.evaluate(() => document.documentElement.style.removeProperty('font-size'));
      await page.setViewportSize({ width: 375, height: 812 });
      await options.click();
      await guide.getByRole('link', { name: `Switch to ${long}` }).click();
      await page.waitForURL(/\/invite\//);
      const accept = button('I am ' + long + ', and I accept');
      await accept.waitFor();
      await shot('long-recipient');
      await accept.click();
      await button('Simulate the network confirming').click();
      const digits = page.locator('.k-j-code');
      await digits.waitFor();
      await page.setViewportSize({ width: 320, height: 812 });
      await page.evaluate(() => (document.documentElement.style.fontSize = '32px'));
      assert.ok(
        await digits.evaluate((el) => el.scrollWidth <= el.clientWidth),
        'six digits fit at 200%',
      );
      await page.evaluate(() => document.documentElement.style.removeProperty('font-size'));
      await page.setViewportSize({ width: 375, height: 812 });
      await be('Dorcas');
      await button(/^Get the code from/).click();
      await button('Confirm code').click();
      await button('Open the collection').click();
      await page.locator('.k-practice-total').getByText('No contributions yet.').waitFor();
      await be('Contributor');
      await page.waitForURL(/\/c\/new-/);
      await page.getByRole('link', { name: 'Contribute', exact: true }).click();
      await page.waitForURL(/\/pay/);
      await page.getByLabel(/name/i).fill('Oluwatobiloba Nwachukwu-Bamgbose');
      await page.locator('form button[type="submit"]').click();
      await page.getByLabel('Amount in NGN').fill('99999999.99');
      await button('Review').click();
      await button('Confirm contribution').waitFor();
      await shot('large-confirm');
      await button('Confirm contribution').click();
      await page
        .getByRole('link', { name: /receipt/i })
        .first()
        .waitFor();
      await be('Dorcas');
      await button('Let Tunde pay').click();
      await contributed(2);
      await shot('large-balance');
      await page.goto('/start');
    });

    await step('evidence: eight recorded steps, each with its own hash', async () => {
      await page.getByRole('link', { name: 'Explore the transactions' }).click();
      const seen = [];
      for (let i = 1; i <= 8; i++) {
        await page.getByText(`Step ${i} of 8`).waitFor();
        const href = await page
          .getByRole('link', { name: /Open in explorer/ })
          .first()
          .getAttribute('href');
        seen.push(href.split('/').at(-1));
        if (i === 4) await shot('evidence');
        if (i < 8) await page.getByRole('link', { name: /^Next/ }).click();
      }
      assert.deepEqual([...seen].sort(), RECORDS.map((r) => r.hash).sort());
      await page.getByRole('link', { name: 'Start again' }).click();
      await page.getByText('Step 1 of 8').waitFor();
    });

    await step('About this demo lists what is real', async () => {
      await page.goto('/about-demo');
      assert.ok((await page.locator('.k-reality li').count()) >= 8);
      await shot('about');
    });

    await step(
      'a blank practice draft rechecks goals and saves edits without keeping approval',
      async () => {
        await page.goto('/create');
        await page.locator('[name=title]').fill('Family lunch');
        await button(/^Continue$/).click();
        await page.waitForURL(/step=2/);
        await button(/^₦2,000$/).click();
        await page.locator('summary').filter({ hasText: 'Add a goal' }).click();
        const goal = page.locator('[name=goal]');
        await goal.fill('3000');
        await button(/^Continue$/).click();
        await page.waitForURL(/step=3/);
        await page.locator('[name=recipientName]').fill('Ada');
        await page.locator('[name=expectedMembers]').fill('3');
        await button(/^In two weeks$/).click();
        await button(/^Continue$/).click();
        await page.waitForURL(/step=2/);
        await page.getByText(/goal is lower than the expected minimum/).waitFor();
        await goal.fill('6000');
        await button(/^Continue$/).click();
        await page.waitForURL(/step=3/);
        await button(/^Continue$/).click();
        await page.waitForURL(/step=4/);
        await page.getByRole('checkbox').check();
        await button(/^Change recipient$/i).click();
        await page.waitForURL(/step=3/);
        await page.locator('[name=recipientName]').fill('Ngozi');
        await button(/^Continue$/).click();
        await page.waitForURL(/step=4/);
        await page.reload();
        await page.getByRole('heading', { name: 'Check it before you invite Ngozi' }).waitFor();
        assert.equal(await page.getByRole('checkbox').isChecked(), false);
      },
    );

    await step('no page error, and no request left this computer', async () => {
      assert.deepEqual(errors, []);
      assert.deepEqual(blocked, []);
    });
    if (stopped) {
      console.log(`  at ${page.url()}`);
      if (SHOTS) await page.screenshot({ path: resolve(SHOTS, 'failed.png'), fullPage: true });
    }
  } finally {
    await browser.close();
  }
}

try {
  await withDemo(
    { args: ['scripts/demo.mjs', '--port', String(PORT), '--no-open'], cwd: ROOT, env: planted },
    async (demo) => {
      await journey(demo);
      stopped = false;
      await step('Ctrl+C stops the demo and removes its own database, nothing else', async () => {
        assert.equal(await demo.stop(), 0);
        assert.deepEqual(leftovers(), before);
        await assert.rejects(fetch(`${BASE}/api/health`));
      });
    },
  );
} catch (e) {
  failures++;
  console.log(`not ok - the demo and the browser start and stop\n  ${String(e?.message ?? e)}`);
}
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
