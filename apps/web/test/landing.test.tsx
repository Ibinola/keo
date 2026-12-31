// The landing page's job (D85): the problem first, one thing to press, each promise made once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import Home, { metadata } from '../src/app/(public)/page';
import HowItWorks from '../src/app/(public)/how-it-works/page';
import { FAQ } from '../src/lib/faq';
import { SHARE_CARD } from '../src/lib/share-card';

const html = renderToStaticMarkup(<Home />);
/** What a visitor reads before opening anything: closed answers do not count. */
const read = html.replace(/<div class="k-disclosure__body">.*?<\/div><\/details>/gs, '</details>');
const text = (h: string) =>
  h
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

test('the page opens with the problem, and stays short', () => {
  assert.equal(
    text(/<h1.*?<\/h1>/s.exec(html)![0]),
    'The group chat was never meant to be a ledger.',
  );
  const words = text(read)
    .split(' ')
    .filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  // It was 927 words before; half of that is the budget, with room for a sentence or two.
  assert.ok(words > 300 && words < 520, `${words} words`);
});

test('every main button on the page goes to the demo', () => {
  const primary = [...html.matchAll(/<a class="k-btn k-btn--primary[^>]*href="([^"]+)"/g)];
  assert.ok(primary.length >= 2);
  for (const [, href] of primary) assert.equal(href, '/start');
  assert.match(html, /href="\/evidence"/, 'recorded transactions are one tap away');
});

test('the still wedding cloth counts people once and marks the example and the estimate', () => {
  const figure = text(/<figure.*?<\/figure>/s.exec(html)![0]);
  assert.match(figure, /₦54,000 for Nafiu, from 19 people a made-up wedding/);
  assert.match(figure, /Many strips, one cloth.*19 people.*gold thread leads to Nafiu/);
  assert.match(figure, /estimate based on 33\.75 test USDC at a fixed practice rate/);
  assert.doesNotMatch(html, /<button|<video|<canvas|k-compare/);
});

test('the three roles explain acceptance, the locked recipient and both payout triggers', () => {
  const t = text(read);
  assert.match(html, /href="#how"/);
  assert.match(html, /id="how"/);
  assert.match(t, /nobody can pay until the person it is for has accepted/);
  assert.match(
    t,
    /Dorcas organizes .*Once Nafiu accepts and Dorcas opens.*You contribute.*Nafiu receives.*nobody can change who receives/,
  );
  assert.match(t, /Before the closing date Only Dorcas can send the first payout/);
  assert.match(
    t,
    /After a successful payout of more than zero, or once the closing date has passed Anyone can send/,
  );
  assert.match(t, /Every time It goes to Nafiu/);
});

test('language tags, test limitations and the birthday practice invitation survive the redesign', () => {
  assert.match(html, /lang="ha">Kyauta.*lang="yo">Ẹ̀bùn.*lang="ig">Onyinye/s);
  assert.match(text(read), /Say it KEH-oh.*Good questions.*Amaka is turning 60/);
  assert.equal(html.match(/<details/g)?.length, 5);
  assert.match(text(html), /public test network.*do not promise anonymity/);
  assert.match(text(html), /invitation-only beta uses test USDC.*Neither takes bank payments/);
  assert.doesNotMatch(text(read), /invitation-only beta/);
});

test('a shared link to the landing page carries the picture', () => {
  const images = metadata.openGraph?.images as { url: string }[];
  assert.equal(images[0]!.url, SHARE_CARD.image);
});

test('the full rules stay on How it works and in the questions', () => {
  const how = text(renderToStaticMarkup(<HowItWorks />));
  assert.match(how, /Before the closing date Only Dorcas can send the first payout/);
  assert.match(how, /After the first payout or the closing date Anyone can send what is left/);
  assert.match(how, /Only a successful payout of more than zero/);
  assert.match(how, /does not verify legal identity/);
  assert.match(how, /does not process bank transfers, exchange money or pay out naira/);
  const rule = FAQ.find((f) => f.id === 'who-can-send')!;
  assert.match([...rule.a, ...(rule.more ?? [])].join(' '), /only the organizer.*more than zero/s);
});
