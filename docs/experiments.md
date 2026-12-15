# Feasibility experiments

E1 to E6 have passed (E6 technical validation only). E7 to E9 are **Not run**. E1 to E7 are the next development priority and decide the architecture (gate 1, 17 Dec). E8 and E9 are conditional and start only after the core works. Record evidence (hashes, command output, links) in this file or in `experiments/`.

| ID  | Question                                                                                    | Pass condition                                                                                                                             | Evidence required                           | Fallback                                                                                                   | Status                                                                                   |
| --- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| E1  | Does a deployed testnet collection contract receive the intended asset?                     | A bare pot holds Circle test USDC sent to its contract address; the asset's decimals are read on-chain                                     | Contract ID, transfer hash, decimals output | Use the labelled Keo test asset everywhere and disclose it                                                 | Not run                                                                                  |
| E2  | Do personal muxed payment addresses support contribution attribution?                       | Transfers to member numbers 1, 2 and 3 raise the pot balance and can be told apart                                                         | Three hashes, parsed ids                    | Per-member forwarding contract or memo-based accounts; re-plan the same day                                | **Passed** 15 Dec 2026 (see Evidence)                                                    |
| E3  | Do transfer events contain enough to match a payment?                                       | RPC returns token and pot events with `to_muxed_id`, amount, sender, hash and event index; wrong-asset transfers can or cannot be detected | Sample event JSON                           | Read transaction results per pot; document the wrong-asset limitation                                      | **Passed** 15 Dec 2026 (see Evidence)                                                    |
| E4  | Can a passkey-controlled account pay a personal destination?                                | A Smart Account Kit wallet signs a token transfer to a W address on testnet                                                                | Hash; fee payer shown                       | Build the call with the JS SDK and use the kit only to sign; last resort a real external wallet, disclosed | **Passed** 15 Dec 2026: virtual authenticator and a real Touch ID passkey (see Evidence) |
| E5  | Can transaction fees be sponsored reliably?                                                 | A sponsor submits the passkey payment and a judge path needs no Keo secret                                                                 | Hash with fee payer, setup steps            | Own fee-bump endpoint on the hosted app; self-run pays fees from Friendbot-funded accounts                 | **Passed** 15 Dec 2026 (see Evidence)                                                    |
| E6  | Can test funding be reproduced?                                                             | Faucet amount and limits on Stellar testnet confirmed; scripted grant works; fallback asset funds wallets                                  | Faucet response, grant hashes               | Fallback asset for self-run; smaller hosted demo                                                           | **Passed** 16 Dec 2026, technical validation only (see Evidence)                         |
| E7  | Does the contract enforce recipient-only release, and can the recipient co-sign deployment? | Contract tests for the release rules pass on testnet; a stranger's early release fails; a co-signed create succeeds                        | Test output, failed-call hash, create hash  | Recipient-only release is non-negotiable; if co-signing fails, acceptance stays app-level and is disclosed | Not run                                                                                  |
| E8  | Can Circle CCTP integrate with the contribution flow? (conditional)                         | USDC burned on Base Sepolia arrives at a Keo wallet, ideally at a W address                                                                | Hashes on both chains                       | Leave K30 out; Assad pays from his Keo wallet                                                              | Not run                                                                                  |
| E9  | Is a suitable NGN exchange-rate source available? (conditional)                             | A feed or API returns NGN per USD with a timestamp, free for testnet use                                                                   | Response sample, terms                      | Labelled fixed demo rate (the default)                                                                     | Not run                                                                                  |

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

Code: [experiments/e6](../experiments/e6) (`lib.mjs` grant policy and exact amounts, 6 tests in CI; `hosted.mjs`; `fresh.mjs`). Commands: `cd experiments/e6 && npm ci && npm test`; `node hosted.mjs` (needs the maintainer's `keo-e1` identity, so it is **not** a judge command); `node fresh.mjs --sessions 2` (judge command, needs only Node, network, and `stellar contract build` in `experiments/e1/pot` for the pot wasm). The stale E4 server (PID 41711, `node server.mjs` in `experiments/e4`, port 5174) was identified and stopped.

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

| Check                        | Session 1                                                                             | Session 2                                |
| ---------------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------- |
| Asset                        | `KEOTEST:GBJWTMV5…JZHE`                                                               | `KEOTEST:GAPL3U63…7YBK`                  |
| Token contract               | `CDFXZ6XR…WQAP`                                                                       | `CCUMI2RR…3RTO`                          |
| Pot (E1 contract, unchanged) | `CBMM5D3M…F7AU`                                                                       | `CACQBCVO…IP5A`                          |
| Identity and precision       | name `KEOTEST:<issuer>`, symbol `KEOTEST`, decimals 7                                 | same                                     |
| Wallet funding               | mint 1,000 → distributor → wallet 100; wallet debited exactly 9.25                    | same                                     |
| Transfer compatibility       | G wallet to W addresses (members 1, 2), plain pot, and a C address (3.0 received)     | same                                     |
| Accounting (E3 code)         | member 1: 2 payments 7.5; member 2: 1 payment 1.5; unassigned 0.25; pot balance 9.25  | identical, no cross-contamination        |
| Tx hashes                    | SAC `6e702ad8…d3ec`, pot `11154142…e5fd`, W payments `561c0fd7…3124`, `f900d47f…8148` | SAC `3c53f2ab…ba52`, pot `5435cbbc…fa71` |

Isolation: issuer, token and pot differ per session; session 2's events add nothing to session 1's totals. All hashes are in the run output (`node fresh.mjs`).

**Limitations.** The hosted service, HTTP endpoint, persistence and authentication are not built. Per-IP limits are trivially evaded by IP rotation; the per-wallet and global caps are the real bound. A funded-wallet cap does not stop one person creating many wallets. Treasury USDC (18.2975) is only a technical proof: it is below the default 20 USDC floor, so the default limits would grant nothing today; the demo needs a funded treasury. Accumulating funds (one faucet request per address every 2 hours, behind reCAPTCHA) is the operational task due 22 Dec. KEOTEST is not USDC: the UI must show asset code, issuer and "test asset". The E1 pot wasm is reused unchanged. The SAC's default name embeds the issuer, which makes the label unambiguous.
