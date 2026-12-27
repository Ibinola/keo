// Share progress (K16, D70) against real rows: who gets it, that it agrees with the page, and what
// the browser is given. Offline: the chain is the in-memory one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nativeToScVal } from '@stellar/stellar-sdk';
import { renderToStaticMarkup as html } from 'react-dom/server';
import { accountCollectionSummary, getAccountCollection, joinCollection } from '@keo/db';
import { settle } from '../src/lib/draft';
import { progressShare } from '../src/lib/progress';
import { whatsappLink } from '../src/lib/share';
import { CollectionProgress } from '../src/components/contribute/CollectionTerms';
import { PreviewText, ShareProgress } from '../src/components/organizer/ShareProgress';
import { checkCollection } from '../src/server/chain/contribute';
import { MONDAY, seedFx } from './fx';
import { activeCollection, code, lockCollection, world, type Person, type World } from './world';

const U = 10_000_000n;
/** 23:30 UTC on the 23rd is already the 24th in Lagos. */
const RATED = new Date('2026-12-23T23:30:00Z');

async function group(w: World, type: 'fixed' | 'minimum' | 'flexible') {
  const a = await activeCollection(w, { type, amount: type === 'flexible' ? '' : '3200' });
  const publicCode = (await getAccountCollection(w.db, a.id, a.organizer.id)).publicCode!;
  const people: Person[] = [];
  for (const name of ['Yusuf', 'Benard', 'Halima']) {
    const p = await w.person(name, false);
    await joinCollection(w.db, { code: publicCode, accountId: p.id });
    people.push(p);
  }
  const pay = (member: bigint, amount: bigint) =>
    w.chain.externalPayment(a.pot, amount, nativeToScVal(member, { type: 'u64' }));
  const check = () => checkCollection(w.deps, a.organizer.id, a.id);
  const read = async (who: Person = a.organizer, closed = false) => {
    const c = await getAccountCollection(w.db, a.id, who.id);
    const facts = await accountCollectionSummary(w.db, a.id, who.id);
    const fx = await seedFx(w.db, RATED, MONDAY);
    return { c, facts, fx, share: progressShare(c, facts, closed) };
  };
  return { ...a, people, publicCode, pay, check, read };
}

for (const type of ['fixed', 'minimum', 'flexible'] as const)
  test(`${type}: the message agrees with the page and keeps private things private`, async () => {
    const w = await world();
    const g = await group(w, type);
    g.pay(1n, U + 1n);
    g.pay(1n, U); // the same person again
    g.pay(2n, U / 2n); // part of what Fixed and Minimum ask
    await g.check();
    const { c, fx, share } = await g.read();
    assert.ok(share?.ready);
    const text = share.text;
    const a = c.view.accounting!;
    assert.deepEqual([a.contributorCount, a.collectedBase], [2, 25_000_001n]);
    // The same words appear in the page's own progress card.
    const page = html(<CollectionProgress c={c} fx={fx} />);
    assert.ok(page.includes(settle(a.collectedBase)) && text.includes(settle(a.collectedBase)));
    // The page has an estimate with its day and source. The message has test USDC only: nothing
    // worked out from the provider's rate, not its name, and no link of any kind.
    const estimate = /About (₦[\d,.]+)</.exec(page)![1]!;
    assert.equal(estimate, '₦3,751.25');
    assert.ok(text.includes(`Total collected: ${settle(a.collectedBase)}.\n`), text);
    assert.ok(!/[₦£€$]|about|estimate|rate|exchange/i.test(text), text);
    assert.ok(!/:\/\/|www\.|\.(com|co|org|net)\b/i.test(text), text);
    assert.match(
      page,
      /Rate of 24 Dec 2026 \(WAT\).*href="https:\/\/www\.exchangerate-api\.com"[^>]*>Rates By Exchange Rate API</,
    );
    assert.match(html(<CollectionProgress c={c} fx={null} />), /Estimate unavailable/);
    // Who contributed and how many were expected: separate facts in both places, never "2 of 20".
    assert.match(text, /^2 people have contributed so far\.$/m);
    assert.match(text, /^20 contributors expected\.$/m);
    if (type !== 'flexible') assert.match(text, /^1 person has (paid in full|reached the min)/m);
    assert.match(page, /2 people contributed/);
    assert.ok(!/\d+ of (the )?20/.test(text + page), 'a count against the expected number');

    for (const m of a.members.filter((x) => x.paidBase > 0n))
      assert.ok(!text.includes(settle(m.paidBase)), 'an individual amount');
    const names = ['Yusuf', 'Benard', 'Halima'].filter((n) => text.includes(n));
    assert.deepEqual(names, type === 'fixed' ? ['Benard', 'Halima'] : []);
    for (const secret of [g.id, g.pot, g.publicCode, c.termsHash!, g.organizer.wallet!, '/c/'])
      assert.ok(!text.includes(secret), secret);
    assert.ok(!/https?:|[0-9a-f]{32}|\b[GCM][A-Z2-7]{55}/.test(text));
    assert.match(text, /^Collection closes: 15 Jun 2027, 18:00 WAT\.$/m);
    assert.match(text, /test money with no real value/);
    // The browser gets the finished text only.
    assert.deepEqual(Object.keys(share).sort(), ['notes', 'ready', 'text']);
    await w.db.close();
  });

