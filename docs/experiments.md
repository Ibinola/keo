# Feasibility experiments

E1 has passed; E2 to E9 are **Not run**. E1 to E7 are the next development priority and decide the architecture (gate 1, 17 Dec). E8 and E9 are conditional and start only after the core works. Record evidence (hashes, command output, links) in this file or in `experiments/`.

| ID  | Question                                                                                    | Pass condition                                                                                                                             | Evidence required                           | Fallback                                                                                                   | Status  |
| --- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------- |
| E1  | Does a deployed testnet collection contract receive the intended asset?                     | A bare pot holds Circle test USDC sent to its contract address; the asset's decimals are read on-chain                                     | Contract ID, transfer hash, decimals output | Use the labelled Keo test asset everywhere and disclose it                                                 | Not run |
| E2  | Do personal muxed payment addresses support contribution attribution?                       | Transfers to member numbers 1, 2 and 3 raise the pot balance and can be told apart                                                         | Three hashes, parsed ids                    | Per-member forwarding contract or memo-based accounts; re-plan the same day                                | Not run |
| E3  | Do transfer events contain enough to match a payment?                                       | RPC returns token and pot events with `to_muxed_id`, amount, sender, hash and event index; wrong-asset transfers can or cannot be detected | Sample event JSON                           | Read transaction results per pot; document the wrong-asset limitation                                      | Not run |
| E4  | Can a passkey-controlled account pay a personal destination?                                | A Smart Account Kit wallet signs a token transfer to a W address on testnet                                                                | Hash; fee payer shown                       | Build the call with the JS SDK and use the kit only to sign; last resort a real external wallet, disclosed | Not run |
| E5  | Can transaction fees be sponsored reliably?                                                 | A sponsor submits the passkey payment and a judge path needs no Keo secret                                                                 | Hash with fee payer, setup steps            | Own fee-bump endpoint on the hosted app; self-run pays fees from Friendbot-funded accounts                 | Not run |
| E6  | Can test funding be reproduced?                                                             | Faucet amount and limits on Stellar testnet confirmed; scripted grant works; fallback asset funds wallets                                  | Faucet response, grant hashes               | Fallback asset for self-run; smaller hosted demo                                                           | Not run |
| E7  | Does the contract enforce recipient-only release, and can the recipient co-sign deployment? | Contract tests for the release rules pass on testnet; a stranger's early release fails; a co-signed create succeeds                        | Test output, failed-call hash, create hash  | Recipient-only release is non-negotiable; if co-signing fails, acceptance stays app-level and is disclosed | Not run |
| E8  | Can Circle CCTP integrate with the contribution flow? (conditional)                         | USDC burned on Base Sepolia arrives at a Keo wallet, ideally at a W address                                                                | Hashes on both chains                       | Leave K30 out; Assad pays from his Keo wallet                                                              | Not run |
| E9  | Is a suitable NGN exchange-rate source available? (conditional)                             | A feed or API returns NGN per USD with a timestamp, free for testnet use                                                                   | Response sample, terms                      | Labelled fixed demo rate (the default)                                                                     | Not run |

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

### Findings for E6 (test funding)

- Circle's public faucet lists Stellar Testnet. It sent 20 USDC to a G account that already had the USDC trustline.
- The USDC arrived about 9 minutes after the request, although the page said it "should appear shortly". A second request within that window was refused: "Limit exceeded ... 2 hours".
- The faucet is behind reCAPTCHA, so scripted grants from it are not possible. The hosted demo therefore cannot request from the faucet per judge. A treasury account that holds faucet USDC, or the fallback asset, is still needed.
- We sent to a G account and then transferred to the pot. Whether the faucet form accepts a contract (C) address was not tested.
