// F16, D73: the shared daily rate, the figures of a draft, the lock, and what later rates may
// change. The provider is always scripted (fx.ts) with made-up numbers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  getAccountCollection,
  assertCollectionRole,
  createAccountDraft,
  latestFx,
  loadMigrations,
  lockAccountDraft,
  migrate,
  openTestDatabase,
  type Db,
} from '@keo/db';
import {
  DEMO_RATE_LABEL,
  demoRate,
  parseServerEnv,
  RATE_PROVIDER,
  WEDDING_CAPTURED_AT,
} from '@keo/shared';
import { randomHex32 } from '@keo/shared/server';
import {
  ASSET,
  computeEconomics,
  copyInput,
  entryFits,
  maxEntryText,
  parseDraft,
  validateStep,
  type DraftInput,
} from '../src/lib/draft';
import { estimateCache, stillValid } from '../src/lib/estimate-cache';
import { estimateAnswer, estimateOf, rateDay } from '../src/lib/estimates';
import { EstimateLine } from '../src/components/ui/Estimate';
import { AskedEstimate, enteredItem } from '../src/components/contribute/CollectionTerms';
import { draftFigures } from '../src/server/draft-figures';
import { lockDraftForAccount, newPublicCode } from '../src/server/lock';
import { FACTORY_CONTRACT, POT_WASM_HASH } from '@keo/db';
import {
  AFTER_BLOCK_MS,
  AFTER_FAILURE_MS,
  currentFx,
  keptFx,
  NOTHING_STORED_MS,
  ratesEndpoint,
  refreshFx,
  type RateDeps,
} from '../src/server/rates';
import {
  FX_MAX_AGE_MS,
  HOUR,
  MONDAY,
  providerAnswer,
  ROUND,
  scripted,
  seedFx,
  TUESDAY,
  type Reply,
} from './fx';
import { code, input, lockCollection, world } from './world';

const DAY1 = new Date('2026-12-21T00:02:31Z');
const DAY2 = new Date('2026-12-22T00:02:31Z');
const after = (d: Date, ms: number) => new Date(d.getTime() + ms);