test('only the organizer of an open collection is offered it', async () => {
  const w = await world();
  const g = await group(w, 'minimum');
  g.pay(1n, 2n * U);
  await g.check();
  assert.equal((await g.read()).share?.ready, true);
  assert.equal((await g.read(g.recipient)).share, null);
  assert.equal((await g.read(g.people[0]!)).share, null);
  const stranger = await w.person('Stranger', false);
  assert.equal(await code(() => getAccountCollection(w.db, g.id, stranger.id)), 'NOT_FOUND');
  const locked = await lockCollection(w.db, g.organizer.id);
  assert.equal(
    progressShare(
      await getAccountCollection(w.db, locked, g.organizer.id),
      await accountCollectionSummary(w.db, locked, g.organizer.id),
      false,
    ),
    null,
  );
  await w.db.close();
});

test('unchecked, mismatched or moving figures are not offered; old ones say so', async () => {
  const w = await world();
  const g = await group(w, 'flexible');
  const before = await g.read();
  assert.ok(before.share && !before.share.ready);
  assert.match(before.share.reason, /has not confirmed the balance/);

  await g.check();
  const empty = await g.read();
  assert.ok(empty.share?.ready);
  assert.match(empty.share.text, /^No contributions yet\.\n20 contributors expected\.$/m);

  const { c, facts } = empty;
  const with_ = (over: Partial<typeof facts>) => progressShare(c, { ...facts, ...over }, false);
  for (const over of [{ unmatched: true }, { heldBase: 5n }]) {
    const r = with_(over);
    assert.ok(r && !r.ready);
    assert.ok(!html(<ShareProgress progress={r} defaultOpen />).includes('wa.me'));
  }
  for (const state of ['old', 'unconfirmed'] as const) {
    const r = with_({ check: { state, at: facts.check!.at } });
    assert.ok(r?.ready);
    assert.match(r.text, /Newer payments may be missing\.$/m);
    assert.match(r.notes.join(), /last confirmed on/);
  }
  await w.db.close();
});

test('the preview has the exact words WhatsApp gets, and nothing is offered before the tap', () => {
  const text = '*Ada & Bola* 100% #1 + ₦5\nTotal: 1,000.00 🎉';
  const url = new URL(whatsappLink(text));
  assert.equal(url.origin + url.pathname, 'https://wa.me/');
  assert.deepEqual([...url.searchParams.entries()], [['text', text]]);
  assert.equal(url.hash, '');
  const progress = { ready: true as const, text, notes: [] };
  const shut = html(<ShareProgress progress={progress} />);
  assert.match(shut, /aria-expanded="false"[^>]*>.*Share progress/);
  assert.ok(!shut.includes('wa.me') && !shut.includes('1,000.00'));
  const open = html(<ShareProgress progress={progress} defaultOpen />);
  // The title is shown bold, as WhatsApp will show it; the text handed over keeps its asterisks (F04).
  assert.ok(
    open.includes('<strong>Ada &amp; Bola</strong> 100% #1 + ₦5\nTotal: 1,000.00 🎉</pre>'),
  );
  assert.ok(open.includes(`href="${whatsappLink(text)}"`));
  assert.equal(html(<PreviewText text="No title here *at all*" />), 'No title here *at all*');
  assert.match(open, /target="_blank" rel="noopener noreferrer"/);
});
