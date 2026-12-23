# Keo payout tests · 21–22 December 2026

**A, B1, B2 and C passed.** All amounts are test USDC. Times are West Africa Time (UTC+1). These checks used the isolated localhost build based on `7d5a2a1`, with D61 applied for the B2 retry. The operator reported completing the Touch ID prompts. Stellar RPC independently confirmed the wallet authorizations and events. A ledger record alone cannot identify a biometric method.

## A · Organizer sends the first payout before closing

[Wedding Support – Test A](https://stellar.expert/explorer/testnet/contract/CB2S75MRBJPS2LHGR4XYFCA2FAXKYWHUTRNVCJKZ3YEXMSXUSR57SSLC) closes on 23 December at noon. Nafiu accepted, Dorcas confirmed the check code in Keo and opened the collection, and Tunde paid 1.00 to member 1. The transfer event recorded member number 1. Keo recorded one confirmed submission for each of the four operations below.

Dorcas authorized the first release before closing. The token transfer and release event both identified the locked recipient, Nafiu. The contract reported one payout totaling 1.00. No additional payout is needed for this test.

| Account    | Before payout · ledger 6376333 | After payout · ledger 6376344 |
| ---------- | -----------------------------: | ----------------------------: |
| Collection |                           1.00 |                          0.00 |
| Nafiu      |                           0.00 |                          1.00 |
| Dorcas     |                           6.00 |                          6.00 |
| Tunde      |                           2.00 |                          2.00 |

## B1 · First payout restricted before closing

[Live test pot 2](https://stellar.expert/explorer/testnet/contract/CA5TTNYIQRQNIKYK4LEEJC3DEN3JFNY6J3KNEAAE5VIRHDE7N7QXUA3F) held [Dorcas’s 1.00 contribution](https://stellar.expert/explorer/testnet/tx/8e9aaf231e98fec127855c328a181e3ef7e1c9f72888861fec2512d9f959a466). At ledger 6376405 on 22 December at 03:14:42, the contract returned `is_public = false`, zero payouts and zero released. Keo hid the sending action for Nafiu.

Two unsigned Stellar RPC simulations used the same contract and ledger. Calling `release` with Nafiu returned contract error 1 (`NotAuthorized`). With Dorcas it returned 10,000,000 base units (1.00). Neither simulation submitted a transaction or moved funds. There is no B1 payout hash.

At ledger 6382558, a read-only Stellar RPC check reconfirmed the locked recipient Nafiu, zero payouts, zero released and `is_public = false`. The pot and Nafiu each held 1.00 test USDC.

At 12:13 WAT the first recipient attempt was cancelled before sponsor signing. The total fee quote was 6,042,823 stroops against a 2,000,000 cap. Keo recorded zero sends and no hash. At ledger 6382948 public release was enabled with zero payouts and 1.00 each in the collection and recipient wallet. The retry used the D61 fee policy.

## B2 · Recipient sends the first payout after closing

The deadline was noon WAT on 22 December (1797937200). At 12:30:32 Stellar confirmed a single successful `release` on Live test pot 2. The recalculated envelope hash matched the receipt. Nafiu’s wallet authorized that exact call. The token transfer and collection release events agree on 1.00 to the locked recipient Nafiu. The same sponsor as A bid 7,072,815 stroops and paid 6,147,864, within the D61 limit of 8,000,000.

At ledger 6383238 the collection reported one payout and 1.00 released. The pot held 0.00 and Nafiu held 2.00, matching the full transfer from the balances at ledger 6382948.

## C · A contributor releases a later deposit

[Live minimum pot](https://stellar.expert/explorer/testnet/contract/CBKMQIDTNP5XB2QAHEDDNV5OKUADT6Z2V3BSXSDHVCQN7TJ7FUH7DN6P) had already released 2.50. A network error interrupted the first payment attempt. Keo showed zero submissions for that attempt. After a status check, Tunde paid 1.00 to member 2 once and triggered a second release before closing. The first positive payout had already enabled this action for other callers.

The release event identified Tunde as caller and Dorcas as recipient, with two payouts totaling 3.50. At ledger 6373482 the collection held 0.00, Dorcas held 6.00 and Tunde held 3.00.

## D · Whole collection on the hosted beta

22 December, 23:18 to 23:39 WAT, on the beta build then live (`ca29ee1`, before the usability changes of `7fd354a`): a Fixed collection of 3.125 test USDC each, with three accounts, two of them contributing. The organizer was the recipient. The hashes are in the [README](../README.md#evidence-on-stellar-testnet).

Checked on 23 December through Stellar RPC and Horizon: all six succeeded and one sponsor paid every fee. The payments carry member numbers 1 and 2. The first payout was sent by the organizer. The second was sent by the other contributor and went to the same recipient. The release events count two payouts and 6.25 in total.

Reported by the maintainer, not visible on the network: the devices used, one 5 USDC grant per account, and each payment counted in about five seconds.

## Confirmed Stellar testnet transactions

| Action            | WAT                 |  Ledger | Transaction hash                                                                                                                                                                  |
| ----------------- | ------------------- | ------: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A · Acceptance    | 2026-12-21 23:27:47 | 6373682 | [`9f700f2eaf9015cd58d63987d4e26a3292005a5b186674f2dbbb2533c45c3070`](https://stellar.expert/explorer/testnet/tx/9f700f2eaf9015cd58d63987d4e26a3292005a5b186674f2dbbb2533c45c3070) |
| A · Activation    | 2026-12-21 23:32:12 | 6373735 | [`ff070f76c3bfbdee8910aed5b5f264d3d00cb7c5c13e34b2514d09c4a2c3c06d`](https://stellar.expert/explorer/testnet/tx/ff070f76c3bfbdee8910aed5b5f264d3d00cb7c5c13e34b2514d09c4a2c3c06d) |
| A · Contribution  | 2026-12-22 03:03:32 | 6376271 | [`9d8be43f0ea7bbbc397136ac4df6227c7112698b1edcd89f865e4fba095934e7`](https://stellar.expert/explorer/testnet/tx/9d8be43f0ea7bbbc397136ac4df6227c7112698b1edcd89f865e4fba095934e7) |
| A · First payout  | 2026-12-22 03:09:12 | 6376339 | [`b72fbe85885efe5d5db7989e1751db4f90cf8a6143752391f156cdb07922f98b`](https://stellar.expert/explorer/testnet/tx/b72fbe85885efe5d5db7989e1751db4f90cf8a6143752391f156cdb07922f98b) |
| B2 · First payout | 2026-12-22 12:30:32 | 6383075 | [`bc771e97954f5d0664e0cbaff6379d8608160890c6a7b90288285dd2973357e4`](https://stellar.expert/explorer/testnet/tx/bc771e97954f5d0664e0cbaff6379d8608160890c6a7b90288285dd2973357e4) |
| C · Contribution  | 2026-12-21 23:04:47 | 6373406 | [`9cc0ece1932e93c747f8f9920f0c541e1955e37db79234ec7fd3a0b852cd8826`](https://stellar.expert/explorer/testnet/tx/9cc0ece1932e93c747f8f9920f0c541e1955e37db79234ec7fd3a0b852cd8826) |
| C · Second payout | 2026-12-21 23:10:17 | 6373472 | [`f8ca467f448f586d23686d7a7127492fa60b5ae006c75862fe0d1802ed44872c`](https://stellar.expert/explorer/testnet/tx/f8ca467f448f586d23686d7a7127492fa60b5ae006c75862fe0d1802ed44872c) |

## How to check the evidence

Use the testnet explorer links or Stellar RPC `getTransaction`. Match the successful invocation, authorized address and transfer events to the collection. For contributions compare the multiplexed member ID. For payouts compare the caller, recipient, amount, count and cumulative total in the release event. Amounts use seven decimal places. Read `config`, `state`, `is_public` and token balances for current values. Later activity or a testnet reset can change what is available.

The names are Keo display names. The wallet references used here are Dorcas `CAIVAH…VIDRUC`, Nafiu `CCHSEC…ELHQYX` and Tunde `CCSOZT…5HB7AB`. Screenshots are kept separately from the repository. The UI changes made after the tests were checked separately.
