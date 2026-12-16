# contracts/factory

Keo factory: the only way to create a genuine Keo pot (K07, K25; D22, D23, D28). Soroban SDK 30.0.0, Rust. **Implemented, tested locally and deployed on Stellar Testnet** as `CBQJTPET…MTZ4`, allowlisting Circle testnet USDC only (IDs, hashes and acceptance-test evidence: [docs/deployment.md](../../docs/deployment.md)).

## Interface

`Offer` = `{organizer, recipient, token, deadline, terms_hash, salt, expires_at}`. Both parties sign this same struct.

| Function                                       | Auth               | Effect                                                                                                                 |
| ---------------------------------------------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `__constructor(pot_wasm_hash, allowed_tokens)` | none (deploy time) | Pins the pot wasm hash and the settlement-token allowlist (1 to 8 distinct IDs). Immutable                             |
| `accept(offer) -> digest`                      | `offer.recipient`  | Validates the offer, stores the acceptance under its digest (refuses a duplicate), emits `accepted`                    |
| `revoke(offer)`                                | `offer.recipient`  | Removes an unused acceptance, emits `revoked`                                                                          |
| `create(offer) -> pot`                         | `offer.organizer`  | Validates again, consumes the matching acceptance, deploys the pinned wasm, registers the pot, emits `created`. Atomic |
| `is_pot(pot)`, `pot(pot) -> Option<PotRecord>` | view               | Registry of pots this factory deployed: organizer, recipient, token, deadline, terms hash, salt, created ledger        |
| `is_accepted(offer)`, `offer_digest(offer)`    | view               | Acceptance stored and not expired; digest = `sha256("keo:factory:offer:v1" ‖ factory address XDR ‖ offer XDR)`         |
| `pot_address(organizer, salt)`                 | view               | Address `create` would use: deployer = factory, salt = `sha256("keo:factory:pot-salt:v1" ‖ organizer XDR ‖ salt)`      |
| `pot_wasm_hash()`, `allowed_tokens()`          | view               | Pinned configuration                                                                                                   |

Validation (`accept` and `create`): token on the allowlist; `now < expires_at <= now + 30 days`; `now < deadline <= now + 5 years`; organizer and recipient are not the factory, the token or the pot address; the pot address is not registered. Typed errors: `InvalidConfig` 1, `TokenNotAllowed` 2, `OfferExpired` 3, `InvalidExpiry` 4, `DeadlineNotInFuture` 5, `DeadlineTooFar` 6, `InvalidParty` 7, `SaltUsed` 8, `AlreadyAccepted` 9, `NotAccepted` 10.

There is no admin, setter, pause, upgrade, wasm parameter, acceptance bypass or creation path without a stored recipient acceptance.

## Authorization model

- Plain `require_auth`, so ordinary accounts and smart accounts (`__check_auth`, such as the passkey wallet) both work. The signed payload covers network ID, factory address, function name, every offer field, a nonce and a signature-expiry ledger. The host consumes the nonce, so a signed entry cannot be replayed.
- Logical acceptance expiry is `offer.expires_at` (ledger timestamp), checked at `create`. Storage retention is separate (below).
- A consumed or revoked acceptance is deleted. A used pot address stays registered forever, so neither a replayed nor a re-signed acceptance can create a second pot from the same organizer and salt.
- The deployment salt is bound to the organizer, so nobody else can occupy the pot address of an organizer's offer by front-running it. Other organizers may reuse the same public salt value; they get different addresses.
- The pot constructor requires the factory's authorization. A deploying contract is **not** implicitly authorized for that (verified in tests), so `create` calls `authorize_as_current_contract` for exactly `pot.__constructor(args)` at the derived address.
- No Keo server signature can substitute for the recipient's.

## Storage

| Entry                  | Type       | TTL policy (ledgers, about 5 s)                 | Removed                 |
| ---------------------- | ---------- | ----------------------------------------------- | ----------------------- |
| Wasm hash, allowlist   | instance   | extend below 30 days to 180 days on every write | never                   |
| Acceptance (by digest) | persistent | 45 days on accept (logical window is 30 days)   | on `create` or `revoke` |
| Pot record (by pot)    | persistent | 180 days on create, not extended by reads       | never                   |

Archived persistent entries cannot be recreated, only restored; the network restores them automatically when they are in the footprint (protocol 23), and the SDK test host does the same. Restoration brings back exactly the last value: a deleted acceptance stays deleted, a restored acceptance is still bound by `expires_at`, and a restored pot record still blocks its salt.

## Verifying a pot (requirements for the app and the sponsor)

Treat a pot as a Keo collection only if all of these hold. Trusted inputs come from Keo's configuration for the network (the deployment record in [docs/deployment.md](../../docs/deployment.md)), never from the pot, a caller or a link:

