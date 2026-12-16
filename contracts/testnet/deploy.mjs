// Prompt 09B Phase 2: upload the verified pot wasm and deploy one immutable, USDC-only factory on
// Stellar Testnet, then read everything back independently. Deployer: CLI identity keo-e1.
// Usage (from contracts/, after `stellar contract build --locked`):
//   node testnet/deploy.mjs --new-deployment
// Writes evidence/deployment-<run id>.json (never overwrites); add it to deployments.json by hand.
import { randomBytes } from 'node:crypto';
import { Operation, Address, Asset } from '@stellar/stellar-sdk';
import {
  PASS,
  USDC,
  USDC_ISSUER,
  EXPLORER,
  network,
  releaseWasm,
  specs,
  identity,
  view,
  submit,
  instanceOf,
  codeEntry,
  evidenceRun,
  print,
} from './lib.mjs';

// A deployment is recorded in deployments.json; a new factory needs an explicit flag.
if (!process.argv.includes('--new-deployment'))
  throw new Error('deployments.json already records an active factory; pass --new-deployment');
const run = evidenceRun('deployment');

const horizon = async (g) => {
  const a = await (await fetch(`https://horizon-testnet.stellar.org/accounts/${g}`)).json();
  return Object.fromEntries(
    a.balances.map((b) => [b.asset_type === 'native' ? 'XLM' : b.asset_code, b.balance]),
  );
};

// 1. Network
const net = await network();
if (net.passphrase !== PASS) throw new Error(`wrong network: ${net.passphrase}`);
print('network', net);

// 2. Release wasm (refuses on any hash difference from contracts/release.sha256)
const wasm = releaseWasm();
const { factory: fspec } = await specs();
print('release', { factory: wasm.factory.hash, pot: wasm.pot.hash });

// 3. Approved token: Circle's testnet issuer, its derived SAC, 7 decimals
const deployer = identity('keo-e1');
const derived = new Asset('USDC', USDC_ISSUER).contractId(PASS);
const usdcInstance = await instanceOf(USDC);
const token = {
  issuer: USDC_ISSUER,
  derivedContract: derived,
  contract: USDC,
  executable: usdcInstance.executable,
  decimals: await view(deployer, USDC, 'decimals'),
  name: await view(deployer, USDC, 'name'),
  symbol: await view(deployer, USDC, 'symbol'),
};
if (derived !== USDC || token.decimals !== 7 || token.symbol !== 'USDC')
  throw new Error(`USDC identity mismatch ${JSON.stringify(token)}`);
print('token', token);

const before = await horizon(deployer.publicKey());
const txs = [];

// 4. Upload both wasm blobs (the pot hash is what the factory pins; the factory code is deployed next)
for (const k of ['pot', 'factory']) {
  const r = await submit(
    `upload ${k} wasm`,
    deployer,
    Operation.uploadContractWasm({ wasm: wasm[k].bytes }),
  );
  const got = r.value; // hex, see lib.mjs
  if (got !== wasm[k].hash) throw new Error(`uploaded ${k} hash ${got} != ${wasm[k].hash}`);
  txs.push(r);
  print(r.label, r);
}

// 5. Deploy the factory: pinned pot hash, allowlist [Circle testnet USDC]. No admin exists.
const salt = randomBytes(32);
const r = await submit(
  'deploy factory',
  deployer,
  Operation.createCustomContract({
    address: new Address(deployer.publicKey()),
    wasmHash: Buffer.from(wasm.factory.hash, 'hex'),
    salt,
    constructorArgs: fspec.funcArgsToScVals('__constructor', {
      pot_wasm_hash: Buffer.from(wasm.pot.hash, 'hex'),
      allowed_tokens: [USDC],
    }),
  }),
);
const factory = r.value;
txs.push(r);
print(r.label, r);

// 6. Independent read-back through RPC
const inst = await instanceOf(factory);
const readback = {
  network: (await network()).passphrase,
  factoryExecutableHash: inst.wasmHash,
  factoryInstanceLiveUntil: inst.liveUntil,
  potWasmHash: Buffer.from(await view(deployer, factory, 'pot_wasm_hash')).toString('hex'),
  allowedTokens: await view(deployer, factory, 'allowed_tokens'),
  potCode: await codeEntry(wasm.pot.hash),
  factoryCode: await codeEntry(wasm.factory.hash),
};
const ok =
  readback.network === PASS &&
  readback.factoryExecutableHash === wasm.factory.hash &&
  readback.potWasmHash === wasm.pot.hash &&
  JSON.stringify(readback.allowedTokens) === JSON.stringify([USDC]);
print('readback', { ok, ...readback });
if (!ok) throw new Error('read-back mismatch');

const after = await horizon(deployer.publicKey());
run.complete({
  date: new Date().toISOString(),
  source: run.source,
  network: net,
  deployer: deployer.publicKey(),
  release: {
    factory: wasm.factory.hash,
    pot: wasm.pot.hash,
    sizes: { factory: wasm.factory.size, pot: wasm.pot.size },
  },
  token,
  factory,
  factoryLink: `${EXPLORER}/contract/${factory}`,
  deploySalt: salt.toString('hex'),
  transactions: txs,
  readback,
  deployerBalances: { before, after },
});
print('evidence', run.path);
