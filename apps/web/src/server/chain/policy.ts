// Sponsor policy and Stellar encodings for the product (Prompt 15). Ported from the proven Prompt 11
// harness (experiments/e4/factory-policy.mjs, policy.mjs) and smart-account-kit 0.11.1's signing
// format. Pure: no network, no keys, no clock (callers pass ledger facts), so every rule is tested
// offline (test/chain-policy.test.ts) and checked against vectors produced by the kit itself.
//
// The client never supplies a host function, an authorization tree or an envelope. The server
// builds exactly one of the approved calls, records the single authorization entry it expects,
// and later accepts back only WebAuthn assertion fields for that entry (D18, D35).
import { createHash } from 'node:crypto';
import {
  Address,
  StrKey,
  buildAuthorizationEntryPreimage,
  hash,
  Keypair,
  nativeToScVal,
  xdr,
} from '@stellar/stellar-sdk';
import { KeoError } from '@keo/shared';

export interface ChainConstants {
  network: string;
  factory: string;
  /** The approved factory executable (D30). */
  factoryWasmHash: string;
  /** Ledger of the factory's deployment transaction: the factory stream never starts earlier. */
  factoryLedger: number;
  potWasmHash: string;
  token: string;
  /** The settlement asset as its SEP-11 string, and its confirmed precision. */
  tokenAsset: string;
  tokenDecimals: number;
  accountWasmHash: string;
  webauthnVerifier: string;
}
export const CHAIN: ChainConstants = Object.freeze({
  network: 'Test SDF Network ; September 2015',
  // D30, verified in Prompts 09B, 10 and 11.
  factory: 'CBQJTPETDOARXJJMPGR6WLHH4FYO5ASCUCUZ3QKH23CTW4U4JOWWMTZ4',
  factoryWasmHash: 'e818826658460d01826377ccd4754ceae3d140465dc21201a141354f9eb8d5a5',
  factoryLedger: 6_277_377, // docs/deployment.md, deploy factory
  potWasmHash: '3d54961efd9312e25e32bb7ac60a503a06eb3ce129b0a4badc6b2bd329b48200',
  token: 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA', // Circle testnet USDC
  tokenAsset: 'USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
  tokenDecimals: 7,
  // OpenZeppelin stellar-accounts v0.8.0 (digest scheme preimage-v1) and its WebAuthn verifier,
  // the pair Prompt 11 proved with real passkeys.
  accountWasmHash: 'c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1',
  webauthnVerifier: 'CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F',
});

/** smart-account-kit's shared, sign-only deployer: seed sha256("openzeppelin-smart-account-kit"). */
export const DEPLOYER = Keypair.fromRawEd25519Seed(
  createHash('sha256').update('openzeppelin-smart-account-kit', 'utf8').digest(),
);

export type FactoryOp = 'factory.accept' | 'factory.revoke' | 'factory.create';
export const FACTORY_OPS: Record<
  FactoryOp,
  { fn: 'accept' | 'revoke' | 'create'; signer: 'recipient' | 'organizer'; maxFee: number }
> = {
  // D35 caps (stroops): about 2x the enforce-mode passkey simulations of Prompt 11. The 50 XLM
  // storage-rent case (F3) is refused, never absorbed.
  'factory.accept': { fn: 'accept', signer: 'recipient', maxFee: 3_000_000 },
  'factory.revoke': { fn: 'revoke', signer: 'recipient', maxFee: 3_000_000 },
  'factory.create': { fn: 'create', signer: 'organizer', maxFee: 30_000_000 },
};
/** D18/E5 wallet deployment cap (0.11 XLM); Prompt 11 deployments cost 426,370 stroops. */
export const DEPLOY_MAX_FEE = 1_100_000;
/** USDC transfer from the treasury (grant); paid by the treasury, not the sponsor (D19). */
export const GRANT_MAX_FEE = 1_000_000;
/** Signature validity the sponsor sets: about 5 minutes (D35). */
export const SIGNATURE_LEDGERS = 60;
export const MAX_OFFER_SECONDS = 30 * 86_400; // factory MAX_ACCEPT_WINDOW
export const MAX_DEADLINE_SECONDS = 5 * 366 * 86_400; // factory MAX_DURATION
export const TX_TIMEOUT_SECONDS = 60;
/** Fresh wallets hold one signer in the default context rule, id 0. */
export const DEFAULT_CONTEXT_RULES = [0];

const no = (detail: string): never => {
  throw new KeoError('POLICY_REJECTED', detail);
};
const HEX32 = /^[0-9a-f]{64}$/;

