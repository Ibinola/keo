// Prompt 11: sponsor policy for the approved factory operations (accept, revoke, create), extending
// the E5 policy narrowly. Pure functions: no network, no keys, no clock (callers pass `now` and the
// latest ledger), so every rule is tested offline (test/factory-policy.test.mjs).
//
// The client never supplies a host function or an envelope. It names an operation and an offer the
// sponsor already holds; the sponsor builds the invocation itself, records the single authorization
// entry it expects, and later accepts back only that entry with a signature added.
import { xdr, Address, StrKey, nativeToScVal } from '@stellar/stellar-sdk';

export const FACTORY_LIMITS = Object.freeze({
  network: 'Test SDF Network ; September 2015',
  factory: 'CBQJTPETDOARXJJMPGR6WLHH4FYO5ASCUCUZ3QKH23CTW4U4JOWWMTZ4', // D30, verified Prompt 10
  token: 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA', // Circle testnet USDC
  accountWasmHash: 'c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1', // OZ stellar-accounts v0.8.0
  // Who must authorize each operation, and the sponsor's total fee cap per transaction (stroops).
  // Caps from enforce-mode simulation with a passkey signature (accept: min resource fee 1,423,848
  // stroops, Prompt 11 debug run) and the 09B create cost (1.15 XLM without code rent): about 2x
  // observed. The 50 XLM storage-rent case (F3) is refused, never absorbed; extend TTLs separately.
  ops: {
    accept: { signer: 'recipient', maxFee: 3_000_000 }, // 0.3 XLM
    revoke: { signer: 'recipient', maxFee: 3_000_000 }, // 0.3 XLM
    create: { signer: 'organizer', maxFee: 30_000_000 }, // 3 XLM
  },
  maxOfferSeconds: 30 * 86_400, // factory rule: expires_at <= now + 30 days
  maxDeadlineSeconds: 5 * 365 * 86_400, // factory rule: deadline <= now + 5 years
  signatureLedgers: 60, // signature validity the sponsor sets: about 5 minutes
});

export class Rejected extends Error {}
const no = (msg) => {
  throw new Rejected(msg);
};
const hex32 = (v, name) => {
  const b = Buffer.isBuffer(v) || v instanceof Uint8Array ? Buffer.from(v) : null;
  if (!b || b.length !== 32) no(`${name} must be 32 bytes`);
  return b;
};
const u64 = (v, name) => {
  if (typeof v !== 'bigint' || v < 0n || v >= 2n ** 64n) no(`${name} must be a u64 bigint`);
  return v;
};

/**
 * Validates an offer for sponsorship. Both parties must be smart accounts (C addresses); the
 * sponsor checks their deployed code separately. Organizer and recipient may be the same account
 * (F5): the contract still requires that account's own stored acceptance.
 */
export function checkOffer(offer, now, limits = FACTORY_LIMITS) {
  if (!offer || typeof offer !== 'object') no('offer required');
  const keys = Object.keys(offer).sort().join(',');
  if (keys !== 'deadline,expires_at,organizer,recipient,salt,terms_hash,token')
    no(`unexpected offer fields: ${keys}`);
  for (const k of ['organizer', 'recipient'])
    if (typeof offer[k] !== 'string' || !StrKey.isValidContract(offer[k]))
      no(`${k} must be a smart account (C address)`);
  if (offer.token !== limits.token) no('settlement token is not the approved asset');
  for (const k of ['organizer', 'recipient'])
    if ([limits.factory, limits.token].includes(offer[k])) no(`${k} cannot be a Keo contract`);
  hex32(offer.salt, 'salt');
  hex32(offer.terms_hash, 'terms_hash');
  const t = BigInt(now);
  const exp = u64(offer.expires_at, 'expires_at');
  const dl = u64(offer.deadline, 'deadline');
  if (exp <= t || exp > t + BigInt(limits.maxOfferSeconds)) no('offer expiry outside 30 days');
  if (dl <= t || dl > t + BigInt(limits.maxDeadlineSeconds)) no('deadline outside 5 years');
  return true;
}

/** The factory's `Offer` contracttype as ScVal: a map with symbol keys in sorted order. */
export function offerScVal(o) {
  const sym = (k) => xdr.ScVal.scvSymbol(k);
  const e = (k, v) => new xdr.ScMapEntry({ key: sym(k), val: v });
  return xdr.ScVal.scvMap([
    e('deadline', nativeToScVal(o.deadline, { type: 'u64' })),
    e('expires_at', nativeToScVal(o.expires_at, { type: 'u64' })),
    e('organizer', new Address(o.organizer).toScVal()),
    e('recipient', new Address(o.recipient).toScVal()),
    e('salt', xdr.ScVal.scvBytes(Buffer.from(o.salt))),
    e('terms_hash', xdr.ScVal.scvBytes(Buffer.from(o.terms_hash))),
    e('token', new Address(o.token).toScVal()),
  ]);
}

