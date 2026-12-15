// E5 sponsor: builds, simulates, fee-checks, signs and submits its own transaction around a
// policy-approved { func, auth }. Testnet only. The key lives in .local/ (git-ignored).
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import {
  rpc,
  xdr,
  Keypair,
  Networks,
  TransactionBuilder,
  Operation,
  BASE_FEE,
} from '@stellar/stellar-sdk';
import { checkRequest, LIMITS, Rejected } from './policy.mjs';

const RPC_URL = 'https://soroban-testnet.stellar.org';
const server = new rpc.Server(RPC_URL);
const LOCAL = new URL('./.local/', import.meta.url);

export async function loadSponsor() {
  mkdirSync(LOCAL, { recursive: true });
  const file = new URL('sponsor.json', LOCAL);
  if (!existsSync(file)) {
    const kp = Keypair.random();
    writeFileSync(file, JSON.stringify({ secret: kp.secret() }), { mode: 0o600 });
  }
  const kp = Keypair.fromSecret(JSON.parse(readFileSync(file, 'utf8')).secret);
  try {
    await server.getAccount(kp.publicKey());
  } catch {
    const r = await fetch(`https://friendbot.stellar.org/?addr=${kp.publicKey()}`);
    if (!r.ok) throw new Error(`Friendbot failed: ${r.status}`);
  }
  return kp;
}

// Abuse controls for the experiment: per-IP rate, per-payer daily count, global daily count.
const windows = { ip: new Map(), payer: new Map(), global: [] };
const within = (list, ms) => list.filter((t) => Date.now() - t < ms);
function allow(map, key, max, ms) {
  const list = within(map.get(key) ?? [], ms);
  if (list.length >= max) return false;
  list.push(Date.now());
  map.set(key, list);
  return true;
}

export async function sponsor(kp, body, ip) {
  let decision;
  try {
    decision = checkRequest(body);
  } catch (e) {
    if (e instanceof Rejected) console.error('[sponsor] rejected:', e.message);
    if (e instanceof Rejected)
      return {
        status: 400,
        json: { success: false, error: e.message, errorCode: 'POLICY_REJECTED' },
      };
    throw e;
  }
  if (!allow(windows.ip, ip, 10, 60_000))
    return {
      status: 429,
      json: { success: false, error: 'rate limited', errorCode: 'RATE_LIMITED' },
    };
  if (decision.kind === 'transfer' && !allow(windows.payer, decision.payer, 5, 86_400_000))
    return {
      status: 429,
      json: { success: false, error: 'daily payer limit', errorCode: 'RATE_LIMITED' },
    };
  windows.global = within(windows.global, 86_400_000);
  if (windows.global.length >= 50)
    return {
      status: 429,
      json: { success: false, error: 'daily sponsor budget used', errorCode: 'RATE_LIMITED' },
    };
  windows.global.push(Date.now());

  const func = xdr.HostFunction.fromXDR(body.func, 'base64');
  const auth = body.auth.map((a) => xdr.SorobanAuthorizationEntry.fromXDR(a, 'base64'));
  const source = await server.getAccount(kp.publicKey());
  let tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.invokeHostFunction({ func, auth }))
    .setTimeout(60)
    .build();
  try {
    tx = await server.prepareTransaction(tx); // simulates with the client's signed auth; keeps that auth
  } catch (e) {
    console.error('[sponsor] simulation failed:', String(e.message ?? e).slice(0, 1500));
    return {
      status: 400,
      json: {
        success: false,
        error: `simulation failed: ${String(e.message ?? e).slice(0, 300)}`,
        errorCode: 'SIMULATION_FAILED',
      },
    };
  }
  const opAuth = tx.operations[0].auth ?? [];
  if (opAuth.length !== 1 || opAuth[0].toXDR('base64') !== body.auth[0]) {
    console.error('[sponsor] auth changed by simulation', opAuth.length);
    return {
      status: 400,
      json: {
        success: false,
        error: 'simulation changed authorization',
        errorCode: 'POLICY_REJECTED',
      },
    };
  }
  if (Number(tx.fee) > LIMITS.maxTotalFeeStroops)
    return {
      status: 400,
      json: { success: false, error: `fee ${tx.fee} above limit`, errorCode: 'FEE_TOO_HIGH' },
    };
  tx.sign(kp);
  const sent = await server.sendTransaction(tx);
  appendFileSync(
    new URL('sponsor-log.jsonl', LOCAL),
    JSON.stringify({
      at: new Date().toISOString(),
      ...decision,
      amount: decision.amount?.toString(),
      hash: sent.hash,
      status: sent.status,
      fee: tx.fee,
    }) + '\n',
  );
  if (sent.status === 'ERROR')
    return {
      status: 502,
      json: { success: false, error: 'submission failed', errorCode: 'SUBMIT_FAILED' },
    };
  return { status: 200, json: { success: true, data: { hash: sent.hash } } };
}
