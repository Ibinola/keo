// E5 sponsor policy: pure validation of a kit relayer request ({ func, auth }). No network, no keys.
// The sponsor never signs a client-built envelope. It builds its own transaction around a
// host function that passes every check below, and it refuses anything it does not recognise.
import { xdr, Address, StrKey, Keypair, scValToNative, hash } from '@stellar/stellar-sdk';

export const LIMITS = {
  token: 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA', // Circle testnet USDC
  pot: 'CBDZN4JTFPKX6TA5PDNLS3TVFXBJGCTS55V5OKMETVT3LLVF2PFU5AXM', // E1 pot
  maxTransfer: 1_000_000n, // 0.1 USDC per sponsored contribution (experiment cap)
  accountWasmHash: 'c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1', // OZ stellar-accounts v0.8.0
  deployer: deployerFromSeed('openzeppelin-smart-account-kit'), // kit's shared, sign-only deployer
  maxTotalFeeStroops: 1_100_000, // 0.11 XLM per transaction
};

// Same derivation as smart-account-kit's DEFAULT_DEPLOYER_PUBLIC_KEY (GAAH4OT3...WQ4N).
function deployerFromSeed(seed) {
  return Keypair.fromRawEd25519Seed(hash(Buffer.from(seed, 'utf8'))).publicKey();
}

export class Rejected extends Error {}
const no = (msg) => {
  throw new Rejected(msg);
};
const addr = (scAddress) => Address.fromScAddress(scAddress).toString();

export function checkRequest(body, limits = LIMITS) {
  if (!body || typeof body.func !== 'string' || !Array.isArray(body.auth))
    no('expected { func, auth[] }');
  let func, auth;
  try {
    func = xdr.HostFunction.fromXDR(body.func, 'base64');
    auth = body.auth.map((a) => xdr.SorobanAuthorizationEntry.fromXDR(a, 'base64'));
  } catch {
    no('malformed XDR');
  }
  if (auth.length !== 1) no('exactly one authorization entry required');
  const entry = auth[0];
  // Address credentials (V1, or V2 used by smart-account-kit 0.11 on Protocol 30) only.
  // Source-account credentials would make the sponsor's own account authorize the call.
  const cred = entry.credentials;
  if (cred.type === 'sorobanCredentialsSourceAccount')
    no('source-account credentials are refused: the sponsor never authorizes calls');
  const inner =
    cred.type === 'sorobanCredentialsAddress'
      ? cred.address
      : cred.type === 'sorobanCredentialsAddressV2'
        ? cred.addressV2
        : null;
  if (!inner) no(`unsupported credential type ${cred.type}`);
  const signer = addr(inner.address);
  const root = entry.rootInvocation;
  if (root.subInvocations.length) no('sub-invocations are refused');

  const kind = func.type;
  if (kind === 'hostFunctionTypeInvokeContract') {
    const call = func.invokeContract;
    if (addr(call.contractAddress) !== limits.token) no('only the settlement token can be called');
    if (call.functionName.toString() !== 'transfer') no('only transfer is sponsored');
    const args = call.args;
    if (args.length !== 3) no('transfer takes three arguments');
    const from = Address.fromScVal(args[0]).toString();
    const to = Address.fromScVal(args[1]).toString();
    const amount = scValToNative(args[2]);
    if (!StrKey.isValidContract(from)) no('payer must be a smart account (C address)');
    if (signer !== from) no('authorization must come from the payer');
    const toPot =
      to === limits.pot || (StrKey.isValidMuxedContract(to) && potOf(to) === limits.pot);
    if (!toPot) no('destination must be the pot or one of its member addresses');
    if (typeof amount !== 'bigint' || amount <= 0n || amount > limits.maxTransfer)
      no('amount outside sponsored limits');
    const fn = root.function;
    if (
      fn.type !== 'sorobanAuthorizedFunctionTypeContractFn' ||
      fn.contractFn.toXDR('base64') !== call.toXDR('base64')
    )
      no('authorization does not match the call');
    return { kind: 'transfer', payer: from, to, amount };
  }
  if (kind === 'hostFunctionTypeCreateContractV2') {
    const create = func.createContractV2;
    const preimage = create.contractIdPreimage;
    if (preimage.type !== 'contractIdPreimageFromAddress') no('unsupported deployment preimage');
    const deployer = addr(preimage.fromAddress.address);
    if (deployer !== limits.deployer || signer !== deployer) no('only the kit deployer may deploy');
    const exe = create.executable;
    if (
      exe.type !== 'contractExecutableWasm' ||
      Buffer.from(exe.wasmHash.value ?? exe.wasmHash).toString('hex') !== limits.accountWasmHash
    )
      no('only the approved smart-account WASM can be deployed');
    const fn = root.function;
    if (
      fn.type !== 'sorobanAuthorizedFunctionTypeCreateContractV2HostFn' ||
      fn.createContractV2HostFn.toXDR('base64') !== create.toXDR('base64')
    )
      no('authorization does not match the deployment');
    return { kind: 'deploy', deployer };
  }
  no(`host function ${kind} is not sponsored`);
}

export function potOf(w) {
  const raw = StrKey.decodeMuxedContract(w); // 32-byte contract id + 8-byte id
  return StrKey.encodeContract(Buffer.from(raw).subarray(0, 32));
}
