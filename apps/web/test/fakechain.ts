// An in-memory stand-in for Stellar RPC and the Keo contracts, for offline service tests (Prompt 15).
// It is deliberately strict where the real network is: sequence numbers, source signatures, the
// factory's offer rules, and the passkey challenge binding (the client data challenge must equal
// the smart-account auth digest of the submitted entry). It is NOT evidence of Testnet behaviour.
import { createHash, randomBytes } from 'node:crypto';
import {
  Account,
  Address,
  Keypair,
  SorobanDataBuilder,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  scValToNative,
  xdr,
  type Transaction,
} from '@stellar/stellar-sdk';
import {
  CHAIN,
  DEPLOYER,
  addressCreds,
  authDigest,
  offerDigest,
  withCreds,
  type Offer,
} from '../src/server/chain/policy';
import type { ChainRpc, SimResult, TxLookup } from '../src/server/chain/rpc';

type SendMode = 'ok' | 'error' | 'throw' | 'try_later' | 'drop' | 'fail_onchain';

const FEES: Record<string, number> = {
  deploy: 400_000,
  accept: 1_500_000,
  revoke: 1_500_000,
  create: 15_000_000,
  transfer: 200_000,
};

const sym = (k: string) => xdr.ScVal.scvSymbol(k);
const entry = (k: string, v: xdr.ScVal) => new xdr.ScMapEntry({ key: sym(k), val: v });

