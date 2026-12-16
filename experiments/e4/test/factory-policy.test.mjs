// Offline tests for the Prompt 11 factory sponsor policy and the D24 fixture terms. No network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { xdr, Address, Keypair, StrKey } from '@stellar/stellar-sdk';
import * as P from '../factory-policy.mjs';
import { canonicalTerms, termsHash, requiredBaseUnits, TERMS_KEYS } from '../terms.mjs';

const L = P.FACTORY_LIMITS;
const C = (n) => StrKey.encodeContract(Buffer.alloc(32, n));
const ORG = C(1);
const REC = C(2);
const NOW = 1_800_000_000;
const offer = (o = {}) => ({
  organizer: ORG,
  recipient: REC,
  token: L.token,
  deadline: BigInt(NOW + 30 * 86_400),
  terms_hash: Buffer.alloc(32, 7),
  salt: Buffer.alloc(32, 9),
  expires_at: BigInt(NOW + 2 * 86_400),
  ...o,
});

// The entry a recording simulation returns for factory.<op>(offer), signed by `by`.
function recorded(op, o, by, { sub = 0, fn } = {}) {
  const call = fn ?? P.factoryCall(op, o);
  const inv = new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(call),
    subInvocations: Array.from(
      { length: sub },
      () =>
        new xdr.SorobanAuthorizedInvocation({
          function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(call),
          subInvocations: [],
        }),
    ),
  });
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddressV2(
      new xdr.SorobanAddressCredentials({
        address: new Address(by).toScAddress(),
        nonce: 42n,
        signatureExpirationLedger: 0,
        signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: inv,
  });
}
// What a wallet returns: the same entry with a smart-account signature map.
function signedFrom(entryB64, mutate = () => {}) {
  const e = xdr.SorobanAuthorizationEntry.fromXDR(entryB64, 'base64');
  const c = e.credentials.addressV2;
  c.signature = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol('signers'),
      val: xdr.ScVal.scvBytes(Buffer.alloc(8, 1)),
    }),
  ]);
  mutate(e, c);
  return e.toXDR('base64');
}

test('offer encoding equals the factory Spec encoding (golden vector from the release wasm)', () => {
  const o = {
    organizer: 'CDDUJ6Y6K5REUWXRJUYHDJUY34B4XRBLQ62V3RETROM3YJAI2GORDFQH',
    recipient: 'CADKUSUTIXEHR4TA4DTDYMMDDLLYPMQNYKZJKCXW6SK2L53PP5RJU24M',
    token: L.token,
    deadline: 1800000000n,
    terms_hash: Buffer.alloc(32, 7),
    salt: Buffer.alloc(32, 9),
    expires_at: 1799000000n,
  };
  // contract.Spec.fromWasm(keo_factory.wasm).funcArgsToScVals('accept', { offer: o })[0], Prompt 11.
  const golden =
    'AAAAEQAAAAEAAAAHAAAADwAAAAhkZWFkbGluZQAAAAUAAAAAa0nSAAAAAA8AAAAKZXhwaXJlc19hdAAAAAAABQAAAABrOo/AAAAADwAAAAlvcmdhbml6ZXIAAAAAAAASAAAAAcdE+x5XYkpa8U0wcaaY3wPLxCuHtV3Ek4uZvCQI0Z0RAAAADwAAAAlyZWNpcGllbnQAAAAAAAASAAAAAQaqSpNFyHjyYODmPDGDGteHsg3CspUK9vSVpfdvf2KaAAAADwAAAARzYWx0AAAADQAAACAJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQAAAA8AAAAKdGVybXNfaGFzaAAAAAAADQAAACAHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwAAAA8AAAAFdG9rZW4AAAAAAAASAAAAAVBFzV7Acpp2j9WtAlBYUt9PAo3Ogw5axSIJukhIOy8B';
  assert.equal(P.offerScVal(o).toXDR('base64'), golden);
});

test('offers: approved token, smart-account parties, factory time windows', () => {
  assert.equal(P.checkOffer(offer(), NOW), true);
  assert.equal(P.checkOffer(offer({ recipient: ORG }), NOW), true, 'F5: self-collection allowed');
  const bad = [
    [{ token: C(5) }, /approved asset/],
    [{ organizer: Keypair.random().publicKey() }, /smart account/],
    [{ recipient: L.factory }, /Keo contract/],
    [{ recipient: L.token }, /approved asset|Keo contract/],
    [{ expires_at: BigInt(NOW) }, /expiry/],
    [{ expires_at: BigInt(NOW + 31 * 86_400) }, /expiry/],
    [{ deadline: BigInt(NOW) }, /deadline/],
    [{ deadline: BigInt(NOW + 6 * 365 * 86_400) }, /deadline/],
    [{ deadline: 5 }, /u64/],
    [{ salt: Buffer.alloc(31) }, /32 bytes/],
    [{ extra: 1 }, /unexpected offer fields/],
  ];
  for (const [o, re] of bad) assert.throws(() => P.checkOffer(offer(o), NOW), re);
});

