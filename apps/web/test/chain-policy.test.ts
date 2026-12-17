// Prompt 15: sponsor policy and Stellar encodings, checked offline against the real Prompt 11
// Testnet transactions (test/vectors/p11-transactions.json: Horizon envelopes, public data). The
// rebuilt deployment and the rebuilt passkey signature must equal what the chain accepted
// byte for byte, and the auth digest must equal the challenge the real passkey signed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Address, Keypair, scValToNative, TransactionBuilder, xdr } from '@stellar/stellar-sdk';
import { KeoError } from '@keo/shared';
import {
  CHAIN,
  addressCreds,
  authDigest,
  checkDeployAuth,
  checkFee,
  checkOffer,
  checkRecordedAuth,
  checkSignedEntry,
  compactSignature,
  coseToUncompressed,
  deployFunction,
  factoryCall,
  offerDigest,
  signedEntry,
  walletAddress,
  withCreds,
  type Offer,
} from '../src/server/chain/policy';
import { SoftAuthenticator } from './softauthn';

const V = JSON.parse(
  readFileSync(new URL('./vectors/p11-transactions.json', import.meta.url), 'utf8'),
) as { network: string; txs: Record<string, { envelope: string }> };

type HostOp = { func: xdr.HostFunction; auth: xdr.SorobanAuthorizationEntry[] };
const hostOp = (name: string): HostOp => {
  const tx = TransactionBuilder.fromXDR(V.txs[name]!.envelope, V.network) as unknown as {
    operations: HostOp[];
  };
  return tx.operations[0]!;
};
const codeOf = (f: () => unknown): string | null => {
  try {
    f();
  } catch (e) {
    return e instanceof KeoError ? `${e.code}:${e.detail}` : String(e);
  }
  return null;
};
const bytes = (v: xdr.ScVal | undefined): Buffer => {
  if (v?.type !== 'scvBytes') throw new Error('not bytes');
  return Buffer.from(v.bytes.toBytes());
};
const mapOf = (v: xdr.ScVal | undefined): xdr.ScMapEntry[] => {
  if (v?.type !== 'scvMap' || !v.map) throw new Error('not a map');
  return v.map;
};
const vecOf = (v: xdr.ScVal | undefined): xdr.ScVal[] => {
  if (v?.type !== 'scvVec' || !v.vec) throw new Error('not a vec');
  return v.vec;
};
const invoke = (f: xdr.HostFunction) => {
  if (f.type !== 'hostFunctionTypeInvokeContract') throw new Error('not a call');
  return f.invokeContract;
};

function offerOf(v: xdr.ScVal): Offer {
  const n = scValToNative(v) as Record<string, unknown>;
  return {
    organizer: n.organizer as string,
    recipient: n.recipient as string,
    token: n.token as string,
    deadline: n.deadline as bigint,
    termsHash: Buffer.from(n.terms_hash as Uint8Array).toString('hex'),
    salt: Buffer.from(n.salt as Uint8Array).toString('hex'),
    expiresAt: n.expires_at as bigint,
  };
}
/** The prepared form of a real signed entry: same entry, signature void. */
const unsigned = (e: xdr.SorobanAuthorizationEntry) =>
  withCreds(e, { signature: xdr.ScVal.scvVoid() });

test('wallet deployment: rebuilt from public key and credential ID equals the Prompt 11 deployments', () => {
  for (const [name, address] of [
    ['dorcasDeploy', 'CDGAEZA2INMSTLTWYJA7YKKM7QT54XCFZR744CAXRXONLGDZIEUX4W7F'],
    ['nafiuDeploy', 'CBNUCIJQG6QMSE3XMND5HYSVDEA23H2I23IO7NYGL334WCIFYAYNCEX7'],
  ] as const) {
    const { func, auth } = hostOp(name);
    if (func.type !== 'hostFunctionTypeCreateContractV2') throw new Error('not a deployment');
    const signer = vecOf(vecOf(func.createContractV2.constructorArgs[0])[0]);
    const data = bytes(signer[2]);
    const pub = data.subarray(0, 65);
    const credId = data.subarray(65);
    assert.equal(deployFunction(pub, credId).toXDR('base64'), func.toXDR('base64'));
    assert.equal(walletAddress(credId), address);
    // The E5 policy accepts the real deployer authorization and nothing else.
    checkDeployAuth(func, auth);
    assert.match(codeOf(() => checkDeployAuth(func, [])) ?? '', /exactly one/);
    const other = deployFunction(pub, Buffer.from('another credential'));
    assert.match(codeOf(() => checkDeployAuth(other, auth)) ?? '', /does not match/);
  }
});

