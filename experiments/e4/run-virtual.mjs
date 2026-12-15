// Automated E4/E5 run with a Chrome DevTools *virtual* WebAuthn authenticator (disclosed).
// Real passkey path: open http://localhost:5174 in a browser and use Touch ID or a phone.
// Needs: `node server.mjs` running, Google Chrome installed, project-local Stellar CLI, `keo-e1` identity.
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';

const CLI = new URL('../../.tools/bin/stellar', import.meta.url).pathname;
const USDC = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA';
const FUNDER = 'GC724N5VIFPS6R5AGQH45SQACR2QTRGJFVML5LCCBNY353TAOZHESSD2';
const FUND = 200000n; // 0.02 USDC into the new smart account

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage();
const cdp = await page.context().newCDPSession(page);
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
page.on(
  'console',
  (m) => m.type() === 'error' && console.log('[page error]', m.text().slice(0, 300)),
);
const until = async (pred, ms = 120000) => {
  const t = Date.now();
  for (;;) {
    const s = await page.evaluate(() => window.keoE4);
    if (pred(s)) return s;
    if (Date.now() - t > ms) throw new Error('timeout: ' + JSON.stringify(s.steps.slice(-2)));
    await new Promise((r) => setTimeout(r, 1000));
  }
};

await page.goto('http://localhost:5174/');
await page.click('#create');
let s = await until(
  (x) =>
    x.contractId ||
    x.steps.some((st) => /failed|deploy/.test(st.msg) && st.data?.success === false),
);
console.log(JSON.stringify(s.steps));
if (!s.contractId) process.exit(1);
const creds = await cdp.send('WebAuthn.getCredentials', { authenticatorId });
console.log(
  'virtual authenticator credentials:',
  creds.credentials.length,
  'resident:',
  creds.credentials[0]?.isResidentCredential,
);

const bal = (id) =>
  JSON.parse(
    execFileSync(
      CLI,
      [
        'contract',
        'invoke',
        '--id',
        USDC,
        '--source',
        'keo-e1',
        '--network',
        'testnet',
        '--send=no',
        '--',
        'balance',
        '--id',
        id,
      ],
      { stdio: ['ignore', 'pipe', 'ignore'] },
    )
      .toString()
      .trim(),
  );
console.log('wallet USDC before funding:', bal(s.contractId));
const out = execFileSync(
  CLI,
  [
    'contract',
    'invoke',
    '--id',
    USDC,
    '--source',
    'keo-e1',
    '--network',
    'testnet',
    '--',
    'transfer',
    '--from',
    FUNDER,
    '--to',
    s.contractId,
    '--amount',
    String(FUND),
  ],
  { stdio: ['ignore', 'pipe', 'pipe'] },
);
console.log('funded wallet:', bal(s.contractId));

// Retry support: if a payment fails, touch .local/retry after fixing the sponsor; the same
// browser (and virtual passkey) clicks Pay again. Up to 3 attempts.
import { existsSync, rmSync } from 'node:fs';
const RETRY = new URL('./.local/retry', import.meta.url);
for (let attempt = 1; attempt <= 3; attempt++) {
  const before = await page.evaluate(() => window.keoE4.steps.length);
  await page.click('#pay');
  s = await until(
    (x) =>
      x.steps.length > before && x.steps.slice(before).some((st) => st.msg.startsWith('payment')),
  );
  const last = s.steps.at(-1);
  console.log(`attempt ${attempt}:`, JSON.stringify(last));
  if (last.data?.success) break;
  console.log('waiting for .local/retry (10 min max)...');
  const t = Date.now();
  while (!existsSync(RETRY) && Date.now() - t < 600000)
    await new Promise((r) => setTimeout(r, 2000));
  if (!existsSync(RETRY)) break;
  rmSync(RETRY);
}
console.log('wallet USDC after payment:', bal(s.contractId));
await browser.close();
