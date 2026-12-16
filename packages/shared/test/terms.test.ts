import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  canonicalTerms,
  termsHashHex,
  verifyTermsCommitment,
  buildTermsV1,
  publicTermsView,
  randomHex32,
  validateOffer,
  newInvitationToken,
  hashInvitationToken,
  checkInvitation,
  tokenMatches,
} from '../src/server';
import { demoRate, KeoError } from '../src/index';
import * as e4 from '../../../experiments/e4/terms.mjs';

const code = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return (e as KeoError).code;
  }
  return null;
};

// Golden vector: the Prompt 11 Testnet offer (deployed factory CBQJTPET…, pot CDSAT4QD…). The
// hash below is the terms_hash accepted and consumed on-chain; blinding is a published test value.
const GOLDEN = {
  v: '1',
  network: 'Test SDF Network ; September 2015',
  factory: 'CBQJTPETDOARXJJMPGR6WLHH4FYO5ASCUCUZ3QKH23CTW4U4JOWWMTZ4',
  token: 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA',
  salt: '7d8fb418c2e7a1146a93401f0fe66f388d70b6cf1194f4655fdf627de7757d42',
  type: 'minimum',
  amount_base: '12500000',
  entered_amount: '2000',
  entered_currency: 'NGN',
  demo_rate: '1600',
  expected_members: '10',
  goal_base: '125000000',
  deadline: '1800008519',
  title: "Nafiu's Wedding",
  blinding: '7107ba501a9f4fe387242000e79cf6d379099cf0029f43725407105a6228a65a',
};
const GOLDEN_CANONICAL =
  '{"amount_base":"12500000","blinding":"7107ba501a9f4fe387242000e79cf6d379099cf0029f43725407105a6228a65a","deadline":"1800008519","demo_rate":"1600","entered_amount":"2000","entered_currency":"NGN","expected_members":"10","factory":"CBQJTPETDOARXJJMPGR6WLHH4FYO5ASCUCUZ3QKH23CTW4U4JOWWMTZ4","goal_base":"125000000","network":"Test SDF Network ; September 2015","salt":"7d8fb418c2e7a1146a93401f0fe66f388d70b6cf1194f4655fdf627de7757d42","title":"Nafiu\'s Wedding","token":"CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA","type":"minimum","v":"1"}';

test('golden vector: Prompt 11 deployed offer terms hash and canonical text', () => {
  assert.equal(canonicalTerms(GOLDEN), GOLDEN_CANONICAL);
  assert.equal(
    termsHashHex(GOLDEN),
    '068b31e49ab7cd6856b7efc6f8e525cfb32891f02805db588c99679d1c278a09',
  );
});

test('every committed Prompt 11 fixture recomputes to its on-chain terms_hash and matches the experiment', () => {
  const dir = new URL('../../../contracts/testnet/evidence/', import.meta.url);
  const files = readdirSync(dir).filter((f) => f.startsWith('passkey-'));
  assert.ok(files.length > 0);
  let checked = 0;
  for (const f of files) {
    const ev = JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
    for (const o of Object.values(ev.offers ?? {}) as {
      offer: { terms_hash: string };
      terms: Record<string, string>;
      canonicalTerms: string;
    }[]) {
      assert.equal(canonicalTerms(o.terms), o.canonicalTerms);
      assert.equal(termsHashHex(o.terms), o.offer.terms_hash);
      assert.equal(termsHashHex(o.terms), e4.termsHash(o.terms).toString('hex'));
      checked += 1;
    }
  }
  assert.ok(checked >= 2);
});

test('canonicalization: key order, NFC and strictness', () => {
  const shuffled = Object.fromEntries(Object.entries(GOLDEN).reverse());
  assert.equal(canonicalTerms(shuffled), GOLDEN_CANONICAL);
  const nfd = { ...GOLDEN, title: 'Café' },
    nfc = { ...GOLDEN, title: 'Café' };
  assert.equal(termsHashHex(nfd), termsHashHex(nfc));
  assert.equal(
    code(() => canonicalTerms({ ...GOLDEN, extra: 'x' })),
    'INVALID_TERMS',
  );
  assert.equal(
    code(() => canonicalTerms({ ...GOLDEN, amount_base: '012' })),
    'INVALID_TERMS',
  );
  assert.equal(
    code(() => canonicalTerms({ ...GOLDEN, amount_base: 12500000 })),
    'INVALID_TERMS',
  );
  assert.equal(
    code(() => canonicalTerms({ ...GOLDEN, salt: 'AB'.repeat(32) })),
    'INVALID_TERMS',
  );
  assert.equal(
    code(() => canonicalTerms({ ...GOLDEN, v: '2' })),
    'INVALID_TERMS',
  );
  assert.equal(
    code(() => canonicalTerms({ ...GOLDEN, type: 'weekly' })),
    'INVALID_TERMS',
  );
  assert.notEqual(termsHashHex({ ...GOLDEN, title: 'x' }), termsHashHex(GOLDEN));
});