/** The exact contract call the sponsor submits: `factory.<op>(offer)`, nothing else. */
export function factoryCall(op, offer, limits = FACTORY_LIMITS) {
  if (!Object.hasOwn(limits.ops, op)) no(`operation ${op} is not sponsored`);
  return new xdr.InvokeContractArgs({
    contractAddress: new Address(limits.factory).toScAddress(),
    functionName: op,
    args: [offerScVal(offer)],
  });
}
export const hostFunction = (call) => xdr.HostFunction.hostFunctionTypeInvokeContract(call);
export const expectedSigner = (op, offer, limits = FACTORY_LIMITS) => offer[limits.ops[op].signer];

// Address credentials: V1, or V2 as smart-account-kit 0.11 produces on Protocol 30.
function addressCreds(entry) {
  const c = entry.credentials;
  if (c.type === 'sorobanCredentialsSourceAccount')
    no('source-account credentials are refused: the sponsor never authorizes calls');
  if (c.type === 'sorobanCredentialsAddress') return c.address;
  if (c.type === 'sorobanCredentialsAddressV2') return c.addressV2;
  no(`unsupported credential type ${c.type}`);
}

/**
 * Checks the authorization a recording simulation asks for: exactly one address-credential entry,
 * from the party the operation needs, whose root invocation is exactly the call, with no
 * sub-invocations. Returns the entry with the sponsor's signature-expiration ledger set.
 */
export function checkRecordedAuth(op, offer, call, auth, latestLedger, limits = FACTORY_LIMITS) {
  if (auth.length !== 1) no(`expected exactly one authorization entry, got ${auth.length}`);
  const [entry] = auth;
  const creds = addressCreds(entry);
  const signer = Address.fromScAddress(creds.address).toString();
  if (signer !== expectedSigner(op, offer, limits))
    no(`authorization must come from the ${limits.ops[op].signer}`);
  const root = entry.rootInvocation;
  if (root.subInvocations.length) no('sub-invocations are refused');
  const fn = root.function;
  if (
    fn.type !== 'sorobanAuthorizedFunctionTypeContractFn' ||
    fn.contractFn.toXDR('base64') !== call.toXDR('base64')
  )
    no('authorization does not match the call');
  creds.signatureExpirationLedger = latestLedger + limits.signatureLedgers;
  return {
    entry,
    signer,
    nonce: String(creds.nonce),
    expiration: creds.signatureExpirationLedger,
  };
}

/**
 * Checks a signed entry returned by the wallet against the entry the sponsor prepared: same
 * credential kind, address, nonce, expiration and root invocation; a non-empty smart-account
 * signature map; not expired at `latestLedger`. Anything else is refused before simulation.
 */
export function checkSignedEntry(preparedB64, signedB64, latestLedger) {
  let prepared, signed;
  try {
    prepared = xdr.SorobanAuthorizationEntry.fromXDR(preparedB64, 'base64');
    signed = xdr.SorobanAuthorizationEntry.fromXDR(signedB64, 'base64');
  } catch {
    no('malformed authorization entry');
  }
  if (signed.credentials.type !== prepared.credentials.type) no('credential kind changed');
  const p = addressCreds(prepared);
  const s = addressCreds(signed);
  if (s.address.toXDR('base64') !== p.address.toXDR('base64')) no('signer changed');
  if (String(s.nonce) !== String(p.nonce)) no('nonce changed');
  if (s.signatureExpirationLedger !== p.signatureExpirationLedger)
    no('signature expiration changed');
  if (s.signatureExpirationLedger <= latestLedger) no('signature expired');
  if (signed.rootInvocation.toXDR('base64') !== prepared.rootInvocation.toXDR('base64'))
    no('signed invocation differs from the prepared call');
  if (s.signature.type !== 'scvMap' || !(s.signature.map ?? []).length)
    no('expected a smart-account signature map');
  return signed;
}

/** Fee check after the sponsor's own enforce-mode simulation. */
export function checkFee(op, totalFee, limits = FACTORY_LIMITS) {
  const cap = limits.ops[op]?.maxFee;
  if (cap == null) no(`operation ${op} is not sponsored`);
  if (Number(totalFee) > cap) no(`fee ${totalFee} above the ${op} cap ${cap}`);
  return true;
}
