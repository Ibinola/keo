# contracts/pot

Keo pot: holds one collection's contributions; the only exit is `release` to the fixed recipient (K07, K14; D04, D20, D22). Deployed only by the [factory](../factory/README.md). **Implemented, tested locally and deployed on testnet through the factory** ([docs/deployment.md](../../docs/deployment.md)). Experiment E7 (`experiments/e7`) is kept unchanged as historical evidence; this is the product contract.

## Interface

| Function                                                                    | Auth                     | Effect                                                                                  |
| --------------------------------------------------------------------------- | ------------------------ | --------------------------------------------------------------------------------------- |
| `__constructor(factory, organizer, recipient, token, deadline, terms_hash)` | `factory` (the deployer) | Validates, reads the token's decimals, stores the immutable config. Runs once           |
| `release(caller) -> amount`                                                 | `caller`; D04 rule below | Pays the whole settlement balance to the recipient; emits `released`                    |
| `config()`                                                                  | view                     | factory, organizer, recipient, token, decimals, deadline (ledger timestamp), terms hash |
| `state()`                                                                   | view                     | `released` (cumulative base units), `payouts` (count of positive payouts)               |
| `balance()`, `is_public()`                                                  | view                     | Settlement-token balance; whether anyone may release now                                |

`released` event: topic `recipient`; data `caller`, `amount`, `total`, `payouts`. Errors: `NotAuthorized` 1, `DeadlineNotInFuture` 2, `DeadlineTooFar` 3, `InvalidRecipient` 4, `InvalidToken` 5, `Overflow` 6. The host reports any constructor failure as `Error(Context, InvalidAction)`.

## Invariants

- D04: before `deadline` and before the first positive payout, only the authenticated organizer may release. From `deadline` (inclusive), or after the first positive payout, anyone may. A zero balance returns 0, changes nothing and unlocks nothing.
- Every payout sends the full settlement balance to the stored recipient. No function takes a destination; there is no init, setter, admin, withdraw, sweep or upgrade (the test reads the wasm's contract spec and checks the exact function list).
- Accounting is written before the token transfer, with checked arithmetic; a failed transfer reverts the whole call. The host forbids re-entry (tested with a re-entering token).
- Contributions are plain token transfers to the pot's W addresses (D15, D16). There is no deposit function and no member roster. Member numbers do appear publicly in muxed addresses and transfer events; names and the mapping to people stay off-chain.
- Other assets sent to the pot are ignored and stay there (K26 deferred, D27). Goals and contribution types are off-chain and never block release.
- Instance storage, TTL extended to about 180 days at construction and on every release.

## Build and test

See the [factory README](../factory/README.md#build-and-test). Pot tests: 21 in `src/test.rs`, deploying the built wasm through a test contract acting as factory, with `mock_auths` naming one signer and exact arguments for calls under test (SDK test authorization, not signatures); fixture preparation and the reinitialization test use `mock_all_auths`. Signed release paths run in the factory tests.

## Not verified locally

Classic-account `release` signatures, real fees and TTL limits were shown on testnet on 16 Dec ([docs/deployment.md](../../docs/deployment.md)). Passkey `release` and a frozen or trustline-less recipient on testnet are not shown. Unaudited. Testnet only.
