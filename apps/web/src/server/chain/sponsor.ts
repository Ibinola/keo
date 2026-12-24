// Submission engine for sponsored and treasury transactions (Prompt 15, D25, D35). Every path goes
// through the durable transaction_requests state machine:
//   sign -> persist sealed envelope + hash ('signed') -> 'send_started' -> send -> poll -> reconcile.
// Nothing is sent before it is stored, a request is sent at most once except an identical resend
// inside its time bound, and an uncertain outcome is resolved by its hash, never by re-signing.
// One durable lease per signing account serialises sequence numbers across every process sharing
// the database (D56), so an old and a new server overlapping during a deploy never sign with the
// same sequence at the same time.
import { TransactionBuilder, type Keypair, type Transaction, type xdr } from '@stellar/stellar-sdk';
import {
  applyEvent,
  withLease,
  getRequest,
  getRequestForSubmission,
  markResend,
  reconcileRequest,
  signedLimitClearsAt,
  type Db,
} from '@keo/db';
import { KeoError, RateLimitError, type TxRequest } from '@keo/shared';
import type { ChainConfig } from './config';
import { openEnvelope, sealEnvelope } from './envelope';
import { TX_TIMEOUT_SECONDS, checkFee } from './policy';
import type { ChainRpc, TxLookup } from './rpc';

export interface ChainDeps {
  db: Db;
  rpc: ChainRpc;
  config: ChainConfig;
  /** Unix seconds. */
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  /** How long one call keeps polling before leaving the request for reconciliation. */
  pollMs?: number;
}

/** Durable sponsor rate limits (D35): per account and overall, counted from signed requests. */
export const SPONSOR_LIMITS = { perActorPerDay: 10, perDay: 60 } as const;
export const SPONSORED_OPS = [
  'wallet.deploy',
  'factory.accept',
  'factory.revoke',
  'factory.create',
  'contribution.transfer',
  'pot.release',
];

/**
 * Refuses a new sponsored step past either limit, naming the one that opens last. Checked before a
 * passkey is asked for, again on approval, and once more under the signer's lease (`submit`), where
 * no other request can be signed between the count and the signature.
 */
export async function checkSponsorLimits(db: Db, actorId: string): Promise<void> {
  const { perActorPerDay, perDay } = SPONSOR_LIMITS;
  const q = { operations: SPONSORED_OPS, hours: 24 };
  const mine = await signedLimitClearsAt(db, { ...q, actorId, limit: perActorPerDay });
  const all = await signedLimitClearsAt(db, { ...q, limit: perDay });
  if (mine && (!all || mine >= all)) throw new RateLimitError('account', mine, perActorPerDay);
  if (all) throw new RateLimitError('everyone', all, perDay);
}

// ---------------------------------------------------------------- coordination

/**
 * Runs `fn` while holding the named durable lease (D56): one holder at a time across processes,
 * waiting up to 90 s, expiring 60 s after a crash. Replaces the per-process queue of D49/D54.
 */
export function serialised<T>(
  db: Db,
  name: string,
  fn: (lease: import('@keo/db').Lease) => Promise<T>,
): Promise<T> {
  return withLease(db, name, fn);
}

/** D57: refuses a NEW sponsored or treasury transaction while its switch is off. */
export function assertActive(deps: ChainDeps, kind: 'sponsorship' | 'grants'): void {
  if (!deps.config[kind]) throw new KeoError('PAUSED', kind);
}

// ---------------------------------------------------------------- submit

const hashHex = (tx: Transaction) => Buffer.from(tx.hash()).toString('hex');
const msg = (e: unknown) =>
  String((e as Error)?.message ?? e)
    .split('\n')[0]!
    .slice(0, 160);

export interface SubmitSpec {
  requestId: string;
  signer: Keypair;
  maxFee: number;
  /** Builds the unsigned transaction from the signer's current account (sequence). */
  build: (source: import('@stellar/stellar-sdk').Account) => Transaction;
  /** Authorization entries the assembled transaction must carry unchanged. */
  auth: xdr.SorobanAuthorizationEntry[];
}

/**
 * The enforce-mode simulation every sponsored transaction passes: one operation, carrying exactly
 * the expected authorization. Returns the unsigned transaction with its real total fee. Shared
 * with the wallet affordability check, so both read the fee the same way.
 */