test('stored terms are verified against the commitment; any change is refused', () => {
  const h = termsHashHex(GOLDEN);
  verifyTermsCommitment(GOLDEN, h);
  assert.equal(
    code(() => verifyTermsCommitment({ ...GOLDEN, deadline: '1800008520' }, h)),
    'TERMS_MISMATCH',
  );
  assert.equal(
    code(() => verifyTermsCommitment(GOLDEN, 'zz')),
    'TERMS_MISMATCH',
  );
});

test('buildTermsV1: private blinding is separate from the public salt and never in the public view', () => {
  const salt = randomHex32(),
    blinding = randomHex32();
  assert.notEqual(salt, blinding);
  const input = {
    network: GOLDEN.network,
    factory: GOLDEN.factory,
    token: GOLDEN.token,
    type: 'minimum' as const,
    amountBase: 12_500_000n,
    enteredWhole: 2000n,
    enteredCurrency: 'NGN' as const,
    rate: demoRate('NGN', '2026-12-16T00:00:00.000Z'),
    expectedMembers: 20,
    goalBase: 0n,
    deadline: 1_800_000_000,
    title: 'Test',
    salt,
    blinding,
  };
  const doc = buildTermsV1(input);
  assert.equal(doc.demo_rate, '1600');
  assert.ok(!('blinding' in publicTermsView(doc)));
  assert.ok(!Object.keys(doc).some((k) => /name|phone|email|member_list/.test(k)));
  assert.equal(
    code(() => buildTermsV1({ ...input, blinding: salt })),
    'INVALID_TERMS',
  );
  // Fractional rates cannot be committed under v1 (D36); nothing is silently rounded.
  assert.equal(
    code(() =>
      buildTermsV1({
        ...input,
        rate: demoRate('GBP', '2026-12-16T00:00:00.000Z'),
        enteredCurrency: 'GBP',
      }),
    ),
    'INVALID_TERMS',
  );
});

test('offer validation mirrors the sponsor policy', () => {
  const now = 1_797_000_000;
  const offer = {
    organizer: 'C' + 'A'.repeat(55),
    recipient: 'C' + 'B'.repeat(55),
    token: GOLDEN.token,
    deadline: BigInt(now + 86_400),
    expires_at: BigInt(now + 3600),
    salt: 'a'.repeat(64),
    terms_hash: 'b'.repeat(64),
  };
  validateOffer(offer, now, GOLDEN.token);
  validateOffer({ ...offer, recipient: offer.organizer }, now, GOLDEN.token); // self-collection (D32)
  assert.equal(
    code(() => validateOffer({ ...offer, token: 'C' + 'Z'.repeat(55) }, now, GOLDEN.token)),
    'INVALID_TERMS',
  );
  assert.equal(
    code(() => validateOffer({ ...offer, expires_at: BigInt(now - 1) }, now, GOLDEN.token)),
    'INVALID_TERMS',
  );
  assert.equal(
    code(() =>
      validateOffer({ ...offer, expires_at: BigInt(now + 31 * 86_400) }, now, GOLDEN.token),
    ),
    'INVALID_TERMS',
  );
  assert.equal(
    code(() => validateOffer({ ...offer, organizer: 'G' + 'A'.repeat(55) }, now, GOLDEN.token)),
    'INVALID_TERMS',
  );
});

test('invitation tokens: high entropy, stored hashed, expiring, single use', () => {
  const a = newInvitationToken(),
    b = newInvitationToken();
  assert.notEqual(a.token, b.token);
  assert.equal(a.token.length, 43); // 32 bytes, base64url
  assert.notEqual(a.tokenHash, a.token);
  assert.equal(a.tokenHash, hashInvitationToken(a.token));
  assert.equal(tokenMatches(a.token, a.tokenHash), true);
  assert.equal(tokenMatches(b.token, a.tokenHash), false);
  assert.equal(tokenMatches('short', a.tokenHash), false);
  const now = new Date('2026-12-16T12:00:00Z');
  const row = {
    tokenHash: a.tokenHash,
    expiresAt: new Date('2026-12-17T12:00:00Z'),
    revokedAt: null,
    consumedAt: null,
  };
  checkInvitation(a.token, row, now);
  assert.equal(
    code(() => checkInvitation(a.token, { ...row, expiresAt: now }, now)),
    'INVITATION_EXPIRED',
  );
  assert.equal(
    code(() => checkInvitation(a.token, { ...row, consumedAt: now }, now)),
    'INVITATION_INVALID',
  );
  assert.equal(
    code(() => checkInvitation(a.token, { ...row, revokedAt: now }, now)),
    'INVITATION_INVALID',
  );
  assert.equal(
    code(() => checkInvitation(b.token, row, now)),
    'INVITATION_INVALID',
  );
});