export interface Offer {
  organizer: string;
  recipient: string;
  token: string;
  deadline: bigint;
  termsHash: string; // hex
  salt: string; // hex
  expiresAt: bigint;
}

/** Offer rules the factory enforces, checked before any simulation (and again by the contract). */
export function checkOffer(o: Offer, nowUnix: number, c: ChainConstants = CHAIN): void {
  for (const k of ['organizer', 'recipient'] as const)
    if (!StrKey.isValidContract(o[k])) no(`${k} must be a smart account`);
  if (o.token !== c.token) no('settlement token is not the approved asset');
  for (const k of ['organizer', 'recipient'] as const)
    if (o[k] === c.factory || o[k] === c.token) no(`${k} cannot be a Keo contract`);
  if (!HEX32.test(o.termsHash) || !HEX32.test(o.salt)) no('terms hash and salt must be 32 bytes');
  const t = BigInt(nowUnix);
  if (o.expiresAt <= t || o.expiresAt > t + BigInt(MAX_OFFER_SECONDS))
    no('offer expiry outside 30 days');
  if (o.deadline <= t || o.deadline > t + BigInt(MAX_DEADLINE_SECONDS))
    no('deadline outside 5 years');
}

/** The factory's `Offer` contracttype: an ScMap with symbol keys in sorted order. */
export function offerScVal(o: Offer): xdr.ScVal {
  const e = (k: string, v: xdr.ScVal) =>
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val: v });
  return xdr.ScVal.scvMap([
    e('deadline', nativeToScVal(o.deadline, { type: 'u64' })),
    e('expires_at', nativeToScVal(o.expiresAt, { type: 'u64' })),
    e('organizer', new Address(o.organizer).toScVal()),
    e('recipient', new Address(o.recipient).toScVal()),
    e('salt', xdr.ScVal.scvBytes(Buffer.from(o.salt, 'hex'))),
    e('terms_hash', xdr.ScVal.scvBytes(Buffer.from(o.termsHash, 'hex'))),
    e('token', new Address(o.token).toScVal()),
  ]);
}

/** Factory `digest`: sha256("keo:factory:offer:v1" || factory address XDR || offer XDR). */
export function offerDigest(o: Offer, c: ChainConstants = CHAIN): string {
  return createHash('sha256')
    .update(Buffer.from('keo:factory:offer:v1'))
    .update(new Address(c.factory).toScVal().toXDR())
    .update(offerScVal(o).toXDR())
    .digest('hex');
}

/** The exact contract call the sponsor submits: `factory.<fn>(offer)`, nothing else. */
export function factoryCall(op: FactoryOp, o: Offer, c: ChainConstants = CHAIN) {
  const spec = FACTORY_OPS[op] ?? no(`operation ${op} is not sponsored`);
  return new xdr.InvokeContractArgs({
    contractAddress: new Address(c.factory).toScAddress(),
    functionName: spec.fn,
    args: [offerScVal(o)],
  });
}

export const expectedSigner = (op: FactoryOp, o: Offer): string => o[FACTORY_OPS[op].signer];

type AddressCreds = xdr.SorobanAddressCredentials;
export function addressCreds(entry: xdr.SorobanAuthorizationEntry): AddressCreds {
  const c = entry.credentials;
  if (c.type === 'sorobanCredentialsSourceAccount')
    no('source-account credentials are refused: the sponsor never authorizes calls');
  if (c.type === 'sorobanCredentialsAddress') return c.address;
  if (c.type === 'sorobanCredentialsAddressV2') return c.addressV2;
  return no(`unsupported credential type ${c.type}`);
}
const credsAddress = (e: xdr.SorobanAuthorizationEntry) =>
  Address.fromScAddress(addressCreds(e).address).toString();

/** XDR values are immutable: a copy of the entry with new expiry and/or signature, same variant. */
export function withCreds(
  entry: xdr.SorobanAuthorizationEntry,
  u: { signatureExpirationLedger?: number; signature?: xdr.ScVal },
): xdr.SorobanAuthorizationEntry {
  const cur = addressCreds(entry);
  const next = new xdr.SorobanAddressCredentials({
    address: cur.address,
    nonce: cur.nonce,
    signatureExpirationLedger: u.signatureExpirationLedger ?? cur.signatureExpirationLedger,
    signature: u.signature ?? cur.signature,
  });
  const credentials =
    entry.credentials.type === 'sorobanCredentialsAddressV2'
      ? xdr.SorobanCredentials.sorobanCredentialsAddressV2(next)
      : xdr.SorobanCredentials.sorobanCredentialsAddress(next);
  return new xdr.SorobanAuthorizationEntry({ credentials, rootInvocation: entry.rootInvocation });
}
const b64 = (v: { toXDR(f: 'base64'): string }) => v.toXDR('base64');

