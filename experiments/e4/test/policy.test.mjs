// Deterministic tests for the E5 sponsor policy. No network, no keys.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { xdr, Address, nativeToScVal, Keypair } from '@stellar/stellar-sdk';
import { checkRequest, LIMITS, Rejected } from '../policy.mjs';

const WALLET = 'CAYPAQDKNWMHRATKU5DQ327VDHVRSIVK7UGVWT2A5SUZCUFTLUHXH2JA'; // any contract address
const MEMBER_1 = 'WBDZN4JTFPKX6TA5PDNLS3TVFXBJGCTS55V5OKMETVT3LLVF2PFU4AAAAAAAAAAAAENC6';
const OTHER_W = 'WAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADCKU';
const G = Keypair.random().publicKey();

const call = ({
  token = LIMITS.token,
  fn = 'transfer',
  from = WALLET,
  to = MEMBER_1,
  amount = 50_000n,
} = {}) =>
  new xdr.InvokeContractArgs({
    contractAddress: Address.fromString(token).toScAddress(),
    functionName: fn,
    args: [
      Address.fromString(from).toScVal(),
      Address.fromString(to).toScVal(),
      nativeToScVal(amount, { type: 'i128' }),
    ],
  });
const addressAuth = (signer, fn) =>
  new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: Address.fromString(signer).toScAddress(),
        nonce: xdr.Int64.fromString('1'),
        signatureExpirationLedger: 1,
        signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({ function: fn, subInvocations: [] }),
  });
const transferReq = (opts = {}, authOpts = {}) => {
  const c = call(opts);
  const authCall = authOpts.call ?? c;
  const entry = authOpts.sourceAccount
    ? new xdr.SorobanAuthorizationEntry({
        credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
        rootInvocation: new xdr.SorobanAuthorizedInvocation({
          function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(authCall),
          subInvocations: [],
        }),
      })
    : addressAuth(
        authOpts.signer ?? opts.from ?? WALLET,
        xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(authCall),
      );
  return {
    func: xdr.HostFunction.hostFunctionTypeInvokeContract(c).toXDR('base64'),
    auth: [entry.toXDR('base64')],
  };
};
const rejects = (req, pattern) =>
  assert.throws(
    () => checkRequest(req),
    (e) => e instanceof Rejected && pattern.test(e.message),
  );

test('accepts a smart-account USDC transfer to a pot member address', () => {
  const d = checkRequest(transferReq());
  assert.equal(d.kind, 'transfer');
  assert.equal(d.to, MEMBER_1);
  assert.equal(d.amount, 50_000n);
});
test('accepts a transfer to the plain pot address', () =>
  assert.equal(checkRequest(transferReq({ to: LIMITS.pot })).kind, 'transfer'));
test('rejects other destinations', () => rejects(transferReq({ to: OTHER_W }), /destination/));
test('rejects other tokens', () =>
  rejects(
    transferReq({ token: 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC' }),
    /settlement token/,
  ));
test('rejects other token functions', () =>
  rejects(transferReq({ fn: 'approve' }), /only transfer/));
test('rejects amounts above the cap and zero', () => {
  rejects(transferReq({ amount: LIMITS.maxTransfer + 1n }), /limits/);
  rejects(transferReq({ amount: 0n }), /limits/);
});
test('rejects classic-account payers', () => rejects(transferReq({ from: G }), /smart account/));
test('rejects source-account credentials (sponsor would authorize)', () =>
  rejects(transferReq({}, { sourceAccount: true }), /source-account/));
test('rejects authorization from someone other than the payer', () =>
  rejects(transferReq({}, { signer: LIMITS.pot }), /payer/));
test('rejects authorization that does not match the call', () =>
  rejects(transferReq({}, { call: call({ amount: 1n }) }), /does not match/));
test('rejects multiple authorization entries', () => {
  const r = transferReq();
  rejects({ ...r, auth: [r.auth[0], r.auth[0]] }, /exactly one/);
});
test('rejects unsupported host functions and malformed input', () => {
  rejects(
    {
      func: xdr.HostFunction.hostFunctionTypeUploadContractWasm(Buffer.from([0])).toXDR('base64'),
      auth: [transferReq().auth[0]],
    },
    /not sponsored/,
  );
  rejects({ func: 'not-xdr', auth: [] }, /malformed|exactly one/);
  rejects({}, /expected/);
});
test('deployments: only the approved WASM via the kit deployer', () => {
  const create = (hashHex, deployer = LIMITS.deployer) =>
    new xdr.CreateContractArgsV2({
      contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
        new xdr.ContractIdPreimageFromAddress({
          address: Address.fromString(deployer).toScAddress(),
          salt: Buffer.alloc(32, 7),
        }),
      ),
      executable: xdr.ContractExecutable.contractExecutableWasm(Buffer.from(hashHex, 'hex')),
      constructorArgs: [],
    });
  const req = (args, signer = LIMITS.deployer) => ({
    func: xdr.HostFunction.hostFunctionTypeCreateContractV2(args).toXDR('base64'),
    auth: [
      addressAuth(
        signer,
        xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeCreateContractV2HostFn(args),
      ).toXDR('base64'),
    ],
  });
  assert.equal(checkRequest(req(create(LIMITS.accountWasmHash))).kind, 'deploy');
  rejects(req(create('00'.repeat(32))), /approved smart-account WASM/);
  rejects(req(create(LIMITS.accountWasmHash, G), G), /kit deployer/);
});
