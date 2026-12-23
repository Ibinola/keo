// Is a step certain to cost more than Keo may pay, before anyone is asked for a passkey? (D65)
//
// The real fee is only known after the passkey signs, because the network then checks the signature
// and stores the approval. Before that, the ordinary ("record") simulation is wrong in both
// directions (measured on Testnet, 22 Dec 2026):
//   - too high: it prices the approval as if it were stored for the longest possible time;
//   - too low: it skips the wallet's own check, which renews two stored entries of the wallet.
// Both parts can be priced by the network itself without a signature, so nothing here models rent:
//   floor = recorded fee - approval overestimate + wallet renewal.
// It leaves out only the signature check's own computing, so it is a lower limit. A step is refused
// here only when even that is above its cap. Anything unclear lets the step continue: `submit`
// always simulates the signed transaction again and applies the same cap before Keo signs.
import {
  Account,
  Address,
  BASE_FEE,
  Operation,
  SorobanDataBuilder,
  StrKey,
  TransactionBuilder,
  xdr,
  type Transaction,
} from '@stellar/stellar-sdk';
import { TX_TIMEOUT_SECONDS, checkFee } from './policy';
import type { ChainDeps } from './sponsor';
import { planDeployment } from './wallet';

type Reader = Pick<ChainDeps, 'rpc' | 'now'> & { config: Pick<ChainDeps['config'], 'constants'> };

// OpenZeppelin stellar-accounts v0.8.0 (the pinned account wasm), smart_account/mod.rs. Confirmed
// against Keo's own Testnet transactions: an approval renews both entries to 30 days whenever they
// have less than 29 days left.
export const RENEW_TO_LEDGERS = 30 * 17_280;
export const RENEW_BELOW_LEDGERS = RENEW_TO_LEDGERS - 17_280;
/** Sizes of the stored approval for a classic account and for a contract account (XDR bytes). */
export const APPROVAL_BYTES = { account: 76n, contract: 72n } as const;
const TRIES = 3;
const TIMEOUT_MS = 8_000;

const unsent = () => new Account(StrKey.encodeEd25519PublicKey(Buffer.alloc(32)), '0');

/** The two wallet entries every passkey approval reads: rule 0 and its only signer. */
export const walletRuleKeys = (wallet: string): xdr.LedgerKey[] =>
  ['SignerData', 'ContextRuleData'].map((name) =>
    xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({
        contract: new Address(wallet).toScAddress(),
        key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(name), xdr.ScVal.scvU32(0)]),
        durability: xdr.ContractDataDurability.persistent,
      }),
    ),
  );

/** An account nobody uses: P-256's published generator point. Only simulated, never sent. */
const SAMPLE = {
  credentialId: Buffer.alloc(20, 7),
  publicKey65: Buffer.from(
    '046b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296' +
      '4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5',
    'hex',
  ),
};

export interface FloorRequest {
  call: xdr.InvokeContractArgs;
  /** The smart wallet that must approve. */
  wallet: string;
}

/** The lowest total fee the signed transaction can have, in stroops; null when it is not certain. */
export async function feeFloor(deps: Reader, p: FloorRequest): Promise<bigint | null> {
  const { rpc, config } = deps;
  const build = (op: xdr.Operation, data?: xdr.SorobanTransactionData): Transaction => {
    const b = new TransactionBuilder(unsent(), {
      fee: BASE_FEE,
      networkPassphrase: config.constants.network,
    })
      .addOperation(op)
      .setTimebounds(0, deps.now() + TX_TIMEOUT_SECONDS);
    return (data ? b.setSorobanData(data) : b).build();
  };
  const step = build(
    Operation.invokeHostFunction({
      func: xdr.HostFunction.hostFunctionTypeInvokeContract(p.call),
      auth: [],
    }),
  );
  const keys = walletRuleKeys(p.wallet);
  const lives = await rpc.lifetimes(keys);
  const due = keys.filter((_, i) => lives[i] != null && lives[i]! < RENEW_BELOW_LEDGERS);
  const renewal = (to: number) =>
    build(
      Operation.extendFootprintTtl({ extendTo: to }),
      new SorobanDataBuilder().setReadOnly(due).build(),
    );
  // The same call priced both ways shows what the approval overestimate is right now.
  const sample = await planDeployment(deps, SAMPLE, unsent());

  for (let i = 0; i < TRIES; i++) {
    const sims = await Promise.all([
      rpc.simulate(step, 'record'),
      rpc.simulate(sample.build(unsent(), []), 'record'),
      rpc.simulate(sample.build(unsent(), [sample.signed]), 'enforce'),
      ...(due.length
        ? [
            rpc.simulate(renewal(RENEW_TO_LEDGERS), 'record'),
            rpc.simulate(renewal(1), 'record'), // renews nothing: the cost of asking
          ]
        : []),
    ]);
    const fees: bigint[] = [];
    for (const s of sims) {
      if (!s.ok || !/^\d+$/.test(s.minResourceFee)) return null;
      fees.push(BigInt(s.minResourceFee));
    }
    // Prices move between ledgers, so only figures from one ledger may be combined.
    if (new Set(sims.map((s) => (s.ok ? s.latestLedger : -1))).size !== 1) continue;
    const [recorded, long, real, renewed = 0n, asked = 0n] = fees as [bigint, bigint, bigint];
    if (long < real || renewed < asked) return null;
    // Rounded up, so the floor can only come out lower than the truth.
    const over =
      ((long - real) * APPROVAL_BYTES.contract + APPROVAL_BYTES.account - 1n) /
        APPROVAL_BYTES.account +
      1n;
    const floor = recorded - over + (renewed - asked) + BigInt(BASE_FEE);
    return floor > 0n ? floor : 0n;
  }
  return null;
}

/**
 * Throws the ordinary fee refusal when the step cannot fit its cap, before a request is stored or
 * a passkey is asked for. Never approves anything, and never blocks on an unclear reading.
 */
export async function refuseCertainOverrun(
  deps: Reader,
  p: FloorRequest & { maxFee: number; timeoutMs?: number },
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const floor = await Promise.race([
    feeFloor(deps, p).catch(() => null),
    new Promise<null>((done) => {
      timer = setTimeout(() => done(null), p.timeoutMs ?? TIMEOUT_MS);
    }),
  ]).finally(() => clearTimeout(timer));
  if (floor !== null) checkFee(p.maxFee, floor.toString());
}
