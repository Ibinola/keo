import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chosenCover, suggestCover, validCover, coverUrl } from '../src/lib/covers';
test('titles never suggest a cover without a specific occasion', () => {
  for (const title of [
    'A hospital visit',
    'Mosque renovation',
    'Church offering',
    'Class of 2009 University',
    'New school books',
    'Village borehole',
    'Wedding',
    'Birthday',
  ]) {
    for (const occasion of ['', 'Other', 'Family support', 'Group gift', 'constructor']) {
      const input = { title, occasion };
      assert.equal(chosenCover(input), 'general', title);
    }
  }
});

test('explicit occasions suggest covers and saved choices take priority', () => {
  assert.equal(suggestCover('Wedding'), 'wedding');
  assert.equal(suggestCover('Birthday'), 'birthday');
  assert.equal(suggestCover('Medical support'), 'care');
  assert.equal(suggestCover('Community project'), 'community');
  const input = { title: 'A hospital visit', occasion: 'Birthday' };
  assert.equal(chosenCover(input), 'birthday');
  for (const cover of [
    'care',
    'faith',
    'general',
    'data:image/jpeg;base64,/9j/' + 'A'.repeat(100),
  ]) {
    assert.equal(chosenCover({ ...input, cover }), cover);
  }
  assert.equal(chosenCover({ ...input, cover: 'invalid' }), 'birthday');
});

test('covers cannot load external URLs, markup or oversized input', () => {
  for (const bad of [
    'constructor',
    '__proto__',
    'https://example.com',
    'data:image/svg+xml,<svg/>',
    'data:image/jpeg;base64,/9j/' + 'A'.repeat(23000),
  ]) {
    assert.equal(validCover(bad), false);
    assert.equal(coverUrl(bad), '/brand/covers/general.svg');
  }
});