export async function simulateEnforced(
  rpc: Pick<ChainRpc, 'simulate'>,
  tx: Transaction,
  auth: xdr.SorobanAuthorizationEntry[],
): Promise<Transaction> {
  const sim = await rpc.simulate(tx, 'enforce');
  if (!sim.ok || !sim.assembled)
    throw new KeoError('POLICY_REJECTED', `simulation failed: ${sim.ok ? 'no result' : sim.error}`);
  const assembled = sim.assembled;
  if (assembled.operations.length !== 1) throw new KeoError('POLICY_REJECTED', 'one operation');
  const op = assembled.operations[0] as { auth?: xdr.SorobanAuthorizationEntry[] };
  const got = (op.auth ?? []).map((a) => a.toXDR('base64')).join('|');
  if (got !== auth.map((a) => a.toXDR('base64')).join('|'))
    throw new KeoError('POLICY_REJECTED', 'authorization changed in simulation');
  return assembled;
}

/**
 * Enforce-mode simulation, auth and fee checks, signing, persistence and the single first send.
 * The request must be `awaiting_authorization`. A refusal before signing cancels the request
 * (nothing was signed); everything after signing is resolved by reconciliation only.
 */
export async function submit(deps: ChainDeps, spec: SubmitSpec): Promise<TxRequest> {
  try {
    return await signAndSend(deps, spec);
  } catch (e) {
    // Also covers a signer lease that never came free: an unsigned request must not stay open, or
    // whatever waits for it (a collection, a wallet) waits forever. Refused once anything is signed.
    await cancelUnsigned(deps.db, spec.requestId);
    throw e;
  }
}

/** Ends a request nothing was signed for. True when it did; a signed or final request is untouched. */
export async function cancelUnsigned(db: Db, requestId: string): Promise<boolean> {
  return applyEvent(db, requestId, { type: 'cancel' }).then(
    () => true,
    () => false,
  );
}

function signAndSend(deps: ChainDeps, spec: SubmitSpec): Promise<TxRequest> {
  return serialised(deps.db, `signer:${spec.signer.publicKey()}`, async (lease) => {
    const current = await getRequest(deps.db, spec.requestId);
    if (current.status !== 'awaiting_authorization')
      throw new KeoError('TRANSACTION_STATE', current.status);
    let assembled: Transaction;
    try {
      const treasury = deps.config.treasury?.publicKey() === spec.signer.publicKey();
      assertActive(deps, treasury ? 'grants' : 'sponsorship');
      const source = await deps.rpc.sourceAccount(spec.signer.publicKey());
      const tx = spec.build(source);
      assembled = await simulateEnforced(deps.rpc, tx, spec.auth);
      if (assembled.source !== spec.signer.publicKey())
        throw new KeoError('POLICY_REJECTED', 'source account');
      checkFee(spec.maxFee, assembled.fee);
      const maxTime = Number(assembled.timeBounds?.maxTime ?? 0);
      if (!(maxTime > deps.now()) || maxTime > deps.now() + TX_TIMEOUT_SECONDS + 5)
        throw new KeoError('POLICY_REJECTED', 'time bound');
      // Fencing: the sequence was read under this lease; if it lapsed (a stalled process), another
      // holder may have used the same sequence, so stop before signing anything.
      if (!(await lease.stillHeld())) throw new KeoError('TRANSACTION_UNCERTAIN', 'lease lost');
      // Two approvals that both passed the earlier check are counted here one after the other.
      if (!treasury) await checkSponsorLimits(deps.db, current.actor);
      assembled.sign(spec.signer);
      // Persisted (sealed) before anything is sent; a crash after this is recovered by hash.
      // A payment into a collection is refused here once it is paused or closed (D72, D76).
      await applyEvent(
        deps.db,
        spec.requestId,
        {
          type: 'signed',
          envelope: sealEnvelope(deps.config.envelopeKey, spec.requestId, assembled.toXDR()),
          hash: hashHex(assembled),
          maxTime,
          at: deps.now(),
        },
        () => new Date(deps.now() * 1000),
      );
    } catch (e) {
      // Nothing signed was stored: `submit` ends the request and a new approval is needed.
      if (e instanceof KeoError) throw e;
      throw new KeoError('CHAIN_UNAVAILABLE', msg(e));
    }
    await applyEvent(deps.db, spec.requestId, { type: 'send_started' });
    await sendAndWatch(deps, spec.requestId, assembled);
    return getRequest(deps.db, spec.requestId);
  });
}

async function sendAndWatch(deps: ChainDeps, id: string, tx: Transaction): Promise<void> {
  try {
    const r = await deps.rpc.send(tx);
    if (r.hash !== hashHex(tx)) {
      await applyEvent(deps.db, id, { type: 'send_unknown', error: 'hash mismatch' });
      return;
    }
    if (r.status === 'ERROR') {
      await applyEvent(deps.db, id, { type: 'send_rejected', error: r.error ?? 'rejected' });
      return;
    }
    if (r.status === 'TRY_AGAIN_LATER') {
      await applyEvent(deps.db, id, { type: 'send_unknown', error: 'try again later' });
      return;
    }
    await applyEvent(deps.db, id, { type: 'send_accepted' });
  } catch (e) {
    await applyEvent(deps.db, id, { type: 'send_unknown', error: msg(e) });
    return;
  }
  await poll(deps, id);
}

