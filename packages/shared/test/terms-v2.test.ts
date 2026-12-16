import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  canonicalTermsV2,
  canonicalTermsAny,
  deriveTermsV2,
  termsHashAnyHex,
  termsHashBytesV2,
  verifyCanonicalText,
  assertTermsMatchSource,
  publicTermsView,
  validateOffer,
  buildTermsV1,
  randomHex32,
  type TermsSource,
} from '../src/server';
import {
  DISPLAY_CURRENCIES,
  KeoError,
  CIRCLE_TESTNET_USDC,
  demoRate,
  enterRequiredAmount,
  makeRate,
  parseMinor,
  viewInCurrency,
  type CollectionType,
  type DisplayCurrency,
} from '../src/index';

const FACTORY = 'CBQJTPETDOARXJJMPGR6WLHH4FYO5ASCUCUZ3QKH23CTW4U4JOWWMTZ4';
const AT = '2026-12-16T00:00:00.000Z';
const SALT = '01'.repeat(32);
const BLIND = '02'.repeat(32);

const code = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return (e as KeoError).code;
  }
  return null;
};

interface Vector {
  name: string;
  currency: DisplayCurrency;
  rate: string;
  entered: string;
  type: CollectionType;
  amountBase: string;
  canonical: string;
  hash: string;
}
const { vectors } = JSON.parse(
  readFileSync(new URL('./vectors/terms-v2.json', import.meta.url), 'utf8'),
) as { vectors: Vector[] };

const sourceOf = (v: Pick<Vector, 'currency' | 'rate' | 'entered' | 'type'>): TermsSource => {
  const rate = makeRate(v.currency, v.rate, { source: 'demo', label: 'x', capturedAt: AT });
  const flexible = v.type === 'flexible';
  const enteredMinor = flexible ? 0n : parseMinor(v.entered.replace('.00', ''));
  return {
    network: 'testnet',
    type: v.type,
    title: "Nafiu's Wedding",
    amountBase: flexible ? null : enteredFor(enteredMinor, rate),
    goalBase: flexible ? null : 125_000_000n,
    expectedMembers: 10,
    deadlineUnix: 1_800_000_000,
    tokenContract: CIRCLE_TESTNET_USDC.contractId,
    tokenDecimals: 7,
    factoryContract: FACTORY,
    enteredMinor,
    enteredCurrency: v.currency,
    rate,
  };
};
const enteredFor = (minor: bigint, rate: ReturnType<typeof makeRate>) =>
  enterRequiredAmount(minor, rate.currency, rate, 7).settlementBase;

test('V2 vectors (generated independently in Python): all four currencies, rounding boundaries, canonical bytes and hash', () => {
  assert.equal(vectors.length, 9);
  assert.deepEqual(new Set(vectors.map((v) => v.currency)), new Set(DISPLAY_CURRENCIES));
  for (const v of vectors) {
    const src = sourceOf(v);
    const doc = deriveTermsV2(src, { salt: SALT, blinding: BLIND });
    assert.equal(doc.amount_base, v.amountBase, v.name);
    assert.equal(canonicalTermsV2(doc), v.canonical, v.name);
    assert.equal(termsHashAnyHex(doc), v.hash, v.name);
    // Stored text verifies, and verifies as the same document.
    assert.deepEqual(verifyCanonicalText(v.canonical, v.hash), doc);
    assertTermsMatchSource(doc, src, 'TERMS_MISMATCH');
  }
  const by = (n: string) => vectors.find((v) => v.name === n)!;
  assert.equal(by('gbp-one-pence').amountBase, '125000'); // £0.01 at 0.80 = 0.0125 units
  assert.equal(by('eur-one-cent').amountBase, '108696'); // 108,695.65… rounded UP (D08)
  assert.equal(by('ngn-one-kobo').amountBase, '63'); // 62.5 rounded UP
  assert.equal(by('ngn-six-decimal-rate').amountBase, '15508461');
});

test('V2 commits to a 32-byte hash, so the deployed bytes32 terms commitment accepts it unchanged', () => {
  for (const v of vectors) {
    const doc = JSON.parse(v.canonical) as Record<string, string>;
    assert.equal(termsHashBytesV2(doc).length, 32);
    const now = 1_700_000_000;
    validateOffer(
      {
        organizer: FACTORY,
        recipient: CIRCLE_TESTNET_USDC.contractId,
        token: CIRCLE_TESTNET_USDC.contractId,
        deadline: BigInt(now + 86_400),
        expires_at: BigInt(now + 3_600),
        salt: doc.salt as string,
        terms_hash: v.hash,
      },
      now,
      CIRCLE_TESTNET_USDC.contractId,
    );
  }
});

