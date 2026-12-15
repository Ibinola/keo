# Feasibility experiments

E1, E2 and E3 have passed; E4 to E9 are **Not run**. E1 to E7 are the next development priority and decide the architecture (gate 1, 17 Dec). E8 and E9 are conditional and start only after the core works. Record evidence (hashes, command output, links) in this file or in `experiments/`.

| ID  | Question                                                                                    | Pass condition                                                                                                                             | Evidence required                           | Fallback                                                                                                   | Status                                |
| --- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| E1  | Does a deployed testnet collection contract receive the intended asset?                     | A bare pot holds Circle test USDC sent to its contract address; the asset's decimals are read on-chain                                     | Contract ID, transfer hash, decimals output | Use the labelled Keo test asset everywhere and disclose it                                                 | Not run                               |
| E2  | Do personal muxed payment addresses support contribution attribution?                       | Transfers to member numbers 1, 2 and 3 raise the pot balance and can be told apart                                                         | Three hashes, parsed ids                    | Per-member forwarding contract or memo-based accounts; re-plan the same day                                | **Passed** 15 Dec 2026 (see Evidence) |
| E3  | Do transfer events contain enough to match a payment?                                       | RPC returns token and pot events with `to_muxed_id`, amount, sender, hash and event index; wrong-asset transfers can or cannot be detected | Sample event JSON                           | Read transaction results per pot; document the wrong-asset limitation                                      | **Passed** 15 Dec 2026 (see Evidence) |
| E4  | Can a passkey-controlled account pay a personal destination?                                | A Smart Account Kit wallet signs a token transfer to a W address on testnet                                                                | Hash; fee payer shown                       | Build the call with the JS SDK and use the kit only to sign; last resort a real external wallet, disclosed | Not run                               |
| E5  | Can transaction fees be sponsored reliably?                                                 | A sponsor submits the passkey payment and a judge path needs no Keo secret                                                                 | Hash with fee payer, setup steps            | Own fee-bump endpoint on the hosted app; self-run pays fees from Friendbot-funded accounts                 | Not run                               |
| E6  | Can test funding be reproduced?                                                             | Faucet amount and limits on Stellar testnet confirmed; scripted grant works; fallback asset funds wallets                                  | Faucet response, grant hashes               | Fallback asset for self-run; smaller hosted demo                                                           | Not run                               |
| E7  | Does the contract enforce recipient-only release, and can the recipient co-sign deployment? | Contract tests for the release rules pass on testnet; a stranger's early release fails; a co-signed create succeeds                        | Test output, failed-call hash, create hash  | Recipient-only release is non-negotiable; if co-signing fails, acceptance stays app-level and is disclosed | Not run                               |
| E8  | Can Circle CCTP integrate with the contribution flow? (conditional)                         | USDC burned on Base Sepolia arrives at a Keo wallet, ideally at a W address                                                                | Hashes on both chains                       | Leave K30 out; Assad pays from his Keo wallet                                                              | Not run                               |
| E9  | Is a suitable NGN exchange-rate source available? (conditional)                             | A feed or API returns NGN per USD with a timestamp, free for testnet use                                                                   | Response sample, terms                      | Labelled fixed demo rate (the default)                                                                     | Not run                               |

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

### Findings for E6 (test funding)

- Circle's public faucet lists Stellar Testnet. It sent 20 USDC to a G account that already had the USDC trustline.
- The USDC arrived about 9 minutes after the request, although the page said it "should appear shortly". A second request within that window was refused: "Limit exceeded ... 2 hours".
- The faucet is behind reCAPTCHA, so scripted grants from it are not possible. The hosted demo therefore cannot request from the faucet per judge. A treasury account that holds faucet USDC, or the fallback asset, is still needed.
- We sent to a G account and then transferred to the pot. Whether the faucet form accepts a contract (C) address was not tested.