test('only accept, revoke and create are sponsored, each with its own signer and fee cap', () => {
  assert.deepEqual(Object.keys(L.ops).sort(), ['accept', 'create', 'revoke']);
  for (const op of ['release', 'toString', '__proto__', 'constructor'])
    assert.throws(() => P.factoryCall(op, offer()), /not sponsored/);
  assert.equal(P.expectedSigner('accept', offer()), REC);
  assert.equal(P.expectedSigner('revoke', offer()), REC);
  assert.equal(P.expectedSigner('create', offer()), ORG);
  assert.equal(P.checkFee('accept', L.ops.accept.maxFee), true);
  assert.throws(() => P.checkFee('accept', L.ops.accept.maxFee + 1), /above the accept cap/);
  assert.throws(() => P.checkFee('create', 50_240_000_0), /cap/, 'the 50 XLM rent case is refused');
  assert.throws(() => P.checkFee('release', 1), /not sponsored/);
  const call = P.factoryCall('create', offer());
  assert.equal(Address.fromScAddress(call.contractAddress).toString(), L.factory);
});

test('recorded authorization: one entry, the right party, the exact call, no sub-invocations', () => {
  const o = offer();
  const call = P.factoryCall('accept', o);
  const ok = P.checkRecordedAuth('accept', o, call, [recorded('accept', o, REC)], 1000);
  assert.equal(ok.signer, REC);
  assert.equal(ok.expiration, 1000 + L.signatureLedgers);
  assert.equal(ok.entry.credentials.addressV2.signatureExpirationLedger, 1060);
  const refuse = (auth, re, op = 'accept') =>
    assert.throws(() => P.checkRecordedAuth(op, o, P.factoryCall(op, o), auth, 1000), re);
  refuse([], /exactly one/);
  refuse([recorded('accept', o, REC), recorded('accept', o, REC)], /exactly one/);
  refuse([recorded('accept', o, ORG)], /recipient/, 'accept');
  refuse([recorded('create', o, REC)], /organizer/, 'create');
  refuse([recorded('accept', o, REC, { sub: 1 })], /sub-invocations/);
  refuse(
    [
      recorded('accept', o, REC, {
        fn: P.factoryCall('accept', offer({ deadline: o.deadline + 1n })),
      }),
    ],
    /does not match/,
  );
  refuse([recorded('revoke', o, REC)], /does not match/, 'accept');
  const src = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: recorded('accept', o, REC).rootInvocation,
  });
  refuse([src], /source-account/);
});

test('signed entry: only the prepared entry plus a signature, before its expiry', () => {
  const o = offer();
  const { entry } = P.checkRecordedAuth(
    'accept',
    o,
    P.factoryCall('accept', o),
    [recorded('accept', o, REC)],
    1000,
  );
  const prepared = entry.toXDR('base64');
  assert.ok(P.checkSignedEntry(prepared, signedFrom(prepared), 1000));
  const refuse = (signed, re, ledger = 1000) =>
    assert.throws(() => P.checkSignedEntry(prepared, signed, ledger), re);
  refuse('AAAA', /malformed/);
  refuse(prepared, /signature map/, 1000);
  refuse(signedFrom(prepared), /expired/, 1060);
  refuse(
    signedFrom(prepared, (e, c) => (c.address = new Address(ORG).toScAddress())),
    /signer changed/,
  );
  refuse(
    signedFrom(prepared, (e, c) => (c.nonce = 43n)),
    /nonce/,
  );
  refuse(
    signedFrom(prepared, (e, c) => (c.signatureExpirationLedger = 5000)),
    /expiration changed/,
  );
  refuse(
    signedFrom(prepared, (e) => {
      e.rootInvocation.function.contractFn.args = [P.offerScVal(offer({ recipient: ORG }))];
    }),
    /differs from the prepared call/,
  );
  refuse(
    signedFrom(prepared, (e) => {
      e.rootInvocation.function.contractFn.functionName = 'create';
    }),
    /differs from the prepared call/,
  );
});

test('D24 terms: canonical, sorted, strings only; ₦2,000 at ₦1,600 per USDC is exactly 12,500,000', () => {
  assert.equal(requiredBaseUnits(2000, 1600), 12_500_000n);
  assert.equal(requiredBaseUnits(2500, 1600), 15_625_000n, 'D08 example: 1.5625 USDC');
  assert.equal(requiredBaseUnits(1, 3), 3_333_334n, 'required amounts round up');
  const doc = {
    v: '1',
    network: L.network,
    factory: L.factory,
    token: L.token,
    salt: '09'.repeat(32),
    type: 'minimum',
    amount_base: '12500000',
    entered_amount: '2000',
    entered_currency: 'NGN',
    demo_rate: '1600',
    expected_members: '10',
    goal_base: '125000000',
    deadline: '1802592000',
    title: 'Nafiu’s Wedding',
    blinding: 'ab'.repeat(32),
  };
  const c = canonicalTerms(doc);
  assert.deepEqual(Object.keys(JSON.parse(c)), TERMS_KEYS);
  assert.equal(c.includes(' :') || c.includes(': ') || c.includes(', '), false);
  assert.equal(
    termsHash({ ...doc, title: 'Nafiu’s Wedding'.normalize('NFD') }).toString('hex'),
    termsHash(doc).toString('hex'),
    'NFC normalization',
  );
  assert.notEqual(
    termsHash({ ...doc, blinding: 'cd'.repeat(32) }).toString('hex'),
    termsHash(doc).toString('hex'),
  );
  assert.throws(() => canonicalTerms({ ...doc, amount_base: '012' }), /integer/);
  assert.throws(() => canonicalTerms({ ...doc, amount_base: 12 }), /string/);
  assert.throws(() => canonicalTerms({ ...doc, salt: 'AB'.repeat(32) }), /hex/);
  assert.throws(() => canonicalTerms({ ...doc, v: '2' }), /"1"/);
  const { blinding: _b, ...missing } = doc;
  assert.throws(() => canonicalTerms(missing), /keys/);
});