test('V1 stays byte-compatible: golden Prompt 11 vector still verifies through the generic verifier', () => {
  const canonical =
    '{"amount_base":"12500000","blinding":"7107ba501a9f4fe387242000e79cf6d379099cf0029f43725407105a6228a65a","deadline":"1800008519","demo_rate":"1600","entered_amount":"2000","entered_currency":"NGN","expected_members":"10","factory":"CBQJTPETDOARXJJMPGR6WLHH4FYO5ASCUCUZ3QKH23CTW4U4JOWWMTZ4","goal_base":"125000000","network":"Test SDF Network ; September 2015","salt":"7d8fb418c2e7a1146a93401f0fe66f388d70b6cf1194f4655fdf627de7757d42","title":"Nafiu\'s Wedding","token":"CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA","type":"minimum","v":"1"}';
  const hash = '068b31e49ab7cd6856b7efc6f8e525cfb32891f02805db588c99679d1c278a09';
  const doc = verifyCanonicalText(canonical, hash);
  assert.equal(doc.v, '1');
  assert.equal(canonicalTermsAny(doc as unknown as Record<string, unknown>), canonical);
  // Its economic fields still agree with the persisted facts that produced it.
  assertTermsMatchSource(
    doc as unknown as Record<string, unknown>,
    {
      ...sourceOf({ currency: 'NGN', rate: '1600', entered: '2000', type: 'minimum' }),
      deadlineUnix: 1_800_008_519,
    },
    'TERMS_MISMATCH',
  );
});

test('tampering is detected: edited value, reordered keys, whitespace, wrong hash, un-normalised text', () => {
  const v = vectors[0]!;
  const t = (s: string) => code(() => verifyCanonicalText(s, v.hash));
  assert.equal(
    t(v.canonical.replace('"entered_minor":"200000"', '"entered_minor":"200001"')),
    'TERMS_MISMATCH',
  );
  const reordered = JSON.stringify(
    Object.fromEntries(Object.entries(JSON.parse(v.canonical)).reverse()),
  );
  assert.equal(t(reordered), 'TERMS_MISMATCH');
  assert.equal(t(v.canonical.replace(',"blinding"', ', "blinding"')), 'TERMS_MISMATCH');
  assert.equal(
    code(() => verifyCanonicalText(v.canonical, '00'.repeat(32))),
    'TERMS_MISMATCH',
  );
  assert.equal(
    code(() => verifyCanonicalText(v.canonical, 'nothex')),
    'TERMS_MISMATCH',
  );
  assert.equal(t('not json'), 'TERMS_MISMATCH');
  // A decomposed (NFD) title is not canonical text even though it renders the same.
  const nfd = v.canonical.replace("Nafiu's Wedding", 'Café'.normalize('NFD'));
  assert.equal(
    code(() => verifyCanonicalText(nfd, termsHashAnyHex(JSON.parse(nfd)))),
    'TERMS_MISMATCH',
  );
});

test('the Prompt 12 defect: ₦2,000 (1.25 USDC) can no longer carry USD 10,000 at rate 1', () => {
  const src = sourceOf({ currency: 'NGN', rate: '1600', entered: '2000', type: 'minimum' });
  assert.equal(src.amountBase, 12_500_000n);
  // A document whose entry and rate do not imply its own settlement amount is not valid at all.
  const lie = {
    ...JSON.parse(vectors[0]!.canonical),
    entered_minor: '1000000',
    entered_currency: 'USD',
    rate_micro: '1000000',
  };
  assert.equal(
    code(() => canonicalTermsV2(lie)),
    'INVALID_TERMS',
  );
  // A self-consistent document about something else is not THIS collection's terms.
  const other = JSON.parse(vectors.find((x) => x.name === 'usd')!.canonical);
  assert.equal(
    code(() => assertTermsMatchSource(other, src)),
    'INVALID_TERMS',
  );
  assert.equal(
    code(() => assertTermsMatchSource(other, src, 'TERMS_MISMATCH')),
    'TERMS_MISMATCH',
  );
  // The same lie dressed as v1 (whole-number fields) is caught against the persisted facts.
  const v1lie = {
    v: '1',
    network: 'Test SDF Network ; September 2015',
    factory: FACTORY,
    token: CIRCLE_TESTNET_USDC.contractId,
    salt: SALT,
    type: 'minimum',
    amount_base: '12500000',
    entered_amount: '10000',
    entered_currency: 'USD',
    demo_rate: '1',
    expected_members: '10',
    goal_base: '125000000',
    deadline: '1800000000',
    title: "Nafiu's Wedding",
    blinding: BLIND,
  };
  assert.equal(
    code(() => assertTermsMatchSource(v1lie, src, 'TERMS_MISMATCH')),
    'TERMS_MISMATCH',
  );
});

