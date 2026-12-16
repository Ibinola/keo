# Feasibility experiments

Gate 1 verdicts (16 Dec 2026): E1 to E5 passed within their tested boundaries. E6 is a technical pass; hosted operational readiness (service, persistence, funded treasury) is pending. E7 recipient-only release passed. K25 is partially validated: ed25519 co-signing passed, passkey co-signing is unproven, and direct deployment does not bind the wasm hash (resolved by the factory, D22, D23). Experiments validate feasibility only; no product requirement is implemented. E8 and E9 are **Not run** and stay conditional. E1 to E7 decided the architecture ([architecture.md](architecture.md)). E8 and E9 are conditional and start only after the core works. Record evidence (hashes, command output, links) in this file or in `experiments/`. Experiment code and results are historical evidence and stay unchanged; the product contracts are separate code in `contracts/` (K07, D28).

| ID  | Question                                                                                    | Pass condition                                                                                                                             | Evidence required                           | Fallback                                                                                                   | Status                                                                                                        |
| --- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| E1  | Does a deployed testnet collection contract receive the intended asset?                     | A bare pot holds Circle test USDC sent to its contract address; the asset's decimals are read on-chain                                     | Contract ID, transfer hash, decimals output | Use the labelled Keo test asset everywhere and disclose it                                                 | **Passed** 15 Dec 2026 (see Evidence)                                                                         |
| E2  | Do personal muxed payment addresses support contribution attribution?                       | Transfers to member numbers 1, 2 and 3 raise the pot balance and can be told apart                                                         | Three hashes, parsed ids                    | Per-member forwarding contract or memo-based accounts; re-plan the same day                                | **Passed** 15 Dec 2026 (see Evidence)                                                                         |
| E3  | Do transfer events contain enough to match a payment?                                       | RPC returns token and pot events with `to_muxed_id`, amount, sender, hash and event index; wrong-asset transfers can or cannot be detected | Sample event JSON                           | Read transaction results per pot; document the wrong-asset limitation                                      | **Passed** 15 Dec 2026 (see Evidence)                                                                         |
| E4  | Can a passkey-controlled account pay a personal destination?                                | A Smart Account Kit wallet signs a token transfer to a W address on testnet                                                                | Hash; fee payer shown                       | Build the call with the JS SDK and use the kit only to sign; last resort a real external wallet, disclosed | **Passed** 15 Dec 2026: virtual authenticator and a real Touch ID passkey (see Evidence)                      |
| E5  | Can transaction fees be sponsored reliably?                                                 | A sponsor submits the passkey payment and a judge path needs no Keo secret                                                                 | Hash with fee payer, setup steps            | Own fee-bump endpoint on the hosted app; self-run pays fees from Friendbot-funded accounts                 | **Passed** 15 Dec 2026 (see Evidence)                                                                         |
| E6  | Can test funding be reproduced?                                                             | Faucet amount and limits on Stellar testnet confirmed; scripted grant works; fallback asset funds wallets                                  | Faucet response, grant hashes               | Fallback asset for self-run; smaller hosted demo                                                           | **Passed** 16 Dec 2026, technical validation only (see Evidence)                                              |
| E7  | Does the contract enforce recipient-only release, and can the recipient co-sign deployment? | Contract tests for the release rules pass on testnet; a stranger's early release fails; a co-signed create succeeds                        | Test output, failed-call hash, create hash  | Recipient-only release is non-negotiable; if co-signing fails, acceptance stays app-level and is disclosed | **Passed** 16 Dec 2026: release (D04) passed; K25 co-signing passed with ed25519 accounts only (see Evidence) |
| E8  | Can Circle CCTP integrate with the contribution flow? (conditional)                         | USDC burned on Base Sepolia arrives at a Keo wallet, ideally at a W address                                                                | Hashes on both chains                       | Leave K30 out; Assad pays from his Keo wallet                                                              | Not run                                                                                                       |
| E9  | Is a suitable NGN exchange-rate source available? (conditional)                             | A feed or API returns NGN per USD with a timestamp, free for testnet use                                                                   | Response sample, terms                      | Labelled fixed demo rate (the default)                                                                     | Not run                                                                                                       |

E6 splits in two. Technical validation (can funds be provisioned reproducibly) is due by gate 1. Operational accumulation (collecting enough test funds for the seed and judge wallets) runs later; see [hackathon.md](hackathon.md).

## Evidence

### E1: passed on Stellar testnet, 15 Dec 2026

Tools: Stellar CLI 30.0.1 (built into the git-ignored `.tools/`), Soroban Rust SDK 30.0.0. Code: [experiments/e1/pot](../experiments/e1/pot), a throwaway bare pot with no release function. It is not the product contract.