async function setup(replies: Reply[] = [], start = after(DAY1, HOUR)) {
  const db = await openTestDatabase();
  await migrate(db);
  return { db, ...scripted(db, start, replies) };
}
const html = (e: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(e);
const ask = (d: RateDeps, i: Partial<DraftInput>, to?: string) =>
  draftFigures(d, {
    type: 'fixed',
    currency: 'NGN',
    amount: '',
    goal: '',
    expectedMembers: '20',
    ...i,
    ...(to ? { to } : {}),
  });

// ------------------------------------------------------------------ one snapshot, shared

test('one provider answer serves everyone until the provider’s next update', async () => {
  const s = await setup([providerAnswer(DAY1), providerAnswer(DAY2, TUESDAY)]);
  // Twenty people at once, with nothing stored: one request.
  const all = await Promise.all(Array.from({ length: 20 }, () => currentFx(s.deps)));
  assert.equal(s.log.length, 1);
  assert.equal(new Set(all.map((f) => f!.id)).size, 1);
  assert.equal(all[0]!.updatedAt, DAY1.toISOString());
  s.clock.now = after(DAY1, 23 * HOUR);
  await currentFx(s.deps);
  assert.equal(s.log.length, 1, 'the stored answer is reused for the day');

  // When a newer one is due, the stored one answers at once and one refresh runs behind it.
  s.clock.now = after(DAY2, HOUR);
  const [a, b] = await Promise.all([currentFx(s.deps), currentFx(s.deps)]);
  assert.deepEqual([a!.updatedAt, b!.updatedAt], [DAY1.toISOString(), DAY1.toISOString()]);
  await refreshFx(s.deps); // joins the running one
  assert.equal(s.log.length, 2);
  assert.equal((await currentFx(s.deps))!.updatedAt, DAY2.toISOString());
  await s.db.close();
});

test('two servers on one database take turns, and a repeated old answer is not asked for again at once', async () => {
  const s = await setup([providerAnswer(DAY1), providerAnswer(DAY1), providerAnswer(DAY2)]);
  // Another process has its own memory but the same table: a second Db object over the same one.
  const other: RateDeps = { ...s.deps, db: { ...s.db, query: s.db.query.bind(s.db) } as Db };
  await Promise.all([refreshFx(s.deps), refreshFx(other)]);
  assert.equal(s.log.length, 1);

  s.clock.now = after(DAY2, 10 * 60_000);
  await refreshFx(s.deps); // the provider is late and repeats yesterday's
  assert.equal(s.log.length, 2);
  s.clock.now = after(DAY2, 40 * 60_000);
  await refreshFx(s.deps);
  assert.equal(s.log.length, 2, 'at most hourly, as the provider asks');
  s.clock.now = after(DAY2, 71 * 60_000);
  await refreshFx(s.deps);
  assert.equal((await latestFx(s.db))!.updatedAt, DAY2.toISOString());
  const [n] = await s.db.query<{ n: number }>('select count(*)::int as n from fx_snapshots');
  assert.equal(n!.n, 2, 'the same update is stored once');
  await assert.rejects(s.db.query('update fx_snapshots set ngn_micro = 1'));
  await assert.rejects(s.db.query('delete from fx_snapshots'));
  await s.db.close();
});

test('an outage keeps the last good snapshot for 48 hours from the provider’s time, then nothing', async () => {
  const s = await setup([providerAnswer(DAY1)]);
  const first = await currentFx(s.deps);
  const bad: Reply[] = [
    new Error('network'),
    500,
    '<html>',
    providerAnswer(DAY2, { ...MONDAY, NGN: undefined }),
    providerAnswer(DAY2, { ...MONDAY, EUR: -1 }),
    providerAnswer(DAY2, MONDAY, { result: 'error' }),
    'x'.repeat(70_000),
  ];
  s.clock.now = after(DAY2, HOUR);
  for (const reply of bad) {
    s.replies.push(reply);
    const before = s.log.length;
    await refreshFx(s.deps);
    assert.equal(s.log.length, before + 1);
    await refreshFx(s.deps);
    assert.equal(s.log.length, before + 1, 'no second try at once');
    assert.equal((await currentFx(s.deps))!.id, first!.id);
    await refreshFx(s.deps); // lets the background turn check finish
    s.clock.now = after(s.clock.now, AFTER_FAILURE_MS);
  }
  s.replies.push(429);
  const n = s.log.length;
  await refreshFx(s.deps);
  s.clock.now = after(s.clock.now, AFTER_BLOCK_MS - 1);
  await refreshFx(s.deps);
  assert.equal(s.log.length, n + 1, 'a provider block is waited out');

  s.clock.now = after(DAY1, FX_MAX_AGE_MS);
  assert.equal((await currentFx(s.deps))!.id, first!.id);
  s.clock.now = after(DAY1, FX_MAX_AGE_MS + 1);
  assert.equal(await currentFx(s.deps), null);
  assert.equal(await keptFx(s.deps, first!.id), null);
  assert.equal(estimateOf(null, 12_500_000n, 'NGN'), null);
  assert.equal(html(<EstimateLine e={null} />), 'Estimate unavailable');
  assert.equal(estimateOf(null, 12_500_000n, 'USD')!.text, '$1.25', 'dollars need no provider');
  await s.db.close();
});

test('with nothing stored, a failed request may be tried again after two minutes', async () => {
  const s = await setup([500, providerAnswer(DAY1)]);
  assert.equal(await currentFx(s.deps), null);
  assert.equal(await currentFx(s.deps), null);
  assert.equal(s.log.length, 1);
  s.clock.now = after(s.clock.now, NOTHING_STORED_MS);
  assert.equal((await currentFx(s.deps))!.updatedAt, DAY1.toISOString());
  await s.db.close();
});

test('asking can be switched off, and another address works only for local tests on this computer', () => {
  const env = (e: Record<string, string>) => ratesEndpoint(parseServerEnv(e));
  assert.equal(env({}), RATE_PROVIDER.endpoint);
  assert.equal(env({ KEO_RATES: 'off' }), null);
  const local = 'http://127.0.0.1:4100/latest';
  assert.equal(env({ KEO_APP_ENV: 'local', KEO_RATES_URL: local }), local);
  assert.throws(() => ratesEndpoint({ KEO_APP_ENV: 'hosted', KEO_RATES_URL: local }));
  assert.throws(() =>
    ratesEndpoint({ KEO_APP_ENV: 'local', KEO_RATES_URL: 'https://example.com/latest' }),
  );
});

// ------------------------------------------------------------------ drafts

test('a currency switch shows its converted amounts first, and they stay through a rate refresh', async () => {
  const s = await setup([providerAnswer(DAY1), providerAnswer(DAY2, TUESDAY)]);
  const preview = await ask(
    s.deps,
    { type: 'minimum', currency: 'EUR', amount: '10', goal: '450.50' },
    'NGN',
  );
  // €10 × 1500.5 / 0.9 and €450.50 × 1500.5 / 0.9, each rounded once to a kobo.
  assert.deepEqual(preview.converted, { amount: '16672.22', goal: '751083.61', problems: {} });
  assert.equal(preview.rate!.asOf, '21 Dec 2026');
  assert.equal(preview.amountBase, null, 'a preview decides nothing');
  assert.ok(!/1500|perUsd|micro/i.test(JSON.stringify(preview)), 'no rate leaves the server');

  // Tuesday's rate arrives before the organizer confirms.
  s.clock.now = after(DAY2, HOUR);
  await refreshFx(s.deps);
  assert.equal((await latestFx(s.db))!.updatedAt, DAY2.toISOString());
  const applied = { type: 'minimum', currency: 'NGN', amount: '16672.22', goal: '751083.61' };
  const kept = await ask(s.deps, { ...applied, rateId: preview.rate!.id } as Partial<DraftInput>);
  assert.equal(kept.rate!.id, preview.rate!.id);
  // 16672.22 / 1500.5 = 11.11110963012329…, rounded up at the seventh decimal.
  assert.equal(kept.amountBase, '111111097');
  const fresh = await ask(s.deps, applied as Partial<DraftInput>);
  assert.notEqual(fresh.amountBase, kept.amountBase);
  assert.equal(fresh.rate!.asOf, '22 Dec 2026');

  // Beyond 48 hours the preview's rate is replaced, and the answer names the new one.
  s.clock.now = after(DAY1, FX_MAX_AGE_MS + 1);
  const renewed = await ask(s.deps, {
    ...applied,
    rateId: preview.rate!.id,
  } as Partial<DraftInput>);
  assert.deepEqual([renewed.rate!.id, renewed.amountBase], [fresh.rate!.id, fresh.amountBase]);
  await s.db.close();
});

test('a conversion that needs a rate is refused in an outage; dollars and open amounts are not', async () => {
  const s = await setup([]);
  assert.equal(await code(() => ask(s.deps, { amount: '2000' })), 'RATE_UNAVAILABLE');
  assert.equal(
    await code(() => ask(s.deps, { currency: 'USD', amount: '5' }, 'NGN')),
    'RATE_UNAVAILABLE',
  );
  const usd = await ask(s.deps, { currency: 'USD', amount: '1.25' });
  assert.deepEqual([usd.amountBase, usd.rate], ['12500000', null]);
  const open = await ask(s.deps, { type: 'flexible' });
  assert.deepEqual([open.amountBase, open.goalBase, open.rate], [null, null, null]);
  await s.db.close();
});

test('entries that cannot be converted say so, and strange requests are refused', async () => {
  const s = await setup([providerAnswer(DAY1)]);
  const small = await ask(s.deps, { amount: '0.01' }, 'GBP');
  assert.equal(small.converted!.amount, null);
  assert.equal((await ask(s.deps, { amount: 'ten' }, 'GBP')).converted!.amount, null);
  const below = await ask(s.deps, { amount: '15' });
  assert.match(below.errors.amount!, /below the smallest amount/);
  assert.equal(below.amountBase, null);
  for (const bad of [{ type: 'x' }, { currency: 'JPY' }, { amount: 5 }, { rateId: 'x' }])
    assert.notEqual(await code(() => ask(s.deps, bad as never)), null, JSON.stringify(bad));
  assert.notEqual(await code(() => ask(s.deps, { amount: '2000' }, 'JPY')), null);
  await s.db.close();
});

test('a converted amount is held to the maximum an organizer may type', async () => {
  const s = await setup([providerAnswer(DAY1)]);
  const usd = (amount: string, goal = '') =>
    ask(s.deps, { type: 'minimum', currency: 'USD', amount, goal }, 'NGN').then(
      (f) => f.converted!,
    );
  // At 1500.5 the last dollar amount that fits is $666,444.51: ₦999,999,987.26 (₦1bn / 1500.5).
  assert.deepEqual(await usd('666444.51'), { amount: '999999987.26', goal: '', problems: {} });
  assert.deepEqual(await usd('666444.52'), {
    amount: null,
    goal: '',
    problems: { amount: 'large' },
  });
  // One that fits does not carry the other along, and each says why.
  assert.deepEqual(await usd('5', '999999999'), {
    amount: '7502.5',
    goal: null,
    problems: { goal: 'large' },
  });
  // Results and entries beyond 64 and 128 bits: an answer, never an error or an amount.
  for (const huge of ['90000000000000', '90000000000000000', '9'.repeat(40)])
    assert.deepEqual((await usd(huge)).problems, { amount: 'large' }, huge);
  const other = await ask(s.deps, { amount: 'ten', goal: '0.01' }, 'GBP');
  assert.deepEqual(other.converted!.problems, { amount: 'invalid', goal: 'small' });

  // What is proposed is always something the next step accepts, and exactly the maximum fits.
  assert.equal(entryFits('1000000000'), true);
  assert.equal(entryFits('1000000000.01'), false);
  assert.equal(entryFits('9'.repeat(40)), false);
  assert.equal(maxEntryText('NGN'), '₦1,000,000,000');
  const at = (amount: string) => validateStep(2, input({ amount }), 0, null).amount;
  assert.equal(at('1000000000'), undefined);
  assert.match(at('1000000000.01')!, /too large\. Keep it under ₦1,000,000,000\./);
  await s.db.close();
});

test('a payment estimate kept in the browser ends with its rate, 48 hours after the provider’s time', async () => {
  const db = await openTestDatabase();
  await migrate(db);
  const fx = await seedFx(db, DAY1, MONDAY);
  assert.equal(FX_MAX_AGE_MS, 48 * 3_600_000, 'the limit stays 48 hours');
  const end = DAY1.getTime() + FX_MAX_AGE_MS;
  const base = 12_500_000n;

  // The server says what is left, and answers nothing once that is used up.
  const last = estimateAnswer(fx, base, 'NGN', new Date(end - 5_000));
  assert.deepEqual([last.estimate!.text, last.validForMs], ['₦1,875.63', 5_000]);
  assert.ok(estimateAnswer(fx, base, 'NGN', new Date(end)).estimate);
  const none = { estimate: null, validForMs: null };
  assert.deepEqual(estimateAnswer(fx, base, 'NGN', new Date(end + 1)), none);
  assert.deepEqual(estimateAnswer(null, base, 'NGN', new Date(end)), none);
  const usd = estimateAnswer(null, base, 'USD', new Date(end + 1));
  assert.deepEqual([usd.estimate!.text, usd.validForMs], ['$1.25', null]);

  // The device's clock is three days wrong: only the time since the question counts.
  const askedAt = end + 3 * 24 * HOUR;
  const kept = { ...last, key: 'NGN:1', askedAt };
  const cache = estimateCache();
  cache.put(kept, askedAt + 1_000);
  assert.equal(cache.get('NGN:1', askedAt + 5_000)!.estimate!.text, '₦1,875.63');
  assert.equal(cache.get('NGN:2', askedAt), null);
  assert.equal(cache.get('NGN:1', askedAt + 5_001), null, 'opening the review later');
  assert.equal(cache.get('NGN:1', askedAt + 1_000), null, 'gone for good, not hidden');
  // A clock set back does not make it last longer.
  assert.equal(stillValid(kept, askedAt - 1), false);
  // An answer that took too long to arrive is never kept, and a refusal removes an earlier one.
  cache.put(kept, askedAt + 5_001);
  assert.equal(cache.get('NGN:1', askedAt), null);
  cache.put(kept, askedAt);
  cache.put({ ...none, key: 'NGN:1', askedAt }, askedAt);
  assert.equal(cache.get('NGN:1', askedAt), null);
  // Dollars use no rate, so there is nothing to end.
  cache.put({ ...usd, key: 'USD:1', askedAt }, askedAt);
  assert.ok(cache.get('USD:1', askedAt + 365 * 24 * HOUR));
  await db.close();
});

test('older drafts open unchanged, and a copy never carries a rate', () => {
  const at = '2026-12-01T09:00:00.000Z';
  const old = { v: 1, id: 'olddraft', createdAt: at, updatedAt: at, revision: 3, state: 'draft' };
  const d = parseDraft({ ...old, step: 4, input: input() });
  assert.deepEqual([d!.input.amount, d!.input.rateId], ['2000', undefined]);
  const rateId = '11111111-2222-4333-8444-555555555555';
  assert.equal(parseDraft({ ...old, step: 4, input: input({ rateId }) })!.input.rateId, rateId);
  for (const wrong of ['', 'demo', 5, null])
    assert.equal(parseDraft({ ...old, step: 4, input: { ...input(), rateId: wrong } }), null);
  assert.equal(copyInput(input({ rateId })).rateId, undefined);
});

// ------------------------------------------------------------------ the lock

async function draftOf(db: Db, owner: string, id: string, over: Partial<DraftInput>) {
  const at = '2026-12-19T09:00:00.000Z';
  await createAccountDraft(db, owner, id, {
    v: 1,
    id,
    createdAt: at,
    updatedAt: at,
    revision: 1,
    state: 'draft',
    step: 4,
    input: input(over),
  } as unknown as Record<string, unknown>);
}
const count = async (db: Db, table: string) =>
  (await db.query<{ n: number }>(`select count(*)::int as n from ${table}`))[0]!.n;

test('the lock keeps exactly the confirmed test USDC amount, with no provider call', async () => {
  const w = await world();
  const me = (await w.person('Dorcas', false)).id;
  const mon = await seedFx(w.db, DAY1, MONDAY);
  const tue = await seedFx(w.db, DAY2, TUESDAY);
  const now = after(DAY2, HOUR).getTime();
  await draftOf(w.db, me, 'lockrate1', { goal: '40000', rateId: mon.id });
  const lock = (c: Parameters<typeof lockDraftForAccount>[4], at = now) =>
    lockDraftForAccount(w.db, me, 'lockrate1', 1, c, at);
  // 2000 / 1500.5 and 40000 / 1500.5, rounded up.
  const confirmed = { amountBase: '13328891', goalBase: '266577808' };
  assert.equal(await code(() => lock(null)), 'RATE_REVIEW', 'a page from before daily rates');
  const other = { ...confirmed, amountBase: '12321920' };
  assert.equal(await code(() => lock(other)), 'RATE_REVIEW', 'figures at another rate');
  assert.equal(await code(() => lock({ ...confirmed, goalBase: null })), 'RATE_REVIEW');
  const late = after(DAY1, FX_MAX_AGE_MS + 1).getTime();
  assert.equal(await code(() => lock(confirmed, late)), 'RATE_REVIEW', 'too old');
  assert.deepEqual([await count(w.db, 'collections'), await count(w.db, 'rate_snapshots')], [0, 0]);

  const r = await lock(confirmed);
  assert.ok(r.ok);
  const c = await getAccountCollection(w.db, r.collectionId, me);
  assert.deepEqual([c.amountBase, c.goalBase], [13_328_891n, 266_577_808n]);
  assert.deepEqual(c.entered, {
    minor: 200_000n,
    currency: 'NGN',
    source: 'live',
    ratedAt: mon.updatedAt,
  });
  // Pressing it again is still answered with the same collection, whatever the figures say.
  const again = await lock(null, late);
  assert.ok(again.ok && again.collectionId === r.collectionId);

  // A later rate changes the estimate and nothing else.
  const row = () => w.db.query('select * from collections where id = $1', [r.collectionId]);
  const before = JSON.stringify(await row());
  assert.match(html(<AskedEstimate c={c} fx={mon} />), /₦2,000</);
  const today = html(<AskedEstimate c={c} fx={tue} />);
  assert.match(today, /₦2,163\.44<.*Rate of 22 Dec 2026 \(WAT\)/);
  assert.match(
    today,
    /href="https:\/\/www\.exchangerate-api\.com"[^>]*>Rates By Exchange Rate API</,
  );
  assert.equal(JSON.stringify(await row()), before);
  assert.equal((await getAccountCollection(w.db, r.collectionId, me)).amountBase, 13_328_891n);
  const [entered] = enteredItem(c);
  assert.match(html(<>{entered!.detail}</>), /₦2,000<.*Rate of 21 Dec 2026/);
  await w.db.close();
});

test('an old draft without a rate cannot be locked until its figures are shown', async () => {
  const w = await world();
  const me = (await w.person('Dorcas', false)).id;
  await seedFx(w.db, DAY2, MONDAY);
  const now = after(DAY2, HOUR).getTime();
  await draftOf(w.db, me, 'olddraft1', {});
  const demo = computeEconomics(input()).amountBase!.toString();
  const c = { amountBase: demo, goalBase: null };
  assert.equal(
    await code(() => lockDraftForAccount(w.db, me, 'olddraft1', 1, c, now)),
    'RATE_REVIEW',
  );
  await w.db.close();
});

test('with no rate at all, dollar and open-amount collections still lock', async () => {
  const w = await world();
  const me = (await w.person('Dorcas', false)).id;
  await draftOf(w.db, me, 'usddraft1', { currency: 'USD', amount: '1.25' });
  const usd = await lockDraftForAccount(w.db, me, 'usddraft1', 1, {
    amountBase: '12500000',
    goalBase: null,
  });
  assert.ok(usd.ok);
  await draftOf(w.db, me, 'opendraft1', { type: 'flexible', amount: '' });
  const open = await lockDraftForAccount(w.db, me, 'opendraft1', 1, {
    amountBase: null,
    goalBase: null,
  });
  assert.ok(open.ok);
  assert.equal(await count(w.db, 'fx_snapshots'), 0);
  const c = await getAccountCollection(w.db, usd.collectionId, me);
  assert.match(html(<AskedEstimate c={c} fx={null} />), /Estimate unavailable/);
  assert.match(
    html(<>{enteredItem(c)[0]!.detail}</>),
    /\$1\.25<.*1 test USDC is shown as 1 US dollar/,
  );
  assert.deepEqual(enteredItem(await getAccountCollection(w.db, open.collectionId, me)), []);
  await w.db.close();
});

test('a collection from before daily rates keeps its amount, its terms and its demo label', async () => {
  // Locked exactly as the server did before D73, on the schema of that time.
  const db = await openTestDatabase();
  await migrate(
    db,
    loadMigrations().filter((m) => m.name < '0013'),
  );
  const w = await world(db);
  const me = (await w.person('Dorcas', false)).id;
  await draftOf(db, me, 'demodraft1', {});
  const old = input();
  const eco = computeEconomics(old);
  const { collectionId: id } = await lockAccountDraft(db, {
    ownerId: me,
    draftId: 'demodraft1',
    expectedRevision: 1,
    title: old.title,
    type: old.type!,
    asset: ASSET,
    factory: { contractId: FACTORY_CONTRACT, potWasmHash: POT_WASM_HASH },
    amountBase: eco.amountBase,
    goalBase: null,
    expectedMembers: 20,
    deadlineUnix: 1_812_992_400,
    enteredMinor: eco.enteredMinor,
    enteredCurrency: 'NGN',
    rate: demoRate('NGN', WEDDING_CAPTURED_AT),
    salt: randomHex32(),
    blinding: randomHex32(),
    publicCode: newPublicCode(),
    selfCollection: false,
    lockedBody: () => ({ state: 'invitation_pending' }),
  });
  const everything = async () =>
    JSON.stringify([
      await db.query('select * from collections'),
      await db.query('select * from rate_snapshots'),
    ]);
  const before = await everything();
  assert.deepEqual(await migrate(db), ['0013_fx_snapshots.sql']);
  const tue = await seedFx(db, DAY2, TUESDAY);
  assert.equal(await everything(), before);

  const c = await getAccountCollection(db, id, me);
  assert.equal(c.amountBase, 12_500_000n);
  assert.equal(c.entered!.source, 'demo');
  const shown = html(<>{enteredItem(c)[0]!.detail}</>);
  assert.match(shown, /₦2,000/);
  assert.ok(shown.includes(DEMO_RATE_LABEL), shown);
  assert.ok(!/exchangerate-api/.test(shown), 'the provider is not credited with a demo rate');
  // Its estimate today uses today's rate and says so.
  assert.match(html(<AskedEstimate c={c} fx={tue} />), /₦2,028\.90<.*22 Dec 2026/);
  await db.close();
});

test('only people in a collection may ask for its estimates, and the date is the Lagos day', async () => {
  const w = await world();
  const me = (await w.person('Dorcas', false)).id;
  const stranger = (await w.person('Ada', false)).id;
  const id = await lockCollection(w.db, me);
  await assertCollectionRole(w.db, id, me);
  assert.equal(await code(() => assertCollectionRole(w.db, id, stranger)), 'NOT_FOUND');
  assert.equal(await code(() => assertCollectionRole(w.db, 'nope', me)), 'NOT_FOUND');
  assert.equal(rateDay('2026-12-23T22:59:59Z'), '23 Dec 2026');
  assert.equal(rateDay('2026-12-23T23:00:00Z'), '24 Dec 2026');
  assert.equal(ROUND.USD, 1);
  await w.db.close();
});
