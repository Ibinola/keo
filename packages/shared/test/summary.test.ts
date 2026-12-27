// K16, D70: the WhatsApp progress message. Exact text per type, and what must never be in it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CIRCLE_TESTNET_USDC,
  computeAccounting,
  sep11,
  whatsappSummary,
  type CollectionType,
  type SummaryInput,
} from '../src/index';

const POT = `C${'A'.repeat(55)}`;
const U = 10_000_000n;

/** Payments as [member number, or null for one nobody can be credited with, amount]. */
function summary(
  type: CollectionType,
  payments: [string | null, bigint][],
  over: Partial<SummaryInput> = {},
  o: { released?: bigint; names?: string[]; goal?: bigint; expected?: number } = {},
) {
  const names = o.names ?? ['Yusuf', 'Benard', 'Halima'];
  const accounting = computeAccounting({
    terms: {
      type,
      asset: CIRCLE_TESTNET_USDC,
      amountBase: type === 'flexible' ? null : 2n * U,
      goalBase: o.goal ?? null,
      expectedMembers: o.expected ?? 4,
    },
    pot: POT,
    members: names.map((name, i) => ({ memberNumber: String(i + 1), name })),
    transfers: payments.map(([m, amount], i) => ({
      id: `e${i}`,
      name: 'transfer',
      to: POT,
      contractId: CIRCLE_TESTNET_USDC.contractId,
      asset: sep11(CIRCLE_TESTNET_USDC),
      muxed: m === null ? null : { type: 'ScValU64', value: m },
      amount,
    })),
    releases: o.released ? [{ id: 'r', amountBase: o.released }] : [],
  });
  return whatsappSummary({
    title: 'Aso ebi',
    accounting,
    asset: CIRCLE_TESTNET_USDC,
    recipientName: 'Nafiu',
    closes: '15 Jun 2027, 18:00 WAT',
    closed: false,
    paused: false,
    checked: '23 Dec 2026, 14:05 WAT',
    stale: false,
    ...over,
  });
}

const FOOT = `
Collection closes: 15 Jun 2027, 18:00 WAT.
Last checked: 23 Dec 2026, 14:05 WAT.
Keo test version: this is test money with no real value.`;

test('fixed: repeat payments count once per person, a part payment is counted, no amounts', () => {
  const text = summary(
    'fixed',
    [
      ['1', U],
      ['1', U],
      ['2', U / 2n],
    ],
    {},
    { released: 2n * U },
  );
  assert.equal(
    text,
    `*Aso ebi*
2 people have contributed so far.
1 person has paid in full.
1 person has paid part.
Joined and still to pay: Benard, Halima.
4 contributors expected.

Total collected: 2.50 test USDC.
Already sent to Nafiu: 2.00 test USDC.
${FOOT}`,
  );
  assert.ok(!text.includes('0.50') && !text.includes('1.50'), 'no individual amount');
});

test('the expected number is its own line, whether fewer, exactly as many or more paid (D78)', () => {
  const all: [string, bigint][] = [
    ['1', 2n * U],
    ['2', 2n * U],
    ['3', 2n * U],
  ];
  for (const type of ['fixed', 'minimum', 'flexible'] as const)
    for (const expected of [2, 3, 4]) {
      const text = summary(type, all, {}, { expected });
      assert.match(text, /^3 people have contributed so far\.$/m);
      assert.match(text, new RegExp(`^${expected} contributors expected\\.$`, 'm'));
      assert.ok(!/\d+ of \d+|out of|more than expected|everyone/i.test(text), text);
    }
  assert.match(summary('fixed', all, {}, { expected: 1 }), /^1 contributor expected\.$/m);
});

test('as many paid as expected, and somebody who joined has not: nothing says all is paid (D78)', () => {
  const paid: [string, bigint][] = [
    ['1', 2n * U],
    ['2', U],
    ['3', 2n * U],
  ];
  const names = ['Yusuf', 'Benard', 'Halima', 'Hauwa'];
  const lines = (type: CollectionType, over: Partial<SummaryInput> = {}) =>
    summary(type, paid, over, { expected: 3, names }).split('\n').slice(1, 6);
  assert.deepEqual(lines('fixed'), [
    '3 people have contributed so far.',
    '2 people have paid in full.',
    '1 person has paid part.',
    'Joined and still to pay: Benard, Hauwa.',
    '3 contributors expected.',
  ]);
  // Minimum and Flexible: no name, and nothing that points at whoever joined and gave nothing.
  assert.deepEqual(lines('minimum').slice(0, 4), [
    '3 people have contributed so far.',
    '2 people have reached the minimum.',
    '3 contributors expected.',
    '',
  ]);
  assert.deepEqual(lines('flexible').slice(0, 3), [
    '3 people have contributed so far.',
    '3 contributors expected.',
    '',
  ]);
  for (const type of ['minimum', 'flexible'] as const) {
    const text = summary(type, paid, {}, { expected: 3, names });
    for (const n of names) assert.ok(!text.includes(n), text);
    assert.ok(!/joined|still to pay|\b4\b/i.test(text), text);
  }
});

test('minimum: counts and totals, no names, no individual amount', () => {
  assert.equal(
    summary(
      'minimum',
      [
        ['1', 3n * U],
        ['2', U / 4n],
      ],
      {},
      { goal: 10n * U },
    ),
    `*Aso ebi*
2 people have contributed so far.
1 person has reached the minimum.
4 contributors expected.

Total collected: 3.25 test USDC.
Goal: 10.00 test USDC (a target, not a requirement).
${FOOT}`,
  );
});

