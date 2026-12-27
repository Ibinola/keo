// The landing page's job (D79): the problem first, one thing to press, each promise made once.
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

test('each question from the chat is answered beside it', () => {
  const pairs = [...html.matchAll(/<dt class="k-compare__ask.*?<\/dt><dd>(.*?)<\/dd>/gs)];
  assert.deepEqual(
    pairs.map((p) => text(p[0].split('</dt>')[0]!)),
    [
      'Dorcas Has everyone paid?',
      'Benard I sent mine yesterday.',
      'Assad Who is still outstanding?',
      'Yusuf How much have we collected?',
    ],
  );
  const answers = pairs.map((p) => text(p[1]!));
  assert.match(answers[0]!, /^Not yet\. 19 people contributed and 18 reached the minimum/);
  assert.match(answers[1]!, /^Benard Reached the minimum$/);
  assert.match(answers[2]!, /Obinna Below minimum.*Hauwa Awaiting contribution/);
  assert.match(answers[3]!, /^₦54,000 , estimated from 33\.75 test USDC/);
  assert.match(text(html), /Simulated · made-up data/);
});

test('acceptance is explained in the first step, before the lock is claimed as a rule', () => {
  const t = text(read);
  assert.match(t, /names Nafiu, who accepts before anyone can pay in/);
  // The reviewer counted the locked recipient a dozen times. Now: hero, comparison, last step.
  assert.ok((t.match(/only (ever )?(go to|pay)/g) ?? []).length <= 3);
});

test('a shared link to the landing page carries the picture', () => {
  const images = metadata.openGraph?.images as { url: string }[];
  assert.equal(images[0]!.url, SHARE_CARD.image);
});

test('the rules that left the landing page are still on How it works and in the questions', () => {
  const how = text(renderToStaticMarkup(<HowItWorks />));
  assert.match(how, /Before the closing date Only Dorcas can send the first payout/);
  assert.match(how, /After the first payout or the closing date Anyone can send what is left/);
  assert.match(how, /Only a successful payout of more than zero/);
  assert.match(how, /does not verify legal identity/);
  assert.match(how, /does not process bank transfers, exchange money or pay out naira/);
  const rule = FAQ.find((f) => f.id === 'who-can-send')!;
  assert.match([...rule.a, ...(rule.more ?? [])].join(' '), /only the organizer.*more than zero/s);
});
