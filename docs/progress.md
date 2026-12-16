# Progress

Handoff for a fresh session. Update after each meaningful task. Evidence and detail live in [experiments.md](experiments.md); decisions in [decisions.md](decisions.md).

## Phase

Gate 1 approved by the maintainer 16 Dec 2026. M1 contracts (K07, contract part of K14, on-chain part of K25) are implemented, tested locally (Prompt 09A) and **deployed on Stellar Testnet** with ordinary-account acceptance tests (Prompt 09B, [deployment.md](deployment.md)). Prompt 10 internal assurance review done 16 Dec ([assurance.md](assurance.md)): K07 Verified against its documented Testnet contract criteria; K14 contract behaviour verified, app pending; K25 ordinary-account acceptance verified, passkey path pending. Passkey and sponsored factory calls are not shown. No app, indexer or shared package exists yet. Repository: <https://github.com/Ibinola/keo> (public, `main`, CI green).

## Experiment verdicts (all Stellar testnet, 15 and 16 Dec 2026)

| ID     | Verdict | One line                                                                                                                                                                                                                                        |
| ------ | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E1     | Passed  | Bare pot holds Circle testnet USDC; asset has 7 decimals                                                                                                                                                                                        |
| E2     | Passed  | Transfers to member W addresses credit the unchanged pot; no deposit function                                                                                                                                                                   |
| E3     | Passed  | Per-member totals rebuilt from RPC events alone; replay-safe; direct transfers are Unassigned. Parser corrected after review (foreign assets excluded; full replay comparison; 6 tests)                                                         |
| E4     | Passed  | Passkey smart account paid a W address, with a virtual authenticator and with real Touch ID                                                                                                                                                     |
| E5     | Passed  | Keo-controlled, policy-restricted sponsor paid all fees; contributor wallet holds 0 XLM (13 policy tests)                                                                                                                                       |
| E6     | Passed  | Technical pass; hosted operational readiness pending. Hosted treasury grant of Circle USDC (0.01, duplicate refused); fresh-clone `KEOTEST` asset, two isolated sessions, same pot and E3 accounting; 11 tests (session-count bug fixed 16 Dec) |
| E7     | Passed  | Recipient-only release (D04) proven by 17 contract tests and testnet pots with KEOTEST and Circle USDC. K25 co-signing passed with ed25519 accounts only; passkey co-signing not shown                                                          |
| E8, E9 | Not run | Conditional                                                                                                                                                                                                                                     |

E6 findings so far: Circle faucet lists Stellar Testnet, delivered 20 USDC about 9 minutes late, 2-hour limit per address, reCAPTCHA (no scripted grants).

## Gate 1 outcome (16 Dec 2026)

- Rules and Details re-read 16 Dec: unchanged; deadline 29 Dec 21:00 WAT. New detail recorded: README "How to run" with the one demo command ([hackathon.md](hackathon.md)).
- Architecture confirmed in [architecture.md](architecture.md): factory with pinned wasm hash, token allowlist and pot registry (D22); two-step on-chain recipient acceptance with a disclosed app-level fallback (D23); canonical salted terms hash (D24); durable indexer cursors and grant reservations (D25). D15 to D21 and D04 remain in force.
- Scope frozen per requirement in [requirements.md](requirements.md): committed K01 to K22 and K25; conditional K23, K24, K27 to K31; deferred K26, K32, K33. No Must reduced.
- E7 comment in `experiments/e7/pot/src/lib.rs` corrected (comment only); the E1 row in the experiments table, still "Not run", now reads Passed.

### Approved by the maintainer (16 Dec)

D22, D23 (primary two-step on-chain acceptance only), D24, D25, D26, D27, and the K04 and K25 refinements. No factory mode without recipient acceptance; any weaker D23 fallback needs separate approval. D21's signing mechanism is superseded by D23.

## M1 contracts, local (Prompt 09A, 16 Dec)

- Cargo workspace `contracts/` with `keo-factory` and `keo-pot` (SDK 30.0.0); interfaces, auth model, storage, verification rules and test map in [contracts/factory/README.md](../contracts/factory/README.md) and [contracts/pot/README.md](../contracts/pot/README.md). Implementation choices: D28.
- 47 tests pass (factory 26, pot 21) against the built wasm, covering architecture acceptance tests 1 to 10 plus security tests; `cargo fmt --check` and `clippy -D warnings` clean. Signed tests use ed25519 test smart accounts, not passkeys or classic accounts.
- Verified SDK behaviour: a deploying contract is not implicitly authorized for `require_auth` in the new contract's constructor; the factory authorizes the exact constructor call. Constructor failures surface as `Error(Context, InvalidAction)`. `events().all()` covers only the latest invocation.
- Security fix during review: deployment salt is bound to the organizer, so an observer of an `accept` cannot occupy that pot address.
- The 09A local hashes (pot `63c730a2…`, factory `c68399df…`) came from a stale Rust 1.97.1 and are superseded by the D29 release hashes.
- Not done: passkey `accept`/`create`, `packages/shared` terms hash (D24 v1 spec in [architecture.md](architecture.md)), app verification and sponsor allowlist.