test('every committed field is checked against the collection', () => {
  const v = vectors.find((x) => x.name === 'gbp')!;
  const src = sourceOf(v);
  const base = JSON.parse(v.canonical) as Record<string, string>;
  const mutate: Record<string, string> = {
    factory: CIRCLE_TESTNET_USDC.contractId,
    token: FACTORY,
    type: 'fixed',
    goal_base: '1',
    expected_members: '11',
    deadline: '1800000001',
    title: 'Another title',
    rate_captured_at: '2026-12-17T00:00:00.000Z',
    rate_source: 'manual',
    network: 'Public Global Stellar Network ; September 2015',
  };
  for (const [k, val] of Object.entries(mutate)) {
    const c = code(() => assertTermsMatchSource({ ...base, [k]: val }, src));
    assert.ok(c === 'INVALID_TERMS', `${k} -> ${c}`);
  }
  assert.equal(
    code(() => assertTermsMatchSource(base, src)),
    null,
  );
  // Persisted data that is itself inconsistent cannot produce terms.
  assert.equal(
    code(() => deriveTermsV2({ ...src, amountBase: 12_500_001n }, { salt: SALT, blinding: BLIND })),
    'INVALID_TERMS',
  );
  assert.equal(
    code(() =>
      deriveTermsV2({ ...src, rate: demoRate('EUR', AT) }, { salt: SALT, blinding: BLIND }),
    ),
    'INVALID_TERMS',
  );
  assert.equal(
    code(() => deriveTermsV2({ ...src, type: 'flexible' }, { salt: SALT, blinding: BLIND })),
    'INVALID_TERMS',
  );
});

test('salt is public, blinding is private and distinct; neither leaks personal data', () => {
  const doc = deriveTermsV2(
    sourceOf({ currency: 'NGN', rate: '1600', entered: '2000', type: 'minimum' }),
    {
      salt: SALT,
      blinding: BLIND,
    },
  );
  assert.ok(!('blinding' in publicTermsView(doc)));
  assert.equal(publicTermsView(doc).salt, SALT);
  assert.equal(
    code(() => deriveTermsV2(sourceOf(vectors[0]!), { salt: SALT, blinding: SALT })),
    'INVALID_TERMS',
  );
  assert.notEqual(randomHex32(), randomHex32());
  assert.ok(!/(^|_)(name|email|phone|user|wallet)(_|$)/i.test(Object.keys(doc).join(',')));
  assert.ok(!Object.values(doc).some((x) => x.includes('@')));
});

test('title rules: NFC normalisation, control characters, lone surrogates, length', () => {
  const src = sourceOf(vectors[0]!);
  const d = (title: string) => () =>
    deriveTermsV2({ ...src, title }, { salt: SALT, blinding: BLIND });
  const a = deriveTermsV2({ ...src, title: 'Café' }, { salt: SALT, blinding: BLIND });
  const b = deriveTermsV2({ ...src, title: 'Café' }, { salt: SALT, blinding: BLIND });
  assert.equal(termsHashAnyHex(a), termsHashAnyHex(b)); // same text, same commitment
  assert.equal(code(d('bad\u0000title')), 'INVALID_TERMS');
  assert.equal(code(d('bad\ud800title')), 'INVALID_TERMS');
  assert.equal(code(d('   ')), 'INVALID_TERMS');
  assert.equal(code(d('x'.repeat(121))), 'INVALID_TERMS');
  assert.equal(code(d('x'.repeat(120))), null);
  assert.equal(code(d('Ọmọ Ọlá 🎉')), null);
});

test('every currency and contribution type derives valid terms; display currency never changes them', () => {
  const types: CollectionType[] = ['fixed', 'minimum', 'flexible'];
  for (const currency of DISPLAY_CURRENCIES)
    for (const type of types) {
      const rate = demoRate(currency, AT);
      const flexible = type === 'flexible';
      const enteredMinor = flexible ? 0n : parseMinor('1,000.50');
      const entered = flexible ? null : enterRequiredAmount(enteredMinor, currency, rate, 7);
      const src: TermsSource = {
        ...sourceOf({ currency, rate: '1', entered: '1', type }),
        amountBase: entered?.settlementBase ?? null,
        enteredMinor,
        enteredCurrency: currency,
        rate,
        goalBase: null,
      };
      const doc = deriveTermsV2(src, { salt: SALT, blinding: BLIND });
      const before = termsHashAnyHex(doc);
      for (const view of DISPLAY_CURRENCIES)
        if (entered) viewInCurrency(entered.settlementBase, demoRate(view, AT), 7);
      assert.equal(termsHashAnyHex(doc), before, `${currency} ${type}`);
      assert.equal(doc.entered_currency, currency);
      assert.equal(doc.settlement_decimals, '7');
    }
});

test('V1 can still be built for evidence, but only whole-number entries (GBP and EUR need V2)', () => {
  const mk = (currency: DisplayCurrency) =>
    buildTermsV1({
      network: 'Test SDF Network ; September 2015',
      factory: FACTORY,
      token: CIRCLE_TESTNET_USDC.contractId,
      type: 'minimum',
      amountBase: 12_500_000n,
      enteredWhole: 1n,
      enteredCurrency: currency,
      rate: demoRate(currency, AT),
      expectedMembers: 5,
      goalBase: 0n,
      deadline: 1_800_000_000,
      title: 't',
      salt: SALT,
      blinding: BLIND,
    });
  assert.equal(
    code(() => mk('NGN')),
    null,
  );
  assert.equal(
    code(() => mk('GBP')),
    'INVALID_TERMS',
  );
  assert.equal(
    code(() => mk('EUR')),
    'INVALID_TERMS',
  );
});