test('passkey signature: digest equals the signed challenge and the rebuilt entry equals the chain', () => {
  const { func, auth } = hostOp('accept');
  const call = invoke(func);
  const offer = offerOf(call.args[0]!);
  assert.equal(
    offerDigest(offer),
    'e0dbb8f129464bf58cc86bfa5953e93eef1af5f8c08b2c324df5661e16b45669',
  );
  assert.equal(factoryCall('factory.accept', offer).toXDR('base64'), call.toXDR('base64'));
  const real = auth[0]!;
  const creds = addressCreds(real);
  const payload = mapOf(creds.signature);
  assert.deepEqual(
    vecOf(payload[0]!.val).map((v) => (v.type === 'scvU32' ? v.u32 : -1)),
    [0],
  );
  const signerEntry = mapOf(payload[1]!.val)[0]!;
  const sig = mapOf(xdr.ScVal.fromXDR(bytes(signerEntry.val)));
  const authData = bytes(sig[0]!.val);
  const clientData = bytes(sig[1]!.val);
  const compact = bytes(sig[2]!.val);
  const expiration = creds.signatureExpirationLedger;

  const prepared = unsigned(real);
  const digest = authDigest(prepared, expiration, V.network);
  const challenge = JSON.parse(clientData.toString('utf8')).challenge as string;
  assert.equal(digest.toString('base64url'), challenge);

  // DER form of the real (already low-S) signature, as a browser returns it.
  const derInt = (b: Buffer) => {
    let v = b;
    while (v.length > 1 && v[0] === 0 && !((v[1] as number) & 0x80)) v = v.subarray(1);
    if ((v[0] as number) & 0x80) v = Buffer.concat([Buffer.from([0]), v]);
    return Buffer.concat([Buffer.from([2, v.length]), v]);
  };
  const body = Buffer.concat([derInt(compact.subarray(0, 32)), derInt(compact.subarray(32))]);
  const der = Buffer.concat([Buffer.from([0x30, body.length]), body]);
  const rebuilt = signedEntry(prepared.toXDR('base64'), signerEntry.key, {
    authenticatorData: authData,
    clientDataJSON: clientData,
    signatureDer: der,
  });
  assert.equal(rebuilt.toXDR('base64'), real.toXDR('base64'));
  checkSignedEntry(prepared.toXDR('base64'), rebuilt, expiration - 1);
  assert.match(
    codeOf(() => checkSignedEntry(prepared.toXDR('base64'), rebuilt, expiration)) ?? '',
    /APPROVAL_EXPIRED/,
  );
  // The recorded-auth check accepts this shape from the recipient only, for this call only.
  assert.equal(
    checkRecordedAuth('factory.accept', offer, call, [prepared], 100).signer,
    offer.recipient,
  );
  assert.match(
    codeOf(() =>
      checkRecordedAuth(
        'factory.create',
        offer,
        factoryCall('factory.create', offer),
        [prepared],
        100,
      ),
    ) ?? '',
    /organizer/,
  );
  assert.match(
    codeOf(() =>
      checkRecordedAuth(
        'factory.accept',
        offer,
        factoryCall('factory.revoke', offer),
        [prepared],
        100,
      ),
    ) ?? '',
    /does not match/,
  );
  assert.match(
    codeOf(() => checkRecordedAuth('factory.accept', offer, call, [prepared, prepared], 100)) ?? '',
    /exactly one/,
  );
});

