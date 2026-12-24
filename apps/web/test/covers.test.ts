import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chosenCover, suggestCover, validCover, coverUrl } from '../src/lib/covers';
test('covers follow occasion, then title, with a neutral fallback', () => {
  assert.equal(suggestCover('Class of 2009 University'), 'reunion');
  assert.equal(suggestCover('Tunde’s wedding', 'Birthday'), 'birthday');
  assert.equal(suggestCover('New school books'), 'education');
  assert.equal(suggestCover('A hospital visit'), 'care');
  assert.equal(suggestCover('Mosque renovation'), 'faith');
  assert.equal(suggestCover('Village borehole'), 'community');
  assert.equal(suggestCover('Heartfelt wishes'), 'general');
  assert.equal(chosenCover({ title: 'Wedding', cover: 'care' }), 'care');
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
