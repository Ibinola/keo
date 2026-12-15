// E6 path B: a fresh clone issues its own clearly labelled test asset (KEOTEST, never "USDC") on Stellar Testnet.
// Everything is generated per session: issuer, distributor, wallet, pot. Funded by Friendbot only.
// No maintainer credentials and no files outside this repo are read. Usage: node fresh.mjs [--sessions 2]
import { readFileSync, existsSync } from 'node:fs';
import {
  rpc,
  xdr,
  Keypair,
  Networks,
  TransactionBuilder,
  Operation,
  Asset,
  Address,
  StrKey,
  Contract,
  BASE_FEE,
  nativeToScVal,
  scValToNative,
  hash,
  encodeMuxedContractAddress,
} from '@stellar/stellar-sdk';
import { classify, accumulate, summarize } from '../e3/lib.mjs'; // same accounting code as the Circle USDC path
import { formatUnits, parseUnits } from './lib.mjs';

const server = new rpc.Server('https://soroban-testnet.stellar.org');
const PASS = Networks.TESTNET;
const WASM = new URL('../e1/pot/target/wasm32v1-none/release/e1_pot.wasm', import.meta.url);
const CODE = 'KEOTEST';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function friendbot(kp) {
  for (let i = 0; i < 4; i++) {
    const r = await fetch(`https://friendbot.stellar.org/?addr=${kp.publicKey()}`);
    if (r.ok) return;
    await sleep(2000);
  }
  throw new Error('Friendbot failed');
}

// Build, simulate (if Soroban), sign, submit, wait. Returns { hash, ledger, result }.
async function tx(kp, op, { soroban = false } = {}) {
  const acct = await server.getAccount(kp.publicKey());
  let t = new TransactionBuilder(acct, { fee: BASE_FEE, networkPassphrase: PASS })
    .addOperation(op)
    .setTimeout(60)
    .build();
  if (soroban) t = await server.prepareTransaction(t);
  t.sign(kp);
  const sent = await server.sendTransaction(t);
  if (sent.status === 'ERROR') throw new Error(`send error ${JSON.stringify(sent.errorResult)}`);
  for (let i = 0; i < 40; i++) {
    const r = await server.getTransaction(sent.hash);
    if (r.status === 'SUCCESS') return { hash: sent.hash, ledger: r.ledger, result: r.returnValue };
    if (r.status === 'FAILED') throw new Error(`tx failed ${sent.hash}`);
    await sleep(1500);
  }
  throw new Error('timeout');
}

const view = async (kp, id, fn, ...args) => {
  const acct = await server.getAccount(kp.publicKey());
  const t = new TransactionBuilder(acct, { fee: BASE_FEE, networkPassphrase: PASS })
    .addOperation(new Contract(id).call(fn, ...args))
    .setTimeout(60)
    .build();
  const sim = await server.simulateTransaction(t);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`${fn}: ${sim.error}`);
  return scValToNative(sim.result.retval);
};
const addr = (a) => Address.fromString(a).toScVal();

function normalise(e) {
  const [name, from, to, asset] = e.topic.map((t) => scValToNative(t));
  let amount,
    muxed = null;
  const kind = (v) => v?.constructor?.name;
  if (kind(e.value) === 'ScValI128') amount = scValToNative(e.value);
  else if (kind(e.value) === 'ScValMap')
    for (const { key, val } of e.value.value) {
      const k = scValToNative(key);
      if (k === 'amount') amount = scValToNative(val);
      if (k === 'to_muxed_id') muxed = { type: kind(val), value: String(scValToNative(val)) };
    }
  return {
    id: e.id,
    txHash: e.txHash,
    contractId: String(e.contractId),
    name,
    from,
    to,
    asset,
    amount: String(amount),
    muxed,
  };
}

