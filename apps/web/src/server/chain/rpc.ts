// Stellar RPC adapter (Prompt 15). The sponsor, wallet, grant and activation services talk to the
// network only through this interface, so their rules run offline against a fake in tests.
import {
  Account,
  Contract,
  Operation,
  rpc,
  StrKey,
  TransactionBuilder,
  BASE_FEE,
  xdr,
  type Transaction,
} from '@stellar/stellar-sdk';

export type SimResult =
  | {
      ok: true;
      auth: xdr.SorobanAuthorizationEntry[];
      retval: xdr.ScVal | null;
      minResourceFee: string;
      /** The transaction with resources and fee from this simulation (enforce mode only). */
      assembled: Transaction | null;
      latestLedger: number;
    }
  | { ok: false; error: string };

export type TxLookup =
  | {
      status: 'SUCCESS' | 'FAILED';
      ledger: number;
      feeCharged: bigint;
      returnValue: xdr.ScVal | null;
      envelopeXdr: string;
    }
  | { status: 'NOT_FOUND'; latestLedgerCloseTime: number; oldestLedgerCloseTime: number | null };

export interface SendResult {
  status: 'PENDING' | 'DUPLICATE' | 'TRY_AGAIN_LATER' | 'ERROR';
  hash: string;
  error?: string;
}

export interface ChainRpc {
  latestLedger(): Promise<{ sequence: number; closeTime: number }>;
  sourceAccount(publicKey: string): Promise<Account>;
  simulate(tx: Transaction, mode: 'record' | 'enforce'): Promise<SimResult>;
  send(tx: Transaction): Promise<SendResult>;
  getTransaction(hash: string): Promise<TxLookup>;
  /** Executable wasm hash of a contract instance; null when there is no such contract. */
  wasmHashOf(contractId: string): Promise<string | null>;
  /** Read-only call (simulation only, nothing is signed or sent). */
  view(
    contractId: string,
    fn: string,
    args: xdr.ScVal[],
  ): Promise<{ ok: true; value: xdr.ScVal } | { ok: false; error: string }>;
}

const short = (e: unknown) =>
  String((e as Error)?.message ?? e)
    .split('\n')[0]!
    .slice(0, 200);
export const contractError = (s: string) => /Error\(Contract, #\d+\)/.exec(s)?.[0] ?? null;
const ZERO = StrKey.encodeEd25519PublicKey(Buffer.alloc(32));

/** Read-only calls are retried once after a short pause; sends are never retried here. */
async function twice<T>(f: () => Promise<T>): Promise<T> {
  try {
    return await f();
  } catch {
    await new Promise((r) => setTimeout(r, 800));
    return f();
  }
}

export function createRpc(url: string, network: string): ChainRpc {
  const server = new rpc.Server(url, { allowHttp: false });
  const raw: ChainRpc = {
    async latestLedger() {
      // getTransaction of an unknown hash reports the latest ledger and its close time together.
      const t = await server.getTransaction('0'.repeat(64));
      return { sequence: t.latestLedger, closeTime: Number(t.latestLedgerCloseTime) };
    },
    sourceAccount: (pk) => server.getAccount(pk),
    async simulate(tx, mode) {
      const sim = await server.simulateTransaction(
        tx,
        undefined,
        mode === 'enforce' ? 'enforce' : undefined,
      );
      if (rpc.Api.isSimulationError(sim))
        return { ok: false, error: contractError(sim.error) ?? short(sim.error) };
      return {
        ok: true,
        auth: sim.result?.auth ?? [],
        retval: sim.result?.retval ?? null,
        minResourceFee: String(sim.minResourceFee),
        assembled: mode === 'enforce' ? rpc.assembleTransaction(tx, sim).build() : null,
        latestLedger: sim.latestLedger,
      };
    },
    async send(tx) {
      const r = await server.sendTransaction(tx);
      return {
        status: r.status,
        hash: r.hash,
        ...(r.status === 'ERROR'
          ? { error: `send error ${String(r.errorResult?.result?.type ?? '').slice(0, 80)}` }
          : {}),
      };
    },
    async getTransaction(hash) {
      const r = await server.getTransaction(hash);
      if (r.status === 'NOT_FOUND')
        return {
          status: 'NOT_FOUND',
          latestLedgerCloseTime: Number(r.latestLedgerCloseTime),
          oldestLedgerCloseTime:
            r.oldestLedgerCloseTime === undefined ? null : Number(r.oldestLedgerCloseTime),
        };
      return {
        status: r.status === 'SUCCESS' ? 'SUCCESS' : 'FAILED',
        ledger: r.ledger,
        feeCharged: BigInt(String(r.resultXdr.feeCharged)),
        returnValue: r.status === 'SUCCESS' ? (r.returnValue ?? null) : null,
        envelopeXdr: r.envelopeXdr.toXDR('base64'),
      };
    },
    async wasmHashOf(contractId) {
      const key = new Contract(contractId).getFootprint();
      const r = await server.getLedgerEntries(key);
      const entry = r.entries[0];
      if (!entry) return null;
      const data = entry.val;
      if (data.type !== 'contractData') return null;
      const val = data.contractData.val;
      if (val.type !== 'scvContractInstance') return null;
      const exe = val.instance.executable;
      if (exe.type !== 'contractExecutableWasm') return null;
      return Buffer.from(exe.wasmHash.toBytes()).toString('hex');
    },
    async view(contractId, fn, args) {
      const tx = new TransactionBuilder(new Account(ZERO, '0'), {
        fee: BASE_FEE,
        networkPassphrase: network,
      })
        .addOperation(
          Operation.invokeContractFunction({ contract: contractId, function: fn, args }),
        )
        .setTimeout(60)
        .build();
      const sim = await server.simulateTransaction(tx);
      if (rpc.Api.isSimulationError(sim))
        return { ok: false, error: contractError(sim.error) ?? short(sim.error) };
      return sim.result?.retval
        ? { ok: true, value: sim.result.retval }
        : { ok: false, error: 'no return value' };
    },
  };
  return {
    ...raw,
    latestLedger: () => twice(() => raw.latestLedger()),
    sourceAccount: (pk) => twice(() => raw.sourceAccount(pk)),
    simulate: (tx, mode) => twice(() => raw.simulate(tx, mode)),
    getTransaction: (h) => twice(() => raw.getTransaction(h)),
    wasmHashOf: (id) => twice(() => raw.wasmHashOf(id)),
    view: (id, fn, args) => twice(() => raw.view(id, fn, args)),
  };
}
