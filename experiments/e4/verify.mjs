// Verify E4/E5 evidence from chain data only. Usage: node verify.mjs <wallet C> <deploy hash> <payment hash>
import {
  rpc,
  Address,
  hash,
  TransactionBuilder,
  Networks,
  scValToNative,
} from '@stellar/stellar-sdk';
const [wallet, deployHash, payHash] = process.argv.slice(2);
const server = new rpc.Server('https://soroban-testnet.stellar.org');
const horizon = 'https://horizon-testnet.stellar.org';

const wasm = await server.getContractWasmByContractId(wallet);
console.log('wallet wasm sha256:', Buffer.from(hash(Buffer.from(wasm))).toString('hex'));

for (const h of [deployHash, payHash]) {
  const t = await (await fetch(`${horizon}/transactions/${h}`)).json();
  const env = TransactionBuilder.fromXDR(t.envelope_xdr, Networks.TESTNET);
  const op = env.operations[0];
  const creds = (op.auth ?? []).map((a) => {
    const c = a.credentials;
    const inner = c.address ?? c.addressV2;
    let signers = null;
    if (inner?.signature.type === 'scvMap') {
      // OZ smart account signature: map of signer -> proof. Show the signer kind and verifier only.
      const sig = scValToNative(inner.signature);
      const short = (v) =>
        JSON.parse(
          JSON.stringify(v, (k, x) =>
            x instanceof Uint8Array || Buffer.isBuffer(x)
              ? `<${x.length} bytes>`
              : typeof x === 'bigint'
                ? String(x)
                : x instanceof Map
                  ? Object.fromEntries(x)
                  : x,
          ),
        );
      signers = {
        context_rule_ids: short(sig.context_rule_ids),
        signers: short([
          ...(sig.signers instanceof Map ? sig.signers.keys() : Object.keys(sig.signers)),
        ]),
      };
    }
    return {
      type: c.type,
      address: inner ? Address.fromScAddress(inner.address).toString() : null,
      signature: inner ? inner.signature.type : null,
      signers,
    };
  });
  console.log(
    JSON.stringify({
      hash: h,
      successful: t.successful,
      ledger: t.ledger,
      source: t.source_account,
      feeAccount: t.fee_account,
      feeCharged: t.fee_charged,
      maxFee: t.max_fee,
      op: op.type,
      auth: creds,
    }),
  );
}