/** Polls by hash for up to pollMs; a found result is reconciled, otherwise the request turns uncertain. */
async function poll(deps: ChainDeps, id: string): Promise<void> {
  const deadline = Date.now() + (deps.pollMs ?? 30_000);
  const hash = (await getRequest(deps.db, id)).hash!;
  for (;;) {
    let found: Extract<TxLookup, { status: 'SUCCESS' | 'FAILED' }> | null = null;
    try {
      const t = await deps.rpc.getTransaction(hash);
      if (t.status !== 'NOT_FOUND') found = t;
    } catch {
      // keep polling; outages are never proof of anything
    }
    if (found) {
      await reconcileRequest(deps.db, id, {
        kind: 'found',
        success: found.status === 'SUCCESS',
        ledger: found.ledger,
        feeCharged: found.feeCharged,
      });
      return;
    }
    if (Date.now() >= deadline) {
      const r = await getRequest(deps.db, id);
      if (r.status === 'submitted')
        await applyEvent(deps.db, id, { type: 'poll_timeout', error: 'not yet seen on-chain' });
      return;
    }
    await deps.sleep(1500);
  }
}

// ---------------------------------------------------------------- recovery

/**
 * Brings one unsettled request forward after a restart, a timeout or an outage. A signed request
 * that was never sent is sent (identical envelope). Otherwise the hash decides: found -> final;
 * provably not included after its time bound -> expired; still possible -> identical resend.
 */
export async function recover(deps: ChainDeps, id: string): Promise<TxRequest> {
  const r = await getRequest(deps.db, id);
  if (!['submitting', 'submitted', 'uncertain'].includes(r.status)) return r;
  const signer = (
    await deps.db.query<{ signer: string | null }>(
      `select coalesce(signer_address, '') as signer from transaction_requests where id = $1`,
      [id],
    )
  )[0]?.signer;
  return serialised(deps.db, `recover:${signer || id}`, async () => {
    const cur = await getRequestForSubmission(deps.db, id);
    const open = () => {
      if (!cur.envelope) throw new KeoError('TRANSACTION_STATE', 'no envelope');
      return TransactionBuilder.fromXDR(
        openEnvelope(deps.config.envelopeKey, id, cur.envelope),
        deps.config.constants.network,
      ) as Transaction;
    };
    if (cur.status === 'submitting' && cur.sends === 0) {
      const tx = open();
      if (hashHex(tx) !== cur.hash) throw new KeoError('TRANSACTION_STATE', 'envelope hash');
      await applyEvent(deps.db, id, { type: 'send_started' });
      await sendAndWatch(deps, id, tx);
      return getRequest(deps.db, id);
    }
    if (cur.status === 'submitting') {
      // Sent once but the outcome of the send was never recorded: treat it as uncertain.
      await applyEvent(deps.db, id, { type: 'send_unknown', error: 'outcome not recorded' });
    }
    let lookup: TxLookup;
    try {
      lookup = await deps.rpc.getTransaction(cur.hash!);
    } catch (e) {
      const res = await reconcileRequest(deps.db, id, { kind: 'rpc_unavailable', error: msg(e) });
      return res.request;
    }
    if (lookup.status !== 'NOT_FOUND') {
      return (
        await reconcileRequest(deps.db, id, {
          kind: 'found',
          success: lookup.status === 'SUCCESS',
          ledger: lookup.ledger,
          feeCharged: lookup.feeCharged,
        })
      ).request;
    }
    const res = await reconcileRequest(deps.db, id, {
      kind: 'not_found',
      latestLedgerCloseTime: lookup.latestLedgerCloseTime,
      oldestLedgerCloseTime: lookup.oldestLedgerCloseTime,
      observedAt: deps.now(),
    });
    if (res.action !== 'resend_identical') return res.request;
    const tx = open();
    if (hashHex(tx) !== cur.hash) throw new KeoError('TRANSACTION_STATE', 'envelope hash');
    await markResend(deps.db, id);
    try {
      const s = await deps.rpc.send(tx);
      if (s.status === 'ERROR' || s.status === 'TRY_AGAIN_LATER' || s.hash !== cur.hash)
        await applyEvent(deps.db, id, { type: 'send_unknown', error: `resend ${s.status}` });
      else await poll(deps, id);
    } catch (e) {
      await applyEvent(deps.db, id, { type: 'send_unknown', error: msg(e) });
    }
    return getRequest(deps.db, id);
  });
}