| Check          | Result                                                                                                                                                                                                           |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Asset          | Circle testnet USDC, issuer `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`, contract `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` (derived with the CLI; issuer matches Circle's docs) |
| Decimals       | 7, read on-chain from the asset contract and again through the pot                                                                                                                                               |
| Pot            | `CBDZN4JTFPKX6TA5PDNLS3TVFXBJGCTS55V5OKMETVT3LLVF2PFU5AXM`, [deployment](https://stellar.expert/explorer/testnet/tx/6bf42afb55fae3838c400ae269ab0ca09fa9c936b52e84ef45e65a6ddb89e07e)                            |
| Transfer       | [1.5625 USDC (15,625,000 base units) from the test account to the pot's contract address](https://stellar.expert/explorer/testnet/tx/30becac7312c77ea5b0d903249a451322eea6119195a30911d500117ee32ea24)           |
| Pot balance    | 0 before, 15,625,000 after, read through the pot's own `balance()`                                                                                                                                               |
| Sender balance | 20 USDC before, 18.4375 USDC after                                                                                                                                                                               |

This proves a deployed contract can hold the Circle testnet USDC. It does not test personal payment addresses (E2), events (E3), passkeys (E4) or release (E7).

### E2: passed on Stellar testnet, 15 Dec 2026

The unchanged E1 pot received payments at three personal W addresses with **no deposit function**. The asset contract's `transfer` takes a `MuxedAddress` destination, credits the underlying pot (C address) and does not call the pot's code. No new deployment was needed.

W addresses (pot `CBDZN4JT…5AXM` plus member number), encoded with `stellar strkey encode '{"muxed_contract":{"contract_id":"4796f1332bd57f4c1d78dab96e752dc2930a72ef6bd729849d67b5aea5d3cb4e","id":N}}'` and round-tripped with `strkey decode`. JS SDK 17.4.0 also has `StrKey.encodeMuxedContract`.

| Member | W address                                                               |
| ------ | ----------------------------------------------------------------------- |
| 1      | `WBDZN4JTFPKX6TA5PDNLS3TVFXBJGCTS55V5OKMETVT3LLVF2PFU4AAAAAAAAAAAAENC6` |
| 2      | `WBDZN4JTFPKX6TA5PDNLS3TVFXBJGCTS55V5OKMETVT3LLVF2PFU4AAAAAAAAAAAAJ4R6` |
| 3      | `WBDZN4JTFPKX6TA5PDNLS3TVFXBJGCTS55V5OKMETVT3LLVF2PFU4AAAAAAAAAAAANMA6` |

Command per payment: `stellar contract invoke --id <USDC contract> --source keo-e1 --network testnet -- transfer --from <test account> --to <W address> --amount <base units>`.

| #   | Member     | Amount (base units) | Transaction                                                                                                              |
| --- | ---------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 1   | 1          | 100,000 (0.01 USDC) | [75aec768…](https://stellar.expert/explorer/testnet/tx/75aec7683c37293cd9f919c0fd00baa51baa6d432dde77d789001de0abe4bde4) |
| 2   | 2          | 200,000 (0.02 USDC) | [9da974cd…](https://stellar.expert/explorer/testnet/tx/9da974cdf2fbdfccd137d1ec37e003e9e3713c30e89d1f3be3e11797c29dbb53) |
| 3   | 3          | 300,000 (0.03 USDC) | [78069245…](https://stellar.expert/explorer/testnet/tx/78069245e995b23134497650ae9ed03dd68a46499dbb88e80dc1dfebdec804e3) |
| 4   | 1 (repeat) | 100,000 (0.01 USDC) | [008784b1…](https://stellar.expert/explorer/testnet/tx/008784b1a234a33342daa175c44ac5eb2486e2fc4e649bea713b7f2736face06) |

Balances read on-chain: pot 15,625,000 before, 16,325,000 after (+700,000, all four payments in one underlying balance). Test account 184,375,000 before, 183,675,000 after. Spent 0.07 test USDC. No faucet request.

### E3: passed on Stellar testnet, 15 Dec 2026

Code: [experiments/e3/parse-events.mjs](../experiments/e3/parse-events.mjs) (JS SDK 17.4.0, isolated `package.json`). Reproduce with `cd experiments/e3 && npm ci && node parse-events.mjs` (live RPC, within the retention window) or `node parse-events.mjs --from-file events.sample.json` (saved events, offline). The parser reads only RPC events; it never uses the sending commands' recipient list.

**Where the data is.** The asset contract emits the event, not the pot. Topics are `["transfer", from, to, "USDC:<issuer>"]`, and `to` is the **plain pot C address**, not the W address. A W payment's data is a map `{ amount: i128, to_muxed_id: u64 }`; a plain payment's data is just `amount: i128`. `to_muxed_id` survived submission, ledger close and RPC `getEvents` retrieval for all four payments.

**Filter strategy.** `getEvents` with `type: contract`, `contractIds: [USDC contract]`, topics `[["transfer", "*", <pot address ScVal>, "*"]]`, paged with the returned cursor. Filtering on the `to` topic is essential: the USDC contract emits a steady stream of unrelated transfers. Testnet RPC (v30.0.1) reported a retention window of 120,960 ledgers (about 7 days), so the indexer must store events as it reads them.

Sanitized example (member 1, first payment), as normalised by the parser:

```json
{
  "id": "0026929711233933312-0000000000",
  "eventIndex": 0,
  "ledger": 6270062,
  "closedAt": "2026-12-15T22:32:43Z",
  "txHash": "75aec7683c37293cd9f919c0fd00baa51baa6d432dde77d789001de0abe4bde4",
  "contractId": "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  "name": "transfer",
  "from": "GC724N5VIFPS6R5AGQH45SQACR2QTRGJFVML5LCCBNY353TAOZHESSD2",
  "to": "CBDZN4JTFPKX6TA5PDNLS3TVFXBJGCTS55V5OKMETVT3LLVF2PFU5AXM",
  "asset": "USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
  "amount": "100000",
  "muxed": { "type": "ScValU64", "value": "1" }
}
```

All five saved events are in [experiments/e3/events.sample.json](../experiments/e3/events.sample.json). Each `txHash` was checked with `getTransaction`: status SUCCESS, same ledger.

Reconstruction from events only:

| Bucket                                                                                                                                                                     | Payments | Base units     | USDC       |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | -------------- | ---------- |
| Member 1                                                                                                                                                                   | 2        | 200,000        | 0.02       |
| Member 2                                                                                                                                                                   | 1        | 200,000        | 0.02       |
| Member 3                                                                                                                                                                   | 1        | 300,000        | 0.03       |
| Unassigned (E1 direct transfer [30becac7…](https://stellar.expert/explorer/testnet/tx/30becac7312c77ea5b0d903249a451322eea6119195a30911d500117ee32ea24), no `to_muxed_id`) | 1        | 15,625,000     | 1.5625     |
| **Total**                                                                                                                                                                  | **5**    | **16,325,000** | **1.6325** |

The total equals the pot's on-chain balance. Five payments, three member references.

Checks:

- **Replay:** the parser processes the same events three times in mixed order. Totals and counts do not change, because accumulation is keyed by the RPC event `id` (`<TOID>-<event index>`, unique per event; equivalent to transaction hash plus event index).
- **Unknown member:** with only members 1 and 2 registered (`--known 1,2`), member 3's payment is classified as `unknown-member` and still counted in the pot total.
- **Muxed id type:** the same field on unrelated testnet transfers carried strings such as memo text (`"Rebalance"`) from classic payments to muxed G accounts. Only a `u64` `to_muxed_id` is a Keo member number; anything else is Unassigned.
- **Other assets:** the same topic query without `contractIds` returned 5 events from 1 token contract, so no foreign asset reached the pot. A foreign asset would come from a different contract ID or SEP-11 string; it must be shown as "other asset", never added to the USDC total. Not tested with a real foreign asset; no deployment was made for it.
- **Attribution is not identity:** a member number shows which personal address received a payment. The `from` field shows which account sent it. Neither proves who the person is, and anyone can pay any member's address. The app labels this "paid to Benard's address", not "Benard paid".

### E3 correction, 15 Dec 2026

An independent review found that the first parser added foreign-asset transfers to the USDC total and payment count, and that the replay check compared member totals only. Fixed: accounting moved to [experiments/e3/lib.mjs](../experiments/e3/lib.mjs). Foreign assets are reported separately by contract ID and asset string, as raw amounts, never in USDC units. The replay check now compares every category (members, unknown members, unassigned, foreign assets), every count and every total. Six deterministic regression tests in [experiments/e3/test](../experiments/e3/test) cover both issues and run in CI (`npm run test:experiments`). The E2/E3 results above are unchanged.

### E4: passed, 15 Dec 2026 (virtual authenticator and real Touch ID)

A passkey-controlled OpenZeppelin smart account paid Circle test USDC to member 1's W address on the E1 pot.

- **Versions:** smart-account-kit 0.11.1 (npm), @stellar/stellar-sdk 17.4.0 (deduplicated with the kit), OpenZeppelin stellar-accounts v0.8.0 account WASM `c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1`, WebAuthn verifier `CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F` (both from the kit's testnet defaults). The kit's optional wallet-kit peer is not installed (`.npmrc`: `legacy-peer-deps`).
- **W destinations:** supported directly. `kit.transfer(token, W…, amount)` validates muxed contract addresses (`allowMuxed: true`) and signs a direct token `transfer`. No fallback was needed.
- **Authenticator:** Chrome's DevTools virtual WebAuthn authenticator (CTAP2, internal, user verification on), driven by [experiments/e4/run-virtual.mjs](../experiments/e4/run-virtual.mjs) with playwright-core 1.66.0 and the installed Google Chrome. It creates a real P-256 passkey inside the browser. This is a genuine WebAuthn ceremony, but not a hardware authenticator.
- **Code:** [experiments/e4](../experiments/e4): `web/main.js` (kit usage), `server.mjs` (local page and sponsor), `verify.mjs` (chain checks).

| Item                                            | Value                                                                                                                                                                                                                            |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Smart account                                   | `CADKUSUTIXEHR4TA4DTDYMMDDLLYPMQNYKZJKCXW6SK2L53PP5RJU24M` (WASM hash read on-chain: `c514d35e…`, matches)                                                                                                                       |
| Deployment                                      | [d84f86d1…](https://stellar.expert/explorer/testnet/tx/d84f86d143fd7d5dcdf8917038c29e0852d7e38f185539101c064105d7255b42), ledger 6270272                                                                                         |
| Funding (0.02 USDC from the experiment account) | sent with the project CLI; wallet balance 0 → 200,000                                                                                                                                                                            |
| Payment (0.005 USDC to member 1)                | [ee877b22…](https://stellar.expert/explorer/testnet/tx/ee877b22bc1ba1cb2a94c4cd486c732957d3b876bc0f17ac3160e89b2b57a015), ledger 6270284                                                                                         |
| Authorization                                   | one `sorobanCredentialsAddressV2` entry for the smart account; signature map `{ context_rule_ids: [0], signers: { External(CC7EKIHQ…, 65-byte P-256 key + credential id) } }`; the account's `__check_auth` accepted it on-chain |
| Balances                                        | wallet 200,000 → 150,000 (−50,000 exactly); pot 16,325,000 → 16,375,000                                                                                                                                                          |
| Attribution                                     | live `node experiments/e3/parse-events.mjs`: event `ee877b22…` from `CADKUS…`, `to_muxed_id` u64 1 → member 1 now 3 payments, 250,000                                                                                            |

A first automated run deployed wallet `CDPL7KKPEFRDT7UHL6GJKORGGANZLVKTMULJ4DA2RK5I4Z26GWEYIRXM` ([6857cf1e…](https://stellar.expert/explorer/testnet/tx/6857cf1eecc975464ebdeb51d8b742c039658bab3df01d04c30e185e8e703047)) and funded it with 0.02 USDC, but its payment was refused by the sponsor (a policy bug, below). Its virtual passkey was destroyed with the browser, so those 0.02 USDC are stranded. This is a real limitation: **losing the passkey loses the wallet** until recovery signers exist.

Reproduce (automated): `cd experiments/e4 && npm ci && npm run build && node server.mjs`, then in a second terminal `node run-virtual.mjs` (needs Google Chrome, the project-local CLI and the funded `keo-e1` identity).

Real-device run (done): with `node server.mjs` running, the maintainer opened <http://localhost:5174> in the in-app browser on a Mac, created the wallet and approved the payment with **Touch ID**. The wallet was funded with the project CLI between the two steps (`transfer … --to <wallet C> --amount 200000`).

| Item                                                                      | Value                                                                                                                                    |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Smart account                                                             | `CDDUJ6Y6K5REUWXRJUYHDJUY34B4XRBLQ62V3RETROM3YJAI2GORDFQH` (WASM hash `c514d35e…`, matches)                                              |
| Deployment (sponsor-paid, 382,497 stroops)                                | [6ec84f9d…](https://stellar.expert/explorer/testnet/tx/6ec84f9d871e4f11b58f72e40fa8819c66375259af3832d31bf4a5a4bb1f63c9)                 |
| Funding (0.02 USDC)                                                       | [2bf03656…](https://stellar.expert/explorer/testnet/tx/2bf03656113aeb9ae999eac47c8cd43546cd40010ad5f538f0c49d4e7f7d33d8)                 |
| Payment, Touch ID (0.005 USDC to member 1; sponsor-paid, 765,145 stroops) | [c56ac396…](https://stellar.expert/explorer/testnet/tx/c56ac3962881057f67e748b4ef495586f8f78fe3f0afc8fa1d417451b5d4361d), ledger 6270350 |
| Authorization                                                             | `sorobanCredentialsAddressV2` for the wallet; signer `External(CC7EKIHQ…, P-256 key + credential id)`, context rule 0                    |
| Balances                                                                  | wallet USDC 200,000 → 150,000; wallet XLM 0; pot 16,375,000 → 16,425,000                                                                 |
| Attribution                                                               | E3 parser: `c56ac396…` from `CDDUJ6…`, `to_muxed_id` 1 → member 1 now 4 payments, 300,000                                                |

### E5: passed, 15 Dec 2026

A project-controlled testnet sponsor paid every fee. The contributor's wallet holds no XLM.

- **Mechanism:** [experiments/e4/sponsor.mjs](../experiments/e4/sponsor.mjs) speaks the kit's relayer protocol (`POST { func, auth }` → `{ success, data: { hash } }`). It never receives or signs a client-built envelope. It validates the host function and authorization with [policy.mjs](../experiments/e4/policy.mjs), builds its own transaction with its own account as source, simulates, checks that simulation kept the client's authorization unchanged, enforces a fee cap, signs and submits.
- **Policy (13 tests in `experiments/e4/test`, run in CI):** only the settlement token's `transfer`; payer must be a smart account (C address) and the sole signer; destination must be the pot or one of its W addresses; amount 1 to 1,000,000 base units; exactly one authorization entry, address credentials only (V1 or Protocol 30 V2), no sub-invocations, matching the call exactly; source-account credentials refused (they would make the sponsor authorize); deployments only of the approved account WASM through the kit's sign-only deployer; total fee ≤ 1,100,000 stroops; 10 requests per minute per IP, 5 transfers per payer per day, 50 sponsored transactions per day.
- **Sponsor account:** `GC7ZLFZRPVDTCYBIR6KCZFWA4MGHE2DJZXU4O3SBYGEL2ZTDYM6IX736`, created by the server on first start and funded by Friendbot. Its key is in `experiments/e4/.local/` (git-ignored, mode 600). A judge's run creates its own sponsor the same way, so nobody needs our credentials.
- **Bug found and fixed during the run:** the kit signs with `sorobanCredentialsAddressV2`; the first policy accepted only V1 and refused the payment. The policy now accepts V1 and V2 address credentials and still refuses source-account credentials.

| Cost                       | Who pays                                                           | Evidence                                        |
| -------------------------- | ------------------------------------------------------------------ | ----------------------------------------------- |
| Wallet deployment fee      | Sponsor: 381,372 stroops (0.038 XLM)                               | `d84f86d1…`: source and fee account `GC7ZLFZR…` |
| Payment fee                | Sponsor: 763,974 stroops (0.076 XLM), mostly WebAuthn verification | `ee877b22…`: source and fee account `GC7ZLFZR…` |
| Wallet funding (test USDC) | Experiment account (in a hosted demo: the test-funds treasury, E6) | wallet 0 → 200,000                              |
| Contribution               | Contributor's smart account: exactly 50,000 base units             | wallet 200,000 → 150,000                        |
| Contributor XLM            | None: wallet native balance 0 throughout                           | `balance` on the XLM asset contract returns 0   |

Sponsor XLM after the experiment: 9,999.8473282 of 10,000 (Friendbot).

**Not used:** SDF's hosted relayer proxy (OpenZeppelin Channels) only accepts its own demo origin, and using it from Keo would mean working around its access controls. Running our own copy of that proxy needs an OpenZeppelin Relayer API key, which is an account decision for the maintainer.

### Findings for E6 (test funding)

- Circle's public faucet lists Stellar Testnet. It sent 20 USDC to a G account that already had the USDC trustline.
- The USDC arrived about 9 minutes after the request, although the page said it "should appear shortly". A second request within that window was refused: "Limit exceeded ... 2 hours".
- The faucet is behind reCAPTCHA, so scripted grants from it are not possible. The hosted demo therefore cannot request from the faucet per judge. A treasury account that holds faucet USDC, or the fallback asset, is still needed.
- We sent to a G account and then transferred to the pot. Whether the faucet form accepts a contract (C) address was not tested.

### E6: passed (technical validation), 16 Dec 2026

Code: [experiments/e6](../experiments/e6) (`lib.mjs` grant policy and exact amounts; `checks.mjs` session checks; 11 deterministic tests in CI; `hosted.mjs`; `fresh.mjs`). Commands: `cd experiments/e6 && npm ci && npm test`; `node hosted.mjs` (needs the maintainer's `keo-e1` identity, so it is **not** a judge command); `node fresh.mjs --sessions 2` (judge command, needs only Node, network, and `stellar contract build` in `experiments/e1/pot` for the pot wasm). The stale E4 server (PID 41711, `node server.mjs` in `experiments/e4`, port 5174) was identified and stopped.

**A. Hosted grant of Circle testnet USDC (no faucet request made).** The treasury key never entered the script: the project-local CLI signs as `keo-e1`. A hosted service would hold the key as a server secret.

| Step                                        | Result                                                                                                                                                 |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Treasury `GC724N5V…SSD2`                    | 18.3075 USDC before, 18.2975 after                                                                                                                     |
| Wallet `CDDUJ6Y6…FQH` (E4 Touch ID wallet)  | 0.0150000 → 0.0250000 USDC; delta equals the grant exactly (100,000 base units)                                                                        |
| Grant tx                                    | [`cf0f43fd…a681`](https://stellar.expert/explorer/testnet/tx/cf0f43fdee62fde056d00ecc71abd8347efc9349044a98bda42255395e60a681), ledger 6270458 SUCCESS |
| Duplicate, other IP, same wallet            | Refused (`duplicate-wallet`), returns the first hash, nothing sent; also refused on a second process run (grant ledger persisted in `.local/`)         |
| Invalid wallet                              | Refused before any balance read                                                                                                                        |
| Treasury below floor                        | Refused (`treasury-low`); pending grants count against the treasury, so concurrent requests cannot overdraw it (unit test)                             |
| Real insufficient balance                   | Transfer of 1000× the treasury balance fails in chain simulation (`Error(Contract, #10)`, the token's balance error); nothing submitted                |
| Send failure                                | Releases the wallet and its quota so a retry is allowed                                                                                                |
| Treasury XLM (fee paid by treasury, not E5) | 9999.2958643 → 9999.2952144 (0.00065 XLM per grant)                                                                                                    |

Separation from E5: the grant path pays its own fee from the treasury account and never imports the sponsor. The sponsor (E5) only pays contribution and deployment fees. They can share a server but must keep separate keys and caps.

Proposed limits (defaults in `lib.mjs`, tested): one grant per wallet for life; 3 grants per IP per 24 hours; 40 grants per day overall; 5 USDC per grant; treasury never granted below a 20 USDC floor. The live run used 0.01 USDC and a 10 USDC floor to preserve the treasury.

**B. Fresh-clone self-issued asset `KEOTEST` (never called USDC).** Two independent sessions, run with `HOME` pointed at an empty directory to show no maintainer files are read; only Friendbot funds accounts.

| Check                        | Session 1                                                                                          | Session 2                         |
| ---------------------------- | -------------------------------------------------------------------------------------------------- | --------------------------------- |
| Asset                        | `KEOTEST:GBJWTMV5…JZHE`                                                                            | `KEOTEST:GAPL3U63…7YBK`           |
| Token contract               | `CDFXZ6XR…WQAP`                                                                                    | `CCUMI2RR…3RTO`                   |
| Pot (E1 contract, unchanged) | `CBMM5D3M…F7AU`                                                                                    | `CACQBCVO…IP5A`                   |
| Identity and precision       | name `KEOTEST:<issuer>`, symbol `KEOTEST`, decimals 7                                              | same                              |
| Wallet funding               | mint 1,000 → distributor → wallet 100; wallet debited exactly 9.25                                 | same                              |
| Transfer compatibility       | G wallet to W addresses (members 1, 2), plain pot, and a C address (3.0 received)                  | same                              |
| Accounting (E3 code)         | member 1: 2 payments 7.5; member 2: 1 payment 1.5; unassigned 0.25; pot balance 9.25               | identical, no cross-contamination |
| Tx hashes                    | All 9 per session, in full: [evidence-2026-12-16.json](../experiments/e6/evidence-2026-12-16.json) | same file                         |

Isolation: issuer, token and pot differ per session; session 2's events add nothing to session 1's totals.

**Evidence status (corrected 16 Dec).** Verified: for both sessions, the mint, wallet funding, SAC deployment, pot deployment, four pot payments and the C-address transfer (9 transactions each). Their full hashes were recovered verbatim from the run's saved stdout and each returned `SUCCESS` from Stellar RPC `getTransaction` (ledgers 6270472 to 6270496); see [evidence-2026-12-16.json](../experiments/e6/evidence-2026-12-16.json). Unavailable: the three trustline transactions and the wasm upload per session were never printed, so their hashes are not recorded. Their effects are implied by the later transfers succeeding, not separately evidenced.

**Correction to `fresh.mjs` (16 Dec).** Run without `--sessions`, the first version parsed the count as `NaN`, ran no session and still printed `ALL CHECKS PASSED`. The recorded run used `--sessions 2` explicitly, so its result stands. Now the count defaults to 2. Missing, non-integer, zero, negative or over-5 values exit with an error. Success needs every requested session to run and pass exact per-member amounts and payment counts, the unassigned total, balances, and pairwise isolation. The checks live in `checks.mjs`, with 5 deterministic tests that use the recorded identities and no network.

**Future requirements recorded from E6.**

- Seeded demo accounts need balances that match their scenario, funded separately from the trial grant. Example: Assad's 6.25 USDC contribution is more than the standard 5 USDC grant.
- Production grant persistence must stay correct across concurrent processes, crashes and uncertain transaction outcomes, such as a submit timeout where the transfer may or may not have landed. It must never issue a duplicate grant. The experiment's in-process reservation and release-on-error do not meet this. A timed-out send releases the wallet and would allow a second grant. Use a durable unique reservation per wallet, and reconcile on-chain (by transaction hash or recipient transfer events) before any retry.

**Limitations.** The hosted service, HTTP endpoint, persistence and authentication are not built. Per-IP limits are trivially evaded by IP rotation; the per-wallet and global caps are the real bound. A funded-wallet cap does not stop one person creating many wallets. Treasury USDC (18.2975) is only a technical proof: it is below the default 20 USDC floor, so the default limits would grant nothing today; the demo needs a funded treasury. Accumulating funds (one faucet request per address every 2 hours, behind reCAPTCHA) is the operational task due 22 Dec. KEOTEST is not USDC: the UI must show asset code, issuer and "test asset". The E1 pot wasm is reused unchanged. The SAC's default name embeds the issuer, which makes the label unambiguous.

### E7: recipient-only release, 16 Dec 2026

**Verdicts.** E7 core (recipient-only release, D04): **passed**, by 17 Rust contract tests and a testnet run. K25 recipient co-signing: **passed for ordinary ed25519 testnet accounts** (real signatures). **Not demonstrated with passkey smart accounts.** The approach looks compatible, but that is an assessment, not evidence.

Code: [experiments/e7](../experiments/e7) (`pot/` contract and tests, `run.mjs` testnet run). Commands are in its README. CI now has a `contracts` job: pinned Stellar CLI 30.0.1 (SHA-256 checked), then `stellar contract build` and `cargo test`. The E1 pot was not used (it has no release function).

**Contract.** `__constructor(organizer, recipient, token, deadline, terms_hash)` requires `organizer.require_auth()` and `recipient.require_auth()`. It rejects a deadline that is not in the future or more than 5 years ahead, a recipient that is the pot or the token, and a token that does not answer `decimals()`. The constructor stores the token's decimals. `terms_hash` is a 32-byte digest of the off-chain terms, so no personal data goes on-chain. Constructors run once, and no init, setter, admin, withdraw, sweep or upgrade function exists. The pot is a plain wasm executable, so nobody can swap its code. `release(caller)` requires the caller's signature. Before the deadline (ledger timestamp `< deadline`) and before the first positive payout, only the organizer may call it. From `deadline` onwards, or once `payouts > 0`, anyone may. It sends the whole settlement-token balance to the stored recipient and has no destination parameter. A zero balance returns 0 and writes nothing. Totals use checked arithmetic, and each payout emits a `Released` event. If the token transfer fails, the whole invocation reverts, so the state is untouched.

**Rust tests (17, all pass).** Authorization uses `mock_auths` with named signers or real authorization entries, never `mock_all_auths` on a tested path.

- **Creation and terms:** initialization; invalid configurations (7 cases); reinitialization (`__constructor` cannot be called on a deployed pot); co-signed creation through a real deployer.
- **Co-signing rejections:** missing recipient, missing organizer, a stranger signing for the recipient, a recipient signature for another deadline, and one for another pot address are all refused. The exact signatures succeed at the predicted address.
- **Release authorization:** organizer early release, a stranger early release refused, and naming the organizer without its signature refused. The recipient cannot be redirected. Third party after the deadline. Exact boundary (`deadline - 1` refused, `deadline` allowed). An empty release, by the organizer or a stranger, leaves the pot locked.
- **Payout behaviour:** late payment, then public release, then a repeated empty release; multiple contributors and cumulative deposits; goals do not block a 1-unit release; a wrong asset is ignored and stays in the pot.
- **Failure and totals:** a failed payout (issuer freezes the recipient) changes nothing, then a retry succeeds; the cumulative released amount is exact over 4 payouts.

A finding during testing: `Env::register` runs constructors in recording-auth mode, so it cannot prove a constructor signature is required. The creation tests deploy the built wasm through a deployer contract instead, with explicit `SorobanAuthorizationEntry`s that the host matches.

**Testnet run** (`node run.mjs`, 16 Dec 2026; full output in [evidence-2026-12-16.json](../experiments/e7/evidence-2026-12-16.json)). All accounts were generated and Friendbot-funded. The organizer `GAMHX7UO…DTVB` was the source of every deployment. The recipient `GCBZ3BW3…UNOS` signed its constructor authorization entry with its own key. Wasm SHA-256: `317a6364…7d18`.

| Pot | Token                                                          | Contract                                                   | Deploy tx                                                                                                                      |
| --- | -------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| A   | `KEOTEST:GA26EWYG…SU3K` (`CDMAB4YY…HQ7O`, 7 decimals)          | `CC7WSKPS5KH7N3I2XHGRGO6R6BDBSVUAZZWG6IZQYXC44GCZFVCH4IUK` | [`5e2ef6bd…54b3`](https://stellar.expert/explorer/testnet/tx/5e2ef6bd83a3b82c096783aea29b628a6ecb40097c3ceee58dd93273090354b3) |
| B   | same KEOTEST, 75-second deadline                               | `CBGHPYJTPIZ3WYVAUS5IVFAA5IIGKZ7GA62NAUYRSVMO6WNQ7SJR4FXC` | [`b32e5077…64dc`](https://stellar.expert/explorer/testnet/tx/b32e5077f2317aa267f3e036a1662a0cb9b6307b0ce85e87a5636a8b2a9b64dc) |
| C   | Circle testnet USDC `CBIELTK6…DAMA` (issuer `GBBD47IF…LA5`, 7) | `CDZRPBBTQHFS55Y33IIIZA2EAIY3GBA6DR2WQOHS5U4RU2P35AS72D4W` | [`4afd8ac8…70e5`](https://stellar.expert/explorer/testnet/tx/4afd8ac8857827c7fb7d0cf237cee7f44bd392bf230f154b182432097a5470e5) |

| Step                                                                                         | Outcome                                                                                                                                                                                                                     | Kind                       |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| A: create without the recipient's entry; stranger's signature; recipient signed deadline + 1 | Refused (`Error(Context, InvalidAction)`, `Error(Context, InvalidAction)`, `Error(Auth, InvalidAction)`)                                                                                                                    | Simulation, enforcing auth |
| A: payments 5 + 2.5 to W(1), 1.5 to W(2), 0.25 plain                                         | 4 transfers, `dcefb5f9…d991`, `7def8d14…7a0c`, `27e3779d…4e32`, `e216acae…9cb8`                                                                                                                                             | Submitted                  |
| A: stranger and recipient release before deadline                                            | Refused, `Error(Contract, #1)` (NotAuthorized)                                                                                                                                                                              | Simulation                 |
| A: organizer release                                                                         | Returned 9.25; pot 9.25 → 0; recipient 0 → 9.25; state `{released 9.25, payouts 1}`. [`4b3a106c…8b25`](https://stellar.expert/explorer/testnet/tx/4b3a106cfb13f7914656ab6f94317d5e6b5b263b95789fe2917c392573d38b25)         | Submitted                  |
| A: late 0.625 to W(1), then stranger release before deadline                                 | Returned 0.625; recipient 9.875; `{released 9.875, payouts 2}`. Pay `3ce3db4d…69b3`, release [`6f94b57a…5e94`](https://stellar.expert/explorer/testnet/tx/6f94b57a42cd56496feee20f6b2fc0b619c3bce355560f34580245c7c52f5e94) | Submitted                  |
| A: repeat release with no new funds                                                          | Returns 0                                                                                                                                                                                                                   | Simulation                 |
| A: E3 classifier on KEOTEST events since deployment                                          | Member 1: 3 payments, 8.125; member 2: 1, 1.5; unassigned 1, 0.25; total 9.875, equal to `released`. The pot's outgoing payouts are not counted as contributions                                                            | Off-chain                  |
| B: organizer release of the empty pot                                                        | Returned 0; state unchanged; `is_public` false. [`00c870f2…43ea`](https://stellar.expert/explorer/testnet/tx/00c870f2db32b65b4a639c9455be95d6615527c8320f14027b44a41812e243ea)                                              | Submitted                  |
| B: 1.2345678 paid, then stranger release before deadline                                     | Refused, `Error(Contract, #1)`: the empty release unlocked nothing                                                                                                                                                          | Simulation                 |
| B: stranger release after deadline                                                           | Returned 1.2345678; recipient 9.875 → 11.1095678; pot 0. [`332576f4…50e2`](https://stellar.expert/explorer/testnet/tx/332576f485e021a8257eae7cd3a2a62dfbd25307afb91b0718b6d3869b5650e2)                                     | Submitted                  |
| C: treasury sends 0.05 USDC to W(1)                                                          | [`1348aedc…a0fe`](https://stellar.expert/explorer/testnet/tx/1348aedc0c8b76fa62003060d9bd3bba00a53cfe3b338a8ffa4bcf291c5fa0fe)                                                                                              | Submitted                  |
| C: stranger release before deadline                                                          | Refused, `Error(Contract, #1)`                                                                                                                                                                                              | Simulation                 |
| C: organizer release                                                                         | Returned 500,000 (0.05 USDC); pot 0.05 → 0; recipient 0 → 0.05. [`33104842…751b`](https://stellar.expert/explorer/testnet/tx/331048426c51daaf59db7e58cde9936b8522426df37f214ed18a3718e36e751b)                              | Submitted                  |
| C: recipient returns 0.05 USDC to treasury                                                   | Treasury 18.2975 before and after. [`7e4ff6aa…225c`](https://stellar.expert/explorer/testnet/tx/7e4ff6aa81016786564f98165bbcbe95cffcabc8f2b4899a59284d614097225c)                                                           | Submitted                  |

No failing transaction was submitted. Every refusal above is a simulation; no failed-transaction hash exists, and none is claimed. Ledger timestamps decided the deadline. Pot B's stranger release ran once `is_public()` turned true.

**Co-signing findings (K25).**

- With a direct account deployment, the recipient's recorded entry is rooted at `<pot address>.__constructor(args)`, not at the `CreateContractV2` host function. Recording simulation therefore needs `authMode: record_allow_nonroot`; plain `record` fails with `Error(Context, InvalidAction)`.
- The signature binds the pot address (deployer plus salt) and every constructor argument: organizer, recipient, token, deadline and terms digest. **It does not bind the wasm hash.** A malicious organizer could deploy other code at the same address using the recipient's entry.
- Production should deploy through a Keo factory whose wasm hash is fixed. The recipient would sign `factory.create(...)`, a root contract call that pins the code. Alternatively, clients verify the deployed executable's hash before showing a pot.
- Passkey compatibility, assessed and not run: OpenZeppelin stellar-accounts' default context rule accepts contract-call contexts, and the kit exposes `signAuthEntryWithSigners`. But the kit's own flows simulate in default recording mode, so a passkey recipient needs a custom flow (record non-root, sign the entry with WebAuthn, enforce-simulate). A factory call would avoid the non-root issue. This must be shown with a real passkey before K25 can count as done for passkey users.

**Security and limitations.**

- **Authorization boundary:** only `release` changes state. The organizer-only window is enforced by the contract, including direct invocations outside the app. The caller must sign, so naming the organizer without the organizer's signature fails. Public release cannot change the destination.
- **Repeated or simultaneous releases:** transactions apply in sequence. The second sees a zero balance and returns 0; neither pays anyone except the recipient.
- **Failure and rollback:** a failed token transfer (for example, a frozen or trustline-less recipient) reverts the whole call. Funds and state stay put, and a later release can retry. A G-account recipient needs a trustline for a classic asset such as USDC, or every release fails until one is added. The product should check this at acceptance or prefer C-address (smart account) recipients.
- **Unexpected tokens:** other assets sent to the pot are ignored by `release` and stay there for good; there is no sweep (Rust test). E3 already classifies them as foreign. A production sweep to the recipient only is possible but untested.
- **Stranded funds:**
  - Anything sent to a recipient who has lost account access is out of reach of everyone, by design: no recovery function exists.
  - Funds in a pot whose recipient can never hold the token, such as a G account without a trustline, stay in the pot until that changes.
  - Foreign assets stay in the pot.
- **Storage lifetime:** config and state are in instance storage, with the TTL extended on construction and each release (threshold about 30 days, extend to about 180). If archived, anyone can restore the entries with a restore operation, and the token balance (the token's own persistent entry) can be restored too. Nothing is lost, but clients must handle restoration.
- **Organizer absence:** if the organizer never releases, anyone can release from the deadline. Before the deadline, a lost organizer key delays payout until then.
- **Experimental versus production:**
  - The experiment has no factory or registry, so the D18 sponsor allowlist still needs a factory.
  - Collection type (Fixed, Minimum, Flexible) lives only in the off-chain terms digest.
  - No audit, no fuzzing, and no passkey co-signing evidence.
  - `deadline` is a ledger timestamp, about 5 seconds' granularity.
  - Release returns the amount and emits an event, but the E3 parser does not yet read `Released` events.