export async function session(label) {
  if (!existsSync(WASM))
    throw new Error('pot wasm missing: run `stellar contract build` in experiments/e1/pot');
  const issuer = Keypair.random(),
    dist = Keypair.random(),
    wallet = Keypair.random();
  await Promise.all([issuer, dist, wallet].map(friendbot)); // testnet XLM only; no maintainer funds
  const asset = new Asset(CODE, issuer.publicKey());
  const token = asset.contractId(PASS);
  const ev = {};
  // Issue: trustlines, then issuer mints 1,000 to the distributor, which funds the wallet with 100.
  await tx(dist, Operation.changeTrust({ asset }));
  await tx(wallet, Operation.changeTrust({ asset }));
  ev.mint = (
    await tx(issuer, Operation.payment({ destination: dist.publicKey(), asset, amount: '1000' }))
  ).hash;
  ev.fundWallet = (
    await tx(dist, Operation.payment({ destination: wallet.publicKey(), asset, amount: '100' }))
  ).hash;
  const sac = await tx(issuer, Operation.createStellarAssetContract({ asset }), { soroban: true });
  ev.sac = sac.hash;
  const decimals = await view(wallet, token, 'decimals');
  const symbol = await view(wallet, token, 'symbol');
  const name = await view(wallet, token, 'name');
  // Same pot contract as the Circle path (E1 bare pot), constructed with this session's token.
  const up = await tx(issuer, Operation.uploadContractWasm({ wasm: readFileSync(WASM) }), {
    soroban: true,
  });
  const wasmHash = hash(readFileSync(WASM));
  const dep = await tx(
    issuer,
    Operation.createCustomContract({
      address: new Address(issuer.publicKey()),
      wasmHash,
      salt: Keypair.random().rawPublicKey(),
      constructorArgs: [addr(token)],
    }),
    { soroban: true },
  );
  const pot = Address.fromScVal(dep.result).toString();
  ev.pot = dep.hash;
  // Wallet contributions: member 1 pays 5 and 2.5 (two payments), member 2 pays 1.5, one direct (unassigned) 0.25.
  const pay = (to, units) =>
    tx(
      wallet,
      new Contract(token).call(
        'transfer',
        addr(wallet.publicKey()),
        addr(to),
        nativeToScVal(units, { type: 'i128' }),
      ),
      { soroban: true },
    );
  const w1 = encodeMuxedContractAddress(pot, '1'),
    w2 = encodeMuxedContractAddress(pot, '2');
  const before = await view(wallet, token, 'balance', addr(wallet.publicKey()));
  const p1 = await pay(w1, parseUnits('5'));
  const p2 = await pay(w1, parseUnits('2.5'));
  const p3 = await pay(w2, parseUnits('1.5'));
  const p4 = await pay(pot, parseUnits('0.25'));
  ev.payments = [p1, p2, p3, p4].map((p) => p.hash);
  const walletAfter = await view(wallet, token, 'balance', addr(wallet.publicKey()));
  const potBal = await view(wallet, pot, 'balance');
  // Contract (C) address wallet receives the asset too (smart-account wallets are C addresses).
  const cWallet = StrKey.encodeContract(Keypair.random().rawPublicKey());
  const c1 = await pay(cWallet, parseUnits('3'));
  ev.cWallet = c1.hash;
  const cBal = await view(wallet, token, 'balance', addr(cWallet));
  // Accounting from events alone, with the shared E3 code, parameterised for this session's token.
  await sleep(2000);
  const evs = (
    await server.getEvents({
      startLedger: p1.ledger,
      filters: [{ type: 'contract', contractIds: [token] }],
      limit: 200,
    })
  ).events
    .map(normalise)
    .filter((e) => e.name === 'transfer');
  const opts = { token, asset: `${CODE}:${issuer.publicKey()}`, pot };
  const state = accumulate(evs, new Set(['1', '2']), opts);
  return {
    label,
    issuer: issuer.publicKey(),
    token,
    pot,
    wallet: wallet.publicKey(),
    cWallet,
    decimals,
    symbol,
    name,
    before,
    walletAfter,
    potBal,
    cBal,
    evs,
    opts,
    summary: summarize(state),
    ev,
  };
}

const b = (n) => `${n} (${formatUnits(BigInt(n))})`;
const want = (cond, msg) => {
  if (!cond) throw new Error(`CHECK FAILED: ${msg}`);
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const n = Number(process.argv[process.argv.indexOf('--sessions') + 1] || 2);
  const out = [];
  for (let i = 1; i <= n; i++) {
    const s = await session(`session ${i}`);
    out.push(s);
    console.log(`\n== ${s.label} ==`);
    console.log(
      `asset ${CODE}:${s.issuer}\ntoken contract ${s.token}\nname/symbol/decimals: ${s.name} / ${s.symbol} / ${s.decimals}\npot ${s.pot}\nwallet ${s.wallet}`,
    );
    console.log(
      `wallet ${b(s.before)} -> ${b(s.walletAfter)}; pot ${b(s.potBal)}; C-address wallet ${s.cWallet} ${b(s.cBal)}`,
    );
    console.log(
      'summary',
      JSON.stringify(s.summary, (_, v) => (typeof v === 'bigint' ? String(v) : v)),
    );
    console.log('tx', JSON.stringify(s.ev));
    want(s.decimals === 7 && s.symbol === CODE, 'precision/identity');
    want(!s.symbol.includes('USDC') && !s.name.includes('USDC'), 'asset must not be called USDC');
    want(
      BigInt(s.before) - BigInt(s.walletAfter) === parseUnits('9.25'),
      'wallet debited exactly 9.25',
    );
    want(BigInt(s.potBal) === parseUnits('9.25'), 'pot holds 9.25');
    want(BigInt(s.cBal) === parseUnits('3'), 'C wallet holds 3');
  }
  // Isolation: distinct assets, tokens and pots; one session's events are foreign to the other's accounting.
  const [a, c] = out;
  if (c) {
    want(
      a.issuer !== c.issuer && a.token !== c.token && a.pot !== c.pot,
      'sessions share no identity',
    );
    const cross = accumulate(c.evs, new Set(['1', '2']), a.opts);
    want(
      cross.members && Object.keys(cross.members).length === 0,
      'session 2 events must not count in session 1',
    );
    console.log(
      '\nisolation: sessions differ in issuer, token and pot; session 2 events add nothing to session 1 totals',
    );
  }
  console.log('\nALL CHECKS PASSED');
}
