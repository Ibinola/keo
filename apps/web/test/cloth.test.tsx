import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { clothFor } from '@keo/shared';
import { Loom } from '../src/components/practice/Loom';

function picture(people: number, closed = false, sent = false, own = false) {
  return renderToStaticMarkup(<Loom people={people} closed={closed} sent={sent} own={own} />);
}

test('the frame fills monotonically and earlier strips roll up without losing the count', () => {
  let previous = 0;
  for (let people = 0; people <= 30; people++) {
    const m = clothFor({ people, closed: false, own: false, sent: false });
    assert.equal(m.form, 'loom');
    assert.equal(m.visible, Math.min(people, 28));
    assert.equal(m.visible + m.wound, people);
    assert.ok(m.length >= previous && m.length < 1);
    if (people > 0 && people <= 28) assert.ok(m.length > previous);
    previous = m.length;
  }
  const html = picture(5000);
  assert.equal(html.match(/data-pattern=/g)?.length, 28);
  assert.match(html, /5000 people contributed/);
  assert.match(html, /aria-hidden="true"/);
  assert.doesNotMatch(html, /progressbar|<progress/);
});

test('only confirmation marks one strip and closing stitches the edge independently', () => {
  assert.doesNotMatch(picture(0, false, false, true), /data-pattern=/);
  assert.doesNotMatch(picture(3), /data-pattern="own"/);
  const html = picture(3, true, false, true);
  assert.equal(html.match(/data-pattern="own"/g)?.length, 1);
  assert.match(html, /stitched edge/);
  assert.match(html, /data-closed="true"/);
  assert.doesNotMatch(html, /k-loom-gift/);
});

test('after payout the entire figure stays identical across viewers, late payments and closing', () => {
  const gift = picture(1, false, true);
  assert.match(gift, /k-loom-gift/);
  assert.doesNotMatch(gift, /data-pattern|data-closed|data-rolled/);
  for (const closed of [true, false])
    for (const own of [true, false]) assert.equal(picture(30, closed, true, own), gift);
});

test('the hanging strips switch to narrow artwork and reserve coral for confirmation', () => {
  assert.match(picture(11), /loom\/strip-1.webp/);
  assert.match(picture(11), /loom\/fringe-1.webp/);
  assert.match(picture(12), /loom\/thin-1.webp/);
  assert.match(picture(29), /data-rolled="true".*loom\/thin-10.webp/);
  assert.doesNotMatch(picture(28), /thin-2\.webp/);
  assert.match(picture(28, false, false, true), /thin-2\.webp/);
});

test('long names fit the recipient tag without using a title alone', () => {
  const tag = (recipient: string) =>
    renderToStaticMarkup(
      <Loom people={2} closed={false} sent={false} own={false} recipient={recipient} />,
    );
  assert.match(tag('Amaka Okafor Eze'), />Amaka</);
  assert.match(tag('Dr. Adewale Adebayo'), />Recipient</);
});