test('flexible: counts and totals only', () => {
  assert.equal(
    summary('flexible', [
      ['1', 3n * U],
      ['2', 1n],
    ]),
    `*Aso ebi*
2 people have contributed so far.
4 contributors expected.

Total collected: 3.0000001 test USDC.
${FOOT}`,
  );
});

test('one contributor to a Minimum or Flexible collection: no figure gives their amount away', () => {
  for (const type of ['minimum', 'flexible'] as const) {
    const text = summary(type, [['1', 37n * U]], {}, { released: 37n * U });
    assert.match(text, /^1 person has contributed so far\.$/m);
    assert.match(text, /The total is not shown while only one person has contributed/);
    assert.ok(!/37|₦|Already sent|Total collected/.test(text), text);
  }
  // Fixed asks everyone for the same known amount, so its total stays.
  assert.match(summary('fixed', [['1', 2n * U]]), /Total collected: 2\.00 test USDC/);
});

test('empty, closed, stale and uncredited money are each said plainly', () => {
  assert.match(summary('flexible', []), /^No contributions yet\.\n4 contributors expected\.$/m);
  const closed = summary('fixed', [], { closed: true });
  assert.match(closed, /^Nobody contributed\.\n4 contributors expected\.$/m);
  assert.match(closed, /^Collection closed: /m);
  assert.ok(!closed.includes('still to pay'), 'nobody is chased after closing');
  assert.match(summary('minimum', [], { stale: true }), /WAT\. Newer payments may be missing\.$/m);
  // Money nobody can be credited with is in the total, as on the page, and names no one.
  const loose = summary('flexible', [[null, U]]);
  assert.match(loose, /^0 people have contributed so far\.$/m);
  assert.match(loose, /Total collected: 1\.00 test USDC/);
});

test('paused: says so and chases nobody; resumed is as before; closed wins (F15)', () => {
  const pays: [string, bigint][] = [
    ['1', 2n * U],
    ['2', U / 2n],
  ];
  const running = summary('fixed', pays);
  assert.match(running, /^Joined and still to pay: Benard, Halima\.$/m);
  assert.ok(!/paused/i.test(running));
  assert.equal(
    summary('fixed', pays, { paused: true }),
    `*Aso ebi*
2 people have contributed so far.
1 person has paid in full.
1 person has paid part.
4 contributors expected.
Contributions through Keo are paused for now. People can still join.

Total collected: 2.50 test USDC.
${FOOT}`,
  );
  const line = /^Contributions through Keo are paused for now\. People can still join\.$/m;
  for (const type of ['minimum', 'flexible'] as const) {
    assert.match(summary(type, pays, { paused: true }), line);
    // Every other line is the same, so the pause gives nothing away and hides nothing.
    assert.equal(
      summary(type, pays, { paused: true }).replace(/^Contributions through Keo.*\n/m, ''),
      summary(type, pays),
    );
    const alone = summary(type, [['1', 37n * U]], { paused: true, stale: true });
    assert.match(alone, line);
    assert.match(alone, /The total is not shown while only one person has contributed/);
    assert.match(alone, /Newer payments may be missing\.$/m);
    assert.ok(!alone.includes('37'), alone);
  }
  assert.match(summary('flexible', [], { paused: true }), line);
  for (const type of ['fixed', 'minimum', 'flexible'] as const)
    assert.equal(
      summary(type, pays, { closed: true, paused: true }),
      summary(type, pays, { closed: true }),
    );
});

test('titles and names cannot carry links, addresses, hashes, ids or formatting', () => {
  const uuid = '7a93f762-4a7f-470a-abec-4410e55c2313';
  const hash = 'a47d3a723b00139498aaa68bd997240db3f9738895df45591c0cbea97025a9da';
  const text = summary(
    'fixed',
    [],
    { title: `*Party*\u202e ${POT} https://keo.example/invite/abc` },
    { names: [`Ada ${uuid}`, 'www.evil.example', `Bola\n${hash}`, 'evil.example/c/x1', '***'] },
  );
  for (const bad of [POT, uuid, hash, 'http', 'evil', '/c/', '/invite', '\u202e'])
    assert.ok(!text.includes(bad), `${bad} in ${text}`);
  assert.ok(text.startsWith('*Party [removed] [removed]*\n'), text);
  assert.match(text, /pay: Ada \[removed\], \[removed\], Bola \[removed\], \[removed\], someone\./);
  assert.match(
    summary('fixed', [], { title: "Dr. Ngozi's 60th & Adé's send-off 🎉 24/7" }),
    /^\*Dr\. Ngozi's 60th & Adé's send-off 🎉 24\/7\*$/m,
  );
});

test('sharing removes bare domains and links or codes joined by formatting cleanup', () => {
  const title = 'Party givewithkeo.com keo*.example/c/abc';
  const text = summary(
    'fixed',
    [],
    { title },
    { names: ['Ada ' + 'a'.repeat(16) + '*' + 'b'.repeat(16)] },
  );
  assert.ok(text.startsWith('*Party [removed] [removed]*'), text);
  assert.match(text, /Ada \[removed\]/);
});

test('a long list of names is cut, and says so', () => {
  const names = Array.from({ length: 25 }, (_, i) => `Member${i + 1}`);
  assert.match(summary('fixed', [], {}, { names }), /Member20 and 5 more\.$/m);
});
