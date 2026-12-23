# Recorded Testnet replay

Eight confirmed Stellar Testnet transactions from the payout tests of 20 to 22 December 2026 ([docs/payout-tests.md](../../docs/payout-tests.md)). Codex selected and verified them and wrote the checker. This is the only copy in the repository.

| File                | What it is                                                                                  | SHA-256                                                            |
| ------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `verified.json`     | Decoded records. The app's `/evidence` page reads this file                                 | `3bb6e2f9bab92f1be295c4d1bda73a9ef393e5737c63ac3da19a4ff2f82818ee` |
| `index.json`        | Record name to transaction hash                                                             | `cba74a95234c3889701fa32afc486caceb510864d621336769e4b2fa8576fb47` |
| `archive.json`      | Results and event data that the results commit to, so events survive the end of RPC history | `92cd0d9d8471026a9c940742d8b9d8cfbe3159fad836a81e8e25b363ef9ee280` |
| `check.cjs`         | The checker: saved copy first, then live RPC, then Horizon                                  | `07fe1a8da2f9259d0a6138c1907252056bdc54ca7dc0a9661d71474fac74aaf2` |
| `evidence.test.cjs` | Offline tests of the checker                                                                | `e68d59a778a07ec5670cea3265ac11d5a324d134d979bb0b8457ee60020446ef` |
| `VERIFY.md`         | Codex's description of what is and is not proved                                            | `7b62db6500b51c0443d49477b9e93088eb070fcf715c22ca4d638e4fcd42abf2` |

```bash
npm run verify:replay                # saved copy, then the live network
npm run verify:replay -- --offline   # saved copy only
npm run test:replay                  # tests, no network
```

Exit codes: 0 the chosen check passed, 1 something does not match, 2 some records could not be confirmed live.

## Integration point

- **Codex owns the checker and the data.** They are kept byte for byte, with one exception that Codex asked for: `evidence.test.cjs` reports the `Keo.html` comparison as skipped when that file is absent. Do not write a second verifier, and do not bundle this one into browser code.
- To update them, replace the files here and the SHA-256 values above and in `apps/web/test/replay.test.ts` in the same commit.
- The story text and step order live in `apps/web/src/lib/replay.ts`. Everything shown as a fact (amount, ledger, time, wallet, contract, events) is read from `verified.json`.
- Codex's `Keo.html` is not included. It embeds its own copy of the records and shows the same eight steps as `/evidence`, so keeping both would mean two versions to maintain. One of the offline tests compares that file when it is present; here it is reported as skipped.
- These transactions were made earlier with test wallets. Nothing in the simulated practice run creates or changes them.

`npm run verify:deployment` is a separate check with its own evidence in `contracts/testnet/`. It covers the contracts and the runs up to 20 December, not these eight.