export function offerFromScVal(v: xdr.ScVal): Offer {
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

const createArgs = (f: xdr.HostFunction) => {
  if (f.type !== 'hostFunctionTypeCreateContractV2') throw new Error('not a deployment');
  return f.createContractV2;
};

export class FakeChain implements ChainRpc {
  now: number;
  ledger = 1_000_000;
  readonly startTime: number;
  sendMode: SendMode = 'ok';
  /** Per-function resource fee override (stroops). */
  fees: Record<string, number> = { ...FEES };
  /** Simulation outage. */
  down = false;
  readonly seq = new Map<string, bigint>();
  readonly wasm = new Map<string, string>();
  readonly signers = new Map<string, string>(); // wallet -> signer key XDR hex
  readonly accepted = new Set<string>();
  readonly used = new Set<string>(); // consumed offers
  readonly pots = new Map<string, Offer>();
  readonly balances = new Map<string, bigint>();
  readonly txs = new Map<
    string,
    { status: 'SUCCESS' | 'FAILED'; ledger: number; fee: bigint; env: string }
  >();
  readonly sent: string[] = [];

  constructor(now: number) {
    this.now = now;
    this.startTime = now - 3600;
  }

  advance(seconds: number) {
    this.now += seconds;
    this.ledger += Math.ceil(seconds / 5);
  }

  potAddress(organizer: string, salt: string) {
    return StrKey.encodeContract(createHash('sha256').update(`pot:${organizer}:${salt}`).digest());
  }

  async latestLedger() {
    return { sequence: this.ledger, closeTime: this.now };
  }

  async sourceAccount(pk: string) {
    if (!this.seq.has(pk)) this.seq.set(pk, 100n);
    return new Account(pk, String(this.seq.get(pk)));
  }

  private kind(func: xdr.HostFunction): { fn: string; call?: xdr.InvokeContractArgs } {
    if (func.type === 'hostFunctionTypeCreateContractV2') return { fn: 'deploy' };
    if (func.type !== 'hostFunctionTypeInvokeContract') throw new Error('unsupported');
    return { fn: func.invokeContract.functionName.toString(), call: func.invokeContract };
  }

  /** Contract-side rules; returns an error string or null. */
  private rules(func: xdr.HostFunction): string | null {
    const { fn, call } = this.kind(func);
    if (fn === 'deploy') {
      const pre = createArgs(func).contractIdPreimage;
      if (pre.type !== 'contractIdPreimageFromAddress') return 'bad preimage';
      const id = this.deployAddress(func);
      return this.wasm.has(id) ? 'Error(Storage, ExistingValue) contract exists' : null;
    }
    if (fn === 'transfer') {
      const [from, , amount] = call!.args.map((a) => scValToNative(a)) as [string, string, bigint];
      return (this.balances.get(from) ?? 0n) < amount ? 'Error(Contract, #10)' : null;
    }
    const o = offerFromScVal(call!.args[0]!);
    const d = offerDigest(o);
    const t = BigInt(this.now);
    if (fn === 'accept') {
      if (o.expiresAt <= t) return 'Error(Contract, #4)';
      if (this.accepted.has(d) || this.used.has(d)) return 'Error(Contract, #5)';
      if (this.wasm.get(o.recipient) !== CHAIN.accountWasmHash) return 'Error(Contract, #9)';
    }
    if (fn === 'revoke' && !this.accepted.has(d)) return 'Error(Contract, #6)';
    if (fn === 'create') {
      if (!this.accepted.has(d)) return 'Error(Contract, #6)';
      if (o.expiresAt <= t) return 'Error(Contract, #4)';
    }
    return null;
  }

  private deployAddress(func: xdr.HostFunction): string {
    // Same derivation as policy.walletAddress, from the deployer and salt in the preimage.
    const pre = createArgs(func).contractIdPreimage;
    if (pre.type !== 'contractIdPreimageFromAddress') throw new Error('preimage');
    const p = xdr.HashIdPreimage.envelopeTypeContractId(
      new xdr.HashIdPreimageContractId({
        networkId: createHash('sha256').update(CHAIN.network).digest(),
        contractIdPreimage: pre,
      }),
    );
    return StrKey.encodeContract(createHash('sha256').update(p.toXDR()).digest());
  }

  private recordAuth(tx: Transaction, func: xdr.HostFunction): xdr.SorobanAuthorizationEntry[] {
    const { fn, call } = this.kind(func);
    const addrCreds = (who: string, root: xdr.SorobanAuthorizedFunction) =>
      new xdr.SorobanAuthorizationEntry({
        credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
          new xdr.SorobanAddressCredentials({
            address: new Address(who).toScAddress(),
            nonce: BigInt(`0x${randomBytes(7).toString('hex')}`),
            signatureExpirationLedger: 0,
            signature: xdr.ScVal.scvVoid(),
          }),
        ),
        rootInvocation: new xdr.SorobanAuthorizedInvocation({ function: root, subInvocations: [] }),
      });
    if (fn === 'deploy')
      return [
        addrCreds(
          DEPLOYER.publicKey(),
          xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeCreateContractV2HostFn(
            createArgs(func),
          ),
        ),
      ];
    const root = xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(call!);
    if (fn === 'transfer')
      return [
        new xdr.SorobanAuthorizationEntry({
          credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
          rootInvocation: new xdr.SorobanAuthorizedInvocation({
            function: root,
            subInvocations: [],
          }),
        }),
      ];
    const o = offerFromScVal(call!.args[0]!);
    void tx;
    return [addrCreds(fn === 'create' ? o.organizer : o.recipient, root)];
  }

  /** Enforce-mode check of a provided entry: signed, unexpired, and (passkeys) challenge-bound. */
  private checkAuth(e: xdr.SorobanAuthorizationEntry): string | null {
    if (e.credentials.type === 'sorobanCredentialsSourceAccount') return null;
    const c = addressCreds(e);
    if (c.signatureExpirationLedger <= this.ledger) return 'Error(Auth, InvalidAction) expired';
    if (c.signature.type === 'scvVoid') return 'Error(Auth, InvalidAction) unsigned';
    const who = Address.fromScAddress(c.address).toString();
    if (who === DEPLOYER.publicKey()) return null; // ed25519 entry signed by the kit deployer
    if (!this.signers.has(who)) return 'Error(Auth, InvalidAction) no account';
    // Smart account: the client data challenge must be the auth digest of this exact entry.
    const sigMap = c.signature.type === 'scvMap' ? (c.signature.map ?? []) : [];
    const signersVal = sigMap.find(
      (m) => m.key.type === 'scvSymbol' && m.key.sym.toString() === 'signers',
    )?.val;
    if (!signersVal || signersVal.type !== 'scvMap' || !signersVal.map?.length)
      return 'Error(Auth) no signer';
    const s = signersVal.map[0]!;
    if (s.key.toXDR('hex') !== this.signers.get(who)) return 'Error(Auth) wrong signer';
    if (s.val.type !== 'scvBytes') return 'Error(Auth) sig';
    const sig = xdr.ScVal.fromXDR(Buffer.from(s.val.bytes.toBytes()));
    const fields = sig.type === 'scvMap' ? (sig.map ?? []) : [];
    const cd = fields.find(
      (f) => f.key.type === 'scvSymbol' && f.key.sym.toString() === 'client_data',
    )?.val;
    if (!cd || cd.type !== 'scvBytes') return 'Error(Auth) client data';
    const challenge = (
      JSON.parse(Buffer.from(cd.bytes.toBytes()).toString()) as { challenge: string }
    ).challenge;
    const want = authDigest(
      withCreds(e, { signature: xdr.ScVal.scvVoid() }),
      c.signatureExpirationLedger,
      CHAIN.network,
    ).toString('base64url');
    return challenge === want ? null : 'Error(Auth) challenge';
  }

  async simulate(tx: Transaction, mode: 'record' | 'enforce'): Promise<SimResult> {
    if (this.down) throw new Error('connect ECONNREFUSED');
    const op = tx.operations[0] as unknown as {
      func: xdr.HostFunction;
      auth?: xdr.SorobanAuthorizationEntry[];
    };
    const rule = this.rules(op.func);
    if (rule) return { ok: false, error: rule };
    const { fn } = this.kind(op.func);
    if (mode === 'record')
      return {
        ok: true,
        auth: this.recordAuth(tx, op.func),
        retval: null,
        minResourceFee: '0',
        assembled: null,
        latestLedger: this.ledger,
      };
    for (const a of op.auth ?? []) {
      const bad = this.checkAuth(a);
      if (bad) return { ok: false, error: bad };
    }
    const fee = this.fees[fn] ?? 100_000;
    const assembled = TransactionBuilder.cloneFrom(tx, {
      fee: '100',
      sorobanData: new SorobanDataBuilder().setResourceFee(fee).build(),
    }).build();
    return {
      ok: true,
      auth: op.auth ?? [],
      retval: null,
      minResourceFee: String(fee),
      assembled,
      latestLedger: this.ledger,
    };
  }

  async send(tx: Transaction) {
    const hash = Buffer.from(tx.hash()).toString('hex');
    if (this.sendMode === 'throw') throw new Error('socket hang up');
    if (this.sendMode === 'try_later') return { status: 'TRY_AGAIN_LATER' as const, hash };
    if (this.sendMode === 'error')
      return { status: 'ERROR' as const, hash, error: 'txInsufficientFee' };
    const kp = Keypair.fromPublicKey(tx.source);
    if (
      !tx.signatures.some((s) =>
        kp.verify(
          Buffer.from(tx.hash()),
          Buffer.from(
            (s as unknown as { signature: { toBytes(): Uint8Array } }).signature.toBytes(),
          ),
        ),
      )
    )
      return { status: 'ERROR' as const, hash, error: 'txBadAuth' };
    if (this.txs.has(hash)) return { status: 'DUPLICATE' as const, hash };
    const cur = this.seq.get(tx.source) ?? 100n;
    if (BigInt(tx.sequence) !== cur + 1n)
      return { status: 'ERROR' as const, hash, error: 'txBadSeq' };
    if (Number(tx.timeBounds?.maxTime ?? 0) < this.now)
      return { status: 'ERROR' as const, hash, error: 'txTooLate' };
    this.sent.push(hash);
    if (this.sendMode === 'drop') return { status: 'PENDING' as const, hash };
    this.seq.set(tx.source, cur + 1n);
    this.ledger += 1;
    const op = tx.operations[0] as unknown as {
      func: xdr.HostFunction;
      auth?: xdr.SorobanAuthorizationEntry[];
    };
    const fail = this.sendMode === 'fail_onchain' || this.rules(op.func) !== null;
    if (!fail) this.apply(op.func);
    this.txs.set(hash, {
      status: fail ? 'FAILED' : 'SUCCESS',
      ledger: this.ledger,
      fee: BigInt(tx.fee),
      env: tx.toXDR(),
    });
    return { status: 'PENDING' as const, hash };
  }

  /** Lets a "dropped" transaction land later (the network included it after all). */
  include(hash: string, tx: Transaction) {
    this.sendMode = 'ok';
    const cur = this.seq.get(tx.source) ?? 100n;
    this.seq.set(tx.source, cur + 1n);
    this.ledger += 1;
    const op = tx.operations[0] as unknown as { func: xdr.HostFunction };
    this.apply(op.func);
    this.txs.set(hash, {
      status: 'SUCCESS',
      ledger: this.ledger,
      fee: BigInt(tx.fee),
      env: tx.toXDR(),
    });
  }

  private apply(func: xdr.HostFunction) {
    const { fn, call } = this.kind(func);
    if (fn === 'deploy') {
      const id = this.deployAddress(func);
      this.wasm.set(id, CHAIN.accountWasmHash);
      const signers = createArgs(func).constructorArgs[0]!;
      if (signers.type === 'scvVec') this.signers.set(id, signers.vec![0]!.toXDR('hex'));
      return;
    }
    if (fn === 'transfer') {
      const [from, to, amount] = call!.args.map((a) => scValToNative(a)) as [
        string,
        string,
        bigint,
      ];
      this.balances.set(from, (this.balances.get(from) ?? 0n) - amount);
      this.balances.set(to, (this.balances.get(to) ?? 0n) + amount);
      return;
    }
    const o = offerFromScVal(call!.args[0]!);
    const d = offerDigest(o);
    if (fn === 'accept') this.accepted.add(d);
    if (fn === 'revoke') this.accepted.delete(d);
    if (fn === 'create') {
      this.accepted.delete(d);
      this.used.add(d);
      const pot = this.potAddress(o.organizer, o.salt);
      this.pots.set(pot, o);
      this.wasm.set(pot, CHAIN.potWasmHash);
    }
  }

  async getTransaction(hash: string): Promise<TxLookup> {
    const t = this.txs.get(hash);
    if (!t)
      return {
        status: 'NOT_FOUND',
        latestLedgerCloseTime: this.now,
        oldestLedgerCloseTime: this.startTime,
      };
    return {
      status: t.status,
      ledger: t.ledger,
      feeCharged: t.fee,
      returnValue: null,
      envelopeXdr: t.env,
    };
  }

  async wasmHashOf(id: string) {
    return this.wasm.get(id) ?? null;
  }

  async view(contract: string, fn: string, args: xdr.ScVal[]) {
    const ok = (value: xdr.ScVal) => ({ ok: true as const, value });
    if (fn === 'get_context_rule') {
      const s = this.signers.get(contract);
      if (!s) return { ok: false as const, error: 'no contract' };
      return ok(
        xdr.ScVal.scvMap([
          entry('id', xdr.ScVal.scvU32(0)),
          entry('signers', xdr.ScVal.scvVec([xdr.ScVal.fromXDR(s, 'hex')])),
        ]),
      );
    }
    if (fn === 'balance')
      return ok(
        nativeToScVal(this.balances.get(scValToNative(args[0]!) as string) ?? 0n, { type: 'i128' }),
      );
    if (contract !== CHAIN.factory) return { ok: false as const, error: 'unknown' };
    if (fn === 'is_accepted')
      return ok(xdr.ScVal.scvBool(this.accepted.has(offerDigest(offerFromScVal(args[0]!)))));
    if (fn === 'pot_address') {
      const org = scValToNative(args[0]!) as string;
      const salt = Buffer.from(scValToNative(args[1]!) as Uint8Array).toString('hex');
      return ok(new Address(this.potAddress(org, salt)).toScVal());
    }
    const pot = scValToNative(args[0]!) as string;
    if (fn === 'is_pot') return ok(xdr.ScVal.scvBool(this.pots.has(pot)));
    if (fn === 'pot') {
      const o = this.pots.get(pot);
      if (!o) return ok(xdr.ScVal.scvVoid());
      return ok(
        xdr.ScVal.scvMap([
          entry('created_ledger', xdr.ScVal.scvU32(this.ledger)),
          entry('deadline', nativeToScVal(o.deadline, { type: 'u64' })),
          entry('organizer', new Address(o.organizer).toScVal()),
          entry('recipient', new Address(o.recipient).toScVal()),
          entry('salt', xdr.ScVal.scvBytes(Buffer.from(o.salt, 'hex'))),
          entry('terms_hash', xdr.ScVal.scvBytes(Buffer.from(o.termsHash, 'hex'))),
          entry('token', new Address(o.token).toScVal()),
        ]),
      );
    }
    return { ok: false as const, error: 'unknown fn' };
  }
}