### Unresolved risks

- Passkey `factory.accept` unproven until the M2 run (deadline 20 Dec); if it fails, stop for a maintainer decision (no approved fallback).
- Treasury below floor; about 96 USDC more needed by 22 Dec, manual faucet only.
- Hosting provider and Supabase project not chosen or created (maintainer accounts needed).
- PGlite is a new dependency, added only at K19; if it fails, fresh clones need another no-Docker Postgres option.
- Kit and contracts unaudited; testnet only. Schedule is tight: 13 days, solo-paced.
- Eligibility, solo or team, and DoraHacks registration unconfirmed.

## M1 Testnet deployment (Prompt 09B, 16 Dec)

- Reproducible build (D29): Rust pinned to 1.100.1; macOS, fresh-clone and CI Linux builds byte-identical; CI fails on any hash difference from `contracts/release.sha256`. Factory `e8188266…d5a5`, pot `3d54961e…8200`.
- Factory `CBQJTPETDOARXJJMPGR6WLHH4FYO5ASCUCUZ3QKH23CTW4U4JOWWMTZ4`, Circle testnet USDC only (D30), read back independently. Pots A `CDLEQ3X5…E26B` and B `CB3TXI2V…XFH`.
- 20 complete-run transactions (plus 3 trustlines from an interrupted first run) and 44 checks (22 simulated rejections, 22 RPC read-backs), all passed: tests 1, 2, 5, 7, 9 plus revocation, offer and signature expiry, registry and executable verification, release rules, E3 reconciliation. Evidence, fees and reproduction: [deployment.md](deployment.md); scripts in `contracts/testnet/`.
- Costs: factory deploy 79.76 XLM, `create` 1.15 XLM, but 50.24 XLM when it also extends the shared pot code entry to 180 days (first pot, then whenever that entry falls below 30 days). Sponsor fee caps (D18) must allow for this or extend the code TTL separately.
- Not shown: passkey `accept`/`create` (due 20 Dec), sponsored factory calls, exact live deadline boundary, frozen recipient on testnet, app verifier.

## Prompt 10 assurance review (16 Dec)

- Internal, AI-assisted review; not a professional audit. No contract change, deployment, transaction or faucet request. Rules not re-fetched: last verified the same day (Gate 1).
- Contracts conform to D04, D20 to D30 and K06, K07, K14, K25. Findings F1 to F10 with disposition in [assurance.md](assurance.md): evidence overwrite and inheritance (F1) and the mixed fee figure (F2) fixed; lumpy TTL rent on ordinary calls (F3) and idle-entry archival (F4) accepted with sponsor and operations mitigations; organizer-as-recipient (F5) awaits a maintainer decision.
- Clean rebuild reproduces both release hashes. New test `consumed_acceptance_cannot_be_revoked_and_configuration_never_changes`: 48 contract tests pass (factory 27, pot 21).
- `npm run verify:deployment` (read-only, RPC and Horizon, no keys): 50 verified, 0 failed, 0 unavailable at ledger 6,277,730. `npm run test:deployment`: 13 offline tests. Evidence provenance in `contracts/testnet/deployments.json`; future runs write per-run files (D31). The changed `deploy.mjs` and `acceptance.mjs` are syntax-checked and unit-tested but not run against the network.
- Fees by run: deployment 84.9619285, interrupted acceptance 0.0000300, complete acceptance 51.6328067, combined 136.5947652 XLM (26 transactions).

## Tooling

