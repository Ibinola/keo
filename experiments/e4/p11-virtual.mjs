// Prompt 11 DEBUG ONLY: drives /p11 with a Chrome DevTools *virtual* WebAuthn authenticator against
// a server started with KEO_P11=1 KEO_P11_DRY_RUN=1 (nothing is submitted; evidence stays in .local/).
// This is not the real-passkey proof and never counts as one. It deploys two throwaway wallets.
import { chromium } from 'playwright-core';

const post = async (path, body) =>
  (
    await fetch(`http://localhost:5174${path}`, { method: 'POST', body: JSON.stringify(body) })
  ).json();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage();
const cdp = await page.context().newCDPSession(page);
await cdp.send('WebAuthn.enable');
await cdp.send('WebAuthn.addVirtualAuthenticator', {
  options: {
    protocol: 'ctap2',
    transport: 'internal',
    hasResidentKey: true,
    hasUserVerification: true,
    isUserVerified: true,
    automaticPresenceSimulation: true,
  },
});
page.on('console', (m) => m.type() === 'error' && console.log('[page]', m.text().slice(0, 300)));
const waitLog = async (re, ms = 180_000) => {
  const t = Date.now();
  for (;;) {
    const steps = await page.evaluate(() => window.keoP11.steps);
    const hit = steps.find((s) => re.test(s.msg));
    if (hit) return hit;
    if (Date.now() - t > ms) throw new Error(`timeout ${re}: ${JSON.stringify(steps.slice(-2))}`);
    await new Promise((r) => setTimeout(r, 1000));
  }
};
await page.goto('http://localhost:5174/p11');
for (const role of ['dorcas', 'nafiu']) {
  await page.click(`[data-wallet="${role}"]`);
  console.log(JSON.stringify(await waitLog(new RegExp(`^${role} wallet`))));
}
console.log(
  JSON.stringify(await post('/p11/offer', { id: 'main', title: "Nafiu's Wedding" })).slice(0, 300),
);
console.log(JSON.stringify(await post('/p11/prechecks', { offerId: 'main' })));
await page.click('[data-op="accept"][data-offer="main"]');
await page.waitForSelector('#review:not([hidden])');
console.log(await page.textContent('#detail'));
await page.click('#approve');
console.log(JSON.stringify(await waitLog(/^accept result|accept failed|cancelled/)));
await page.click('[data-op="create"][data-offer="main"]');
await page.waitForSelector('#review:not([hidden])');
await page.click('#approve');
console.log(JSON.stringify(await waitLog(/^create result|create failed/)));
console.log(JSON.stringify(await post('/p11/unsupported', {})));
console.log(JSON.stringify(await post('/p11/finish', {})));
await browser.close();
