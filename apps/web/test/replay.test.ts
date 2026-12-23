import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REALITY } from '../src/lib/about';
import { RECORDS, replaySteps, stepIndex } from '../src/lib/replay';
import { sourceText } from '../src/components/ui/SourceLabel';

const root = join(import.meta.dirname, '../../..');
const read = (p: string) => readFileSync(join(root, p));

test('the evidence package is unchanged: every file matches the hash in its README', () => {
  const pinned: Record<string, string> = {
    'verified.json': '3bb6e2f9bab92f1be295c4d1bda73a9ef393e5737c63ac3da19a4ff2f82818ee',
    'index.json': 'cba74a95234c3889701fa32afc486caceb510864d621336769e4b2fa8576fb47',
    'archive.json': '92cd0d9d8471026a9c940742d8b9d8cfbe3159fad836a81e8e25b363ef9ee280',
    'check.cjs': '07fe1a8da2f9259d0a6138c1907252056bdc54ca7dc0a9661d71474fac74aaf2',
    'evidence.test.cjs': 'e68d59a778a07ec5670cea3265ac11d5a324d134d979bb0b8457ee60020446ef',
    'VERIFY.md': '7b62db6500b51c0443d49477b9e93088eb070fcf715c22ca4d638e4fcd42abf2',
  };
  const readme = read('evidence/replay/README.md').toString();
  for (const [file, sha] of Object.entries(pinned)) {
    const actual = createHash('sha256')
      .update(read(`evidence/replay/${file}`))
      .digest('hex');
    assert.equal(actual, sha, file);
    assert.ok(readme.includes(sha), `${file} in the README`);
  }
});

test('eight steps, one per recorded transaction, with facts taken from the records', () => {
  const steps = replaySteps();
  assert.equal(steps.length, 8);
  assert.deepEqual(new Set(steps.map((s) => s.hash)), new Set(RECORDS.map((r) => r.hash)));
  assert.deepEqual(
    steps.map((s) => s.amount),
    [null, null, ...Array<string>(6).fill('1.00 test USDC')],
  );
  const by = (name: string) => steps.find((s) => s.name === name)!.facts;
  assert.deepEqual(by('A · Contribution'), [{ term: 'Member number', detail: '1' }]);
  assert.deepEqual(by('C · Second payout'), [
    { term: 'Payout number', detail: '2' },
    { term: 'Total paid out', detail: '3.50 test USDC' },
  ]);
  assert.equal(steps[0]!.when, '21 Dec 2026, 23:27 WAT');
});

test('the step in the address is bounded', () => {
  assert.deepEqual(
    ['1', '8', '0', '9', '-1', 'x', '1.5', undefined, ['2']].map((s) => stepIndex(s, 8)),
    [0, 7, 0, 0, 0, 0, 0, 0, 0],
  );
});

test('the README and the About page tell the same story, with the same transactions', () => {
  const readme = read('README.md').toString();
  const rows = readme
    .split('\n')
    .filter((l) => l.startsWith('|'))
    .map((l) => l.split('|').map((c) => c.trim()));
  for (const r of REALITY)
    assert.ok(
      rows.some((c) => c[1] === r.what && c[2] === sourceText(r.source) && c[3] === r.detail),
      `README row for “${r.what}”`,
    );
  for (const r of RECORDS) assert.ok(readme.includes(`/tx/${r.hash}`), r.name);
});