/**
 * The recording simulation must ask for exactly one address-credential entry, from the party the
 * operation needs, whose root invocation is exactly the call, with no sub-invocations. Returns
 * the entry with the sponsor's signature expiry set.
 */
export function checkRecordedAuth(
  op: FactoryOp,
  o: Offer,
  call: xdr.InvokeContractArgs,
  auth: xdr.SorobanAuthorizationEntry[],
  latestLedger: number,
): { entry: xdr.SorobanAuthorizationEntry; signer: string; expiration: number } {
  if (auth.length !== 1) no(`expected exactly one authorization entry, got ${auth.length}`);
  const recorded = auth[0] as xdr.SorobanAuthorizationEntry;
  const signer = credsAddress(recorded);
  if (signer !== expectedSigner(op, o))
    no(`authorization must come from the ${FACTORY_OPS[op].signer}`);
  const root = recorded.rootInvocation;
  if (root.subInvocations.length) no('sub-invocations are refused');
  const fn = root.function;
  if (fn.type !== 'sorobanAuthorizedFunctionTypeContractFn' || b64(fn.contractFn) !== b64(call))
    no('authorization does not match the call');
  const expiration = latestLedger + SIGNATURE_LEDGERS;
  const entry = withCreds(recorded, {
    signatureExpirationLedger: expiration,
    signature: xdr.ScVal.scvVoid(),
  });
  return { entry, signer, expiration };
}

// ---------------------------------------------------------------- passkey signature (OZ v0.8)

/** preimage-v1 auth digest: sha256(AuthDigestPreimage{account, context_rule_ids, signature_payload}). */
export function authDigest(
  entry: xdr.SorobanAuthorizationEntry,
  expiration: number,
  network: string,
  contextRuleIds: number[] = DEFAULT_CONTEXT_RULES,
): Buffer {
  const payload = hash(buildAuthorizationEntryPreimage(entry, expiration, network).toXDR());
  const preimage = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol('account'),
      val: xdr.ScVal.scvAddress(new Address(credsAddress(entry)).toScAddress()),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol('context_rule_ids'),
      val: xdr.ScVal.scvVec(contextRuleIds.map((id) => xdr.ScVal.scvU32(id))),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol('signature_payload'),
      val: xdr.ScVal.scvBytes(payload),
    }),
  ]);
  return Buffer.from(hash(preimage.toXDR()));
}

/** WebAuthn key data the verifier stores: 65-byte uncompressed P-256 key followed by the credential ID. */
export const keyData = (publicKey65: Buffer, credentialId: Buffer) => {
  if (publicKey65.length !== 65 || publicKey65[0] !== 4)
    no('public key must be uncompressed P-256');
  return Buffer.concat([publicKey65, credentialId]);
};

/** The smart-account signer key: `External(verifier, key data)`. */
export const externalSigner = (verifier: string, data: Buffer) =>
  xdr.ScVal.scvVec([
    xdr.ScVal.scvSymbol('External'),
    xdr.ScVal.scvAddress(new Address(verifier).toScAddress()),
    xdr.ScVal.scvBytes(data),
  ]);

const P256_N = BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551');

/** DER ECDSA (as WebAuthn returns it) to 64-byte r||s with low S, as Stellar's verifier needs. */
export function compactSignature(der: Buffer): Buffer {
  const bad = (why: string): never => no(`malformed signature: ${why}`);
  if (der.length < 8 || der[0] !== 0x30 || der[1] !== der.length - 2) bad('sequence');
  if (der[2] !== 0x02) bad('r tag');
  const rLen = der[3] as number;
  if (rLen < 1 || rLen > 33) bad('r length');
  const sTag = 4 + rLen;
  if (der[sTag] !== 0x02) bad('s tag');
  const sLen = der[sTag + 1] as number;
  if (sLen < 1 || sLen > 33 || sTag + 2 + sLen !== der.length) bad('s length');
  const int = (b: Buffer) => {
    if ((b[0] as number) & 0x80) bad('negative');
    if (b.length > 1 && b[0] === 0 && !((b[1] as number) & 0x80)) bad('padding');
    return BigInt(`0x${b.toString('hex')}`);
  };
  const r = int(der.subarray(4, 4 + rLen));
  let s = int(der.subarray(sTag + 2));
  if (r < 1n || r >= P256_N || s < 1n || s >= P256_N) bad('range');
  if (s > P256_N / 2n) s = P256_N - s;
  const pad = (n: bigint) => Buffer.from(n.toString(16).padStart(64, '0'), 'hex');
  return Buffer.concat([pad(r), pad(s)]);
}