- Project-local Stellar CLI 30.0.1 at `.tools/bin/stellar` (git-ignored). Global CLI is 27.1.0 and is not used. Soroban Rust SDK 30.0.0 refuses plain `cargo build`; use `stellar contract build`.
- Node 24.7.0 installed (project needs 22.12 or later; `.nvmrc` pins 22.12). Rust 1.100.1 pinned by `rust-toolchain.toml` (global default `stable` left at 1.97.1; `rustup` self-updated to 1.29.3 while installing 1.100.1). JS SDK 17.4.0. Google Chrome installed (used by E4 automation).
- Checks: `npm run check` (format, docs links and IDs), `npm run test:experiments` (E3, E5, E6 tests; run `npm ci` in `experiments/e4` and `experiments/e6` first) `npm run test:contracts` (`contracts/`: locked wasm build, hash check against `contracts/release.sha256`, then 47 Rust tests) and `npm run test:e7` (E7 historical: 17 tests), `npm run test:deployment` (13 offline verifier and evidence tests) and `npm run verify:deployment` (read-only Testnet check; needs network). CI runs all of them plus contract fmt and clippy; the `contracts` job downloads Stellar CLI 30.0.1, checks its SHA-256 and verifies the wasm hashes against `contracts/release.sha256`.
- Local state, git-ignored: `.tools/`, `experiments/e4/.local/` (sponsor key, logs), `.claude/settings.local.json` (commit and PR attribution disabled locally). Stellar identities `keo-e1` and `keo09b-{organizer,recipient,stranger,member1,member2}` are in `~/.config/stellar` (testnet only).

## Testnet accounts and balances (16 Dec 2026, end of Prompt 09B)

| Item                                                               | Identifier                                                 | Balance                           |
| ------------------------------------------------------------------ | ---------------------------------------------------------- | --------------------------------- |
| Experiment account `keo-e1` (E6 treasury)                          | `GC724N5VIFPS6R5AGQH45SQACR2QTRGJFVML5LCCBNY353TAOZHESSD2` | 18.2975 USDC, 9914.2577 XLM       |
| E1 pot (cannot release)                                            | `CBDZN4JTFPKX6TA5PDNLS3TVFXBJGCTS55V5OKMETVT3LLVF2PFU5AXM` | 1.6425 USDC, unrecoverable        |
| Wallet from Touch ID run (E6 grant recipient)                      | `CDDUJ6Y6K5REUWXRJUYHDJUY34B4XRBLQ62V3RETROM3YJAI2GORDFQH` | 0.025 USDC, 0 XLM                 |
| Wallet from first automated run                                    | `CADKUSUTIXEHR4TA4DTDYMMDDLLYPMQNYKZJKCXW6SK2L53PP5RJU24M` | 0.015 USDC (virtual passkey gone) |
| Wallet from failed first run                                       | `CDPL7KKPEFRDT7UHL6GJKORGGANZLVKTMULJ4DA2RK5I4Z26GWEYIRXM` | 0.02 USDC, stranded               |
| Sponsor `GC7ZLFZRPVDTCYBIR6KCZFWA4MGHE2DJZXU4O3SBYGEL2ZTDYM6IX736` | key in `experiments/e4/.local/`                            | about 9,999.73 test XLM           |

E7 pots A, B, C (`CC7WSKPS…4IUK`, `CBGHPYJT…4FXC`, `CDZRPBBT…2D4W`) hold 0; the E7 test recipient `GCBZ3BW3…UNOS` holds 11.1095678 KEOTEST and 0 USDC (the 0.05 USDC was returned to the treasury). Generated E7 keys were not saved.

USDC contract `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` (issuer `GBBD47IF…LA5`). Budget rule: no more faucet requests without need; the faucet allows one request per address every 2 hours.

## Blockers and open items

- No technical blockers. Prompt 11 waits for maintainer approval. Integration blocker: passkey `factory.accept` and `create` (D23, 20 Dec).
- Open decision: organizer as recipient (F5 in [assurance.md](assurance.md)).
- Prerequisites before M6: hosting account, Supabase project, funded treasury, approval of D26.
- Optional: OpenZeppelin Relayer API key if Channels should replace the Keo sponsor (D18).

## Manual steps still required

- Review the Prompt 10 findings ([assurance.md](assurance.md)), decide F5 and approve Prompt 11.
- Confirm eligibility, solo or team, and register on DoraHacks ([hackathon.md](hackathon.md)).
- Faucet requests by 22 Dec (reCAPTCHA; only the maintainer can do them).
- Start the market-validation calls (17 to 26 Dec).

## Next task

After approval (Prompt 11): the 20 Dec passkey proof against the deployed factory `CBQJTPET…MTZ4` (D23). A passkey smart account (E4 kit, real Touch ID) signs the recipient's `factory.accept` and a passkey organizer signs `factory.create`, each submitted by a sponsor that simulates first and applies an operation-specific fee cap (no global limit increase). Record the run with the per-run evidence files, add it to `deployments.json`, and extend `verify:deployment` to its pot. If the passkey path fails, stop for a maintainer decision (no approved fallback). The `keo09b-*` accounts hold only test XLM (USDC trustlines on recipient and members, 0 USDC). Do not start E8, E9, the app, indexer, hosting or the `KEOTEST` factory before approval.