1. Network: the RPC reports the configured network passphrase (testnet: `Test SDF Network ; September 2015`).
2. Factory: the configured factory ID's executable is wasm with the published factory hash, and its `pot_wasm_hash()` and `allowed_tokens()` equal the published values.
3. Registry: `factory.is_pot(pot)` is true, and `factory.pot(pot)` equals the stored draft's organizer, recipient, token, deadline, terms hash and salt.
4. Pot code: the pot's executable is wasm with the published pot hash (equal to the factory's `pot_wasm_hash()`).
5. Configuration: `pot.config()` matches the registry record and names the configured factory.
6. Asset: the token is the approved asset configured for this network (Circle testnet USDC for this factory), not merely any allowlisted entry.
7. Terms: the terms hash equals the canonical hash recomputed from the stored terms (D24, `packages/shared`, not built yet).

The pot address is predictable before deployment (`pot_address`). Keo shows, guides payments to and sponsors only a pot whose `created` event or registry record exists and matches; never a predicted address. A pot with the right code but not in the registry is counterfeit (tested). Checks 1 to 6 run read-only against the deployed factory with `npm run verify:deployment` (reference implementation `contracts/testnet/verify.mjs`, CLI only); the app verifier does not exist yet. An archived registry record or pot instance (after about 180 idle days) is unavailable until restored, never counterfeit.

## Build and test

Needs Rust per `rust-toolchain.toml` (with `wasm32v1-none`) and the project-local Stellar CLI 30.0.1 at `.tools/bin/stellar`: either `cargo install --locked stellar-cli@30.0.1 --root .tools` from the repository root, or the release tarball that CI downloads and checks by SHA-256 (`.github/workflows/ci.yml`). No credentials or network accounts are needed.

```sh
cd contracts
../.tools/bin/stellar contract build   # both wasm files; the tests embed them
cargo test --locked                    # factory 28, pot 21
cargo fmt --all --check && cargo clippy --locked --all-targets -- -D warnings
```

From the repository root: `npm run test:contracts`. CI runs all of this and prints the wasm SHA-256 values.

## Tests (28, `src/test.rs`)

All run the built wasm of both contracts. Organizer, recipient and stranger are test smart accounts whose `__check_auth` verifies a real ed25519 signature over the payload the host computes; every security-sensitive call gets an explicit signed `SorobanAuthorizationEntry`. That is real cryptography inside the test host, but not a passkey (secp256r1/WebAuthn) wallet and not a classic account. Fixture preparation (minting, issuer freeze and unfreeze, and reaching validation for addresses that cannot sign) uses SDK mock authorization, reset before the call under test. One test uses recording mode (`mock_all_auths`) only to show classic G addresses are accepted, and asserts exactly which address authorized which call; it is not authorization evidence.

| Architecture acceptance test | Tests                                                                                                                                                                                                                                           |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 Unauthorized creation      | `create_requires_the_organizers_signature`, `create_requires_a_matching_recipient_acceptance`                                                                                                                                                   |
| 2 Altered terms              | `acceptance_of_x_cannot_create_y` (deadline, token, terms hash, salt, expiry, recipient, organizer), `signatures_bind_arguments_contract_and_network`                                                                                           |
| 3 Unapproved code or asset   | `factory_deploys_only_its_pinned_wasm` (executable hash, exact interface), `unsupported_asset_is_refused`, `factory_configuration_is_validated`                                                                                                 |
| 4 Counterfeit pot            | `counterfeit_pots_are_not_registered`                                                                                                                                                                                                           |
| 5 to 8 Release rules         | `release_rules_on_a_factory_pot`, `deadline_boundary_on_a_factory_pot` (signed entries); the full set is in the pot tests                                                                                                                       |
| 9 Acceptance replay          | `consumed_acceptance_and_used_salt_cannot_create_again`, `consumed_acceptance_cannot_be_revoked_and_configuration_never_changes`, `signed_entry_cannot_be_replayed_or_used_after_its_expiry`, `another_organizer_cannot_take_an_offers_address` |
| 10 Constructor               | `pot_constructor_cannot_run_again`; pot tests `constructor_requires_the_named_factory`, `reinitialization_is_impossible`                                                                                                                        |
| F5 self-collection (D32)     | `self_collection_still_requires_its_own_acceptance_and_pays_only_that_account`                                                                                                                                                                  |
| Additional                   | expiry at the exact second, validity window, revocation, duplicate acceptance, failed deployment and failed constructor roll back, deadlines and parties, multiple pots, TTLs, restoration                                                      |

## Not verified locally

- Passkey (secp256r1/WebAuthn) smart account signing `accept`, `create` and `revoke`: not in `cargo test`; shown on Testnet with real Touch ID passkeys and the restricted sponsor in Prompt 11 ([docs/deployment.md](../../docs/deployment.md)).
- Classic G-account signatures on the factory path, real fees and network TTL limits: shown on testnet 16 Dec ([docs/deployment.md](../../docs/deployment.md)), outside `cargo test`.
- Production sponsor and app-side verification (`packages/shared`, web app): not built. A Testnet harness sponsor for `accept`, `revoke` and `create` exists in `experiments/e4` (D35).
- Unaudited. Testnet only.