test('signed entries: any change to the prepared entry is refused', () => {
  const { func, auth } = hostOp('create');
  const offer = offerOf(invoke(func).args[0]!);
  const real = auth[0]!;
  const preparedB64 = unsigned(real).toXDR('base64');
  const exp = addressCreds(real).signatureExpirationLedger;
  const rebuild = (
    u: Partial<{ nonce: bigint; address: xdr.ScAddress; exp: number; sig: xdr.ScVal }>,
  ) => {
    const c = addressCreds(real);
    return new xdr.SorobanAuthorizationEntry({
      credentials: xdr.SorobanCredentials.sorobanCredentialsAddressV2(
        new xdr.SorobanAddressCredentials({
          address: u.address ?? c.address,
          nonce: u.nonce ?? c.nonce,
          signatureExpirationLedger: u.exp ?? c.signatureExpirationLedger,
          signature: u.sig ?? c.signature,
        }),
      ),
      rootInvocation: real.rootInvocation,
    });
  };
  const check = (e: xdr.SorobanAuthorizationEntry) =>
    codeOf(() => checkSignedEntry(preparedB64, e, exp - 1));
  assert.equal(real.credentials.type, 'sorobanCredentialsAddressV2');
  assert.equal(check(real), null);
  assert.match(check(rebuild({ nonce: 5n })) ?? '', /nonce/);
  assert.match(check(rebuild({ exp: exp + 100 })) ?? '', /expiration/);
  assert.match(
    check(rebuild({ address: new Address(offer.recipient).toScAddress() })) ?? '',
    /signer changed/,
  );
  assert.match(check(rebuild({ sig: xdr.ScVal.scvVoid() })) ?? '', /signature map/);
  const otherCall = new xdr.SorobanAuthorizationEntry({
    credentials: real.credentials,
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        factoryCall('factory.revoke', offer),
      ),
      subInvocations: [],
    }),
  });
  assert.match(check(otherCall) ?? '', /differs/);
  // Source-account credentials would make the sponsor authorize the call.
  const src = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: real.rootInvocation,
  });
  assert.match(
    codeOf(() =>
      checkRecordedAuth('factory.create', offer, factoryCall('factory.create', offer), [src], 1),
    ) ?? '',
    /source-account/,
  );
});

test('offers, fees and signatures: factory rules, caps and low-S', () => {
  const now = 1_800_000_000;
  const C = (seed: number) => Address.contract(Buffer.alloc(32, seed)).toString();
  const ok: Offer = {
    organizer: C(1),
    recipient: C(2),
    token: CHAIN.token,
    deadline: BigInt(now + 86_400),
    termsHash: 'ab'.repeat(32),
    salt: 'cd'.repeat(32),
    expiresAt: BigInt(now + 3600),
  };
  assert.equal(
    codeOf(() => checkOffer(ok, now)),
    null,
  );
  assert.equal(
    codeOf(() => checkOffer({ ...ok, recipient: ok.organizer }, now)),
    null,
  ); // D32
  const bad: [Partial<Offer>, RegExp][] = [
    [{ token: C(9) }, /approved asset/],
    [{ recipient: Keypair.random().publicKey() }, /smart account/],
    [{ organizer: CHAIN.factory }, /Keo contract/],
    [{ expiresAt: BigInt(now) }, /expiry/],
    [{ expiresAt: BigInt(now + 31 * 86_400) }, /expiry/],
    [{ deadline: BigInt(now) }, /deadline/],
    [{ termsHash: 'zz' }, /32 bytes/],
  ];
  for (const [patch, re] of bad)
    assert.match(codeOf(() => checkOffer({ ...ok, ...patch }, now)) ?? '', re);
  assert.equal(
    codeOf(() => checkFee(3_000_000, '3000000')),
    null,
  );
  assert.match(codeOf(() => checkFee(3_000_000, '3000001')) ?? '', /POLICY_REJECTED/);
  // High S is normalised to low S; malformed DER is refused.
  const n = BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551');
  const hi = (n - 5n).toString(16).padStart(64, '0');
  const der = Buffer.from(`30450220${'01'.repeat(32)}022100${hi}`, 'hex');
  assert.equal(
    compactSignature(der).subarray(32).toString('hex'),
    5n.toString(16).padStart(64, '0'),
  );
  assert.match(
    codeOf(() => compactSignature(Buffer.from('3006020101020101ff', 'hex'))) ?? '',
    /malformed/,
  );
});

test('COSE keys: ES256 P-256 only', () => {
  const a = new SoftAuthenticator();
  const cose = a.coseKey();
  const raw = coseToUncompressed(cose);
  assert.equal(raw.length, 65);
  assert.equal(raw[0], 4);
  const tampered = Buffer.from(cose);
  tampered[tampered.indexOf(0x26)] = 0x27; // alg -7 -> -8
  assert.match(codeOf(() => coseToUncompressed(tampered)) ?? '', /POLICY_REJECTED/);
});