export interface Assertion {
  authenticatorData: Buffer;
  clientDataJSON: Buffer;
  signatureDer: Buffer;
}

/**
 * The signed entry: the prepared entry with an OZ AuthPayload signature
 * `{ context_rule_ids, signers: { External(verifier, key data): WebAuthnSigData XDR } }`.
 */
export function signedEntry(
  preparedB64: string,
  signer: xdr.ScVal,
  a: Assertion,
  contextRuleIds: number[] = DEFAULT_CONTEXT_RULES,
): xdr.SorobanAuthorizationEntry {
  const entry = xdr.SorobanAuthorizationEntry.fromXDR(preparedB64, 'base64');
  const sig = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol('authenticator_data'),
      val: xdr.ScVal.scvBytes(a.authenticatorData),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol('client_data'),
      val: xdr.ScVal.scvBytes(a.clientDataJSON),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol('signature'),
      val: xdr.ScVal.scvBytes(compactSignature(a.signatureDer)),
    }),
  ]).toXDR();
  return withCreds(entry, {
    signature: xdr.ScVal.scvMap([
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol('context_rule_ids'),
        val: xdr.ScVal.scvVec(contextRuleIds.map((id) => xdr.ScVal.scvU32(id))),
      }),
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol('signers'),
        val: xdr.ScVal.scvMap([new xdr.ScMapEntry({ key: signer, val: xdr.ScVal.scvBytes(sig) })]),
      }),
    ]),
  });
}

/**
 * Checks the signed entry against the prepared one: same credential kind, address, nonce, expiry
 * and root invocation, a non-empty signature map, and not expired at `latestLedger`.
 */
export function checkSignedEntry(
  preparedB64: string,
  signed: xdr.SorobanAuthorizationEntry,
  latestLedger: number,
): void {
  const prepared = xdr.SorobanAuthorizationEntry.fromXDR(preparedB64, 'base64');
  if (signed.credentials.type !== prepared.credentials.type) no('credential kind changed');
  const p = addressCreds(prepared);
  const s = addressCreds(signed);
  if (b64(s.address) !== b64(p.address)) no('signer changed');
  if (String(s.nonce) !== String(p.nonce)) no('nonce changed');
  if (s.signatureExpirationLedger !== p.signatureExpirationLedger)
    no('signature expiration changed');
  if (s.signatureExpirationLedger <= latestLedger)
    throw new KeoError('APPROVAL_EXPIRED', 'signature expired');
  if (b64(signed.rootInvocation) !== b64(prepared.rootInvocation))
    no('signed invocation differs from the prepared call');
  if (s.signature.type !== 'scvMap' || !(s.signature.map ?? []).length)
    no('expected a smart-account signature map');
}

class FeeLimitError extends KeoError {
  override readonly userMessage =
    'The test network fee is higher than Keo can cover right now. Nothing was sent. Please try again later.';
}

/** The one fee rule: the cap itself is allowed, one stroop more is not, and anything unreadable is not. */
export const withinFeeCap = (maxFee: number, totalFee: string | number): boolean =>
  String(totalFee).trim() !== '' && Number(totalFee) >= 0 && Number(totalFee) <= maxFee;

export function checkFee(maxFee: number, totalFee: string | number): void {
  if (!withinFeeCap(maxFee, totalFee))
    throw new FeeLimitError('POLICY_REJECTED', `fee ${totalFee} above the cap ${maxFee}`);
}

// ---------------------------------------------------------------- wallet deployment (E5 policy)

/** The wallet address the shared deployer creates for a credential: salt = sha256(credential ID). */
export function walletAddress(credentialId: Buffer, c: ChainConstants = CHAIN): string {
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({
      networkId: hash(Buffer.from(c.network)),
      contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
        new xdr.ContractIdPreimageFromAddress({
          address: Address.fromString(DEPLOYER.publicKey()).toScAddress(),
          salt: hash(credentialId),
        }),
      ),
    }),
  );
  return StrKey.encodeContract(hash(preimage.toXDR()));
}

/**
 * The exact deployment: CreateContractV2 from the shared deployer, salt sha256(credential ID),
 * the approved account wasm, constructor (signers = [External(verifier, key data)], policies = {}).
 */
export function deployFunction(
  publicKey65: Buffer,
  credentialId: Buffer,
  c: ChainConstants = CHAIN,
): xdr.HostFunction {
  return xdr.HostFunction.hostFunctionTypeCreateContractV2(
    new xdr.CreateContractArgsV2({
      contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
        new xdr.ContractIdPreimageFromAddress({
          address: Address.fromString(DEPLOYER.publicKey()).toScAddress(),
          salt: hash(credentialId),
        }),
      ),
      executable: xdr.ContractExecutable.contractExecutableWasm(
        Buffer.from(c.accountWasmHash, 'hex'),
      ),
      constructorArgs: [
        xdr.ScVal.scvVec([externalSigner(c.webauthnVerifier, keyData(publicKey65, credentialId))]),
        xdr.ScVal.scvMap([]),
      ],
    }),
  );
}

/**
 * E5 deployment policy over the simulation's single authorization entry: the shared deployer's
 * address credentials, root = exactly this CreateContractV2, no sub-invocations, approved wasm.
 */
export function checkDeployAuth(
  func: xdr.HostFunction,
  auth: xdr.SorobanAuthorizationEntry[],
  c: ChainConstants = CHAIN,
): xdr.SorobanAuthorizationEntry {
  if (func.type !== 'hostFunctionTypeCreateContractV2') return no('not a deployment');
  const create = func.createContractV2;
  const exe = create.executable;
  if (
    exe.type !== 'contractExecutableWasm' ||
    Buffer.from(exe.wasmHash.toBytes()).toString('hex') !== c.accountWasmHash
  )
    no('only the approved smart-account wasm can be deployed');
  const pre = create.contractIdPreimage;
  if (
    pre.type !== 'contractIdPreimageFromAddress' ||
    Address.fromScAddress(pre.fromAddress.address).toString() !== DEPLOYER.publicKey()
  )
    no('only the shared deployer may deploy');
  if (auth.length !== 1) no('exactly one authorization entry required');
  const entry = auth[0] as xdr.SorobanAuthorizationEntry;
  if (credsAddress(entry) !== DEPLOYER.publicKey()) no('authorization must come from the deployer');
  const root = entry.rootInvocation;
  if (root.subInvocations.length) no('sub-invocations are refused');
  const fn = root.function;
  if (
    fn.type !== 'sorobanAuthorizedFunctionTypeCreateContractV2HostFn' ||
    b64(fn.createContractV2HostFn) !== b64(create)
  )
    no('authorization does not match the deployment');
  return entry;
}

/** Signer keys from a context rule read back from the wallet (`get_context_rule(0)`). */
export function signersOfRule(rule: xdr.ScVal): string[] {
  if (rule.type !== 'scvMap' || !rule.map) return no('context rule is not a map');
  const signers = rule.map.find(
    (f) => f.key.type === 'scvSymbol' && f.key.sym.toString() === 'signers',
  )?.val;
  if (!signers || signers.type !== 'scvVec') return no('context rule has no signers');
  return (signers.vec ?? []).map((s) => s.toXDR('hex'));
}

// ---------------------------------------------------------------- COSE public key

/** COSE_Key (EC2, P-256, ES256) to the 65-byte uncompressed point. Refuses anything else. */
export function coseToUncompressed(cose: Buffer): Buffer {
  // Minimal CBOR map reader: integer keys, integer or byte-string values (what EC2 keys contain).
  let i = 0;
  const readHead = (): { major: number; n: number } => {
    const b = cose[i++] as number;
    const major = b >> 5;
    const info = b & 31;
    if (info < 24) return { major, n: info };
    if (info === 24) return { major, n: cose[i++] as number };
    if (info === 25) {
      const n = cose.readUInt16BE(i);
      i += 2;
      return { major, n };
    }
    return no('unsupported COSE encoding');
  };
  const head = readHead();
  if (head.major !== 5) no('COSE key is not a map');
  const m = new Map<number, number | Buffer>();
  for (let k = 0; k < head.n; k++) {
    const kh = readHead();
    const key = kh.major === 0 ? kh.n : kh.major === 1 ? -1 - kh.n : no('COSE key type');
    const vh = readHead();
    let val: number | Buffer;
    if (vh.major === 0) val = vh.n;
    else if (vh.major === 1) val = -1 - vh.n;
    else if (vh.major === 2) {
      val = cose.subarray(i, i + vh.n);
      i += vh.n;
    } else return no('COSE value type');
    m.set(key, val);
  }
  if (i !== cose.length) no('trailing COSE bytes');
  const x = m.get(-2);
  const y = m.get(-3);
  if (m.get(1) !== 2 || m.get(3) !== -7 || m.get(-1) !== 1) no('not an ES256 P-256 key');
  if (!Buffer.isBuffer(x) || !Buffer.isBuffer(y) || x.length !== 32 || y.length !== 32)
    no('bad coordinates');
  return Buffer.concat([Buffer.from([4]), x as Buffer, y as Buffer]);
}
