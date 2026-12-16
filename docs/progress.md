# Progress

Handoff for a fresh session. Update after each meaningful task. Evidence and detail live in [experiments.md](experiments.md); decisions in [decisions.md](decisions.md).

## Phase

Gate 1 completed 16 Dec 2026 (documentation only); awaiting maintainer approval before implementation. No product features, production contracts or app exist yet. Repository: <https://github.com/Ibinola/keo> (public, `main`, CI green).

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

### Awaiting maintainer approval

- D23 (acceptance design and fallback), D26 (hosted seeded sessions in `KEOTEST`; amends the D05 preference), D27 (K26 deferral and scope), and the K04 and K25 acceptance refinements.
- Start of K07 (M1).

### Unresolved risks

- Passkey `factory.accept` unproven until the M2 run (deadline 20 Dec).
- Treasury below floor; about 96 USDC more needed by 22 Dec, manual faucet only.
- Hosting provider and Supabase project not chosen or created (maintainer accounts needed).
- PGlite is a new dependency, added only at K19; if it fails, fresh clones need another no-Docker Postgres option.
- Kit and contracts unaudited; testnet only. Schedule is tight: 13 days, solo-paced.
- Eligibility, solo or team, and DoraHacks registration unconfirmed.

## Tooling

- Project-local Stellar CLI 30.0.1 at `.tools/bin/stellar` (git-ignored). Global CLI is 27.1.0 and is not used. Soroban Rust SDK 30.0.0 refuses plain `cargo build`; use `stellar contract build`.
- Node 24.7.0 installed (project needs 22.12 or later; `.nvmrc` pins 22.12). Rust 1.97.1 with `wasm32v1-none`. JS SDK 17.4.0. Google Chrome installed (used by E4 automation).
- Checks: `npm run check` (format, docs links and IDs), `npm run test:experiments` (E3, E5, E6 tests; run `npm ci` in `experiments/e4` and `experiments/e6` first) and `npm run test:contracts` (E7: wasm build, then 17 Rust tests). CI runs all three; the `contracts` job downloads Stellar CLI 30.0.1 and checks its SHA-256. CI runs the same.
- Local state, git-ignored: `.tools/`, `experiments/e4/.local/` (sponsor key, logs), `.claude/settings.local.json` (commit and PR attribution disabled locally). Stellar identity `keo-e1` is in `~/.config/stellar` (testnet only).

## Testnet accounts and balances (16 Dec 2026, end of E7)

| Item                                                               | Identifier                                                 | Balance                           |
| ------------------------------------------------------------------ | ---------------------------------------------------------- | --------------------------------- |
| Experiment account `keo-e1` (E6 treasury)                          | `GC724N5VIFPS6R5AGQH45SQACR2QTRGJFVML5LCCBNY353TAOZHESSD2` | 18.2975 USDC, 9999.2579 XLM       |
| E1 pot (cannot release)                                            | `CBDZN4JTFPKX6TA5PDNLS3TVFXBJGCTS55V5OKMETVT3LLVF2PFU5AXM` | 1.6425 USDC, unrecoverable        |
| Wallet from Touch ID run (E6 grant recipient)                      | `CDDUJ6Y6K5REUWXRJUYHDJUY34B4XRBLQ62V3RETROM3YJAI2GORDFQH` | 0.025 USDC, 0 XLM                 |
| Wallet from first automated run                                    | `CADKUSUTIXEHR4TA4DTDYMMDDLLYPMQNYKZJKCXW6SK2L53PP5RJU24M` | 0.015 USDC (virtual passkey gone) |
| Wallet from failed first run                                       | `CDPL7KKPEFRDT7UHL6GJKORGGANZLVKTMULJ4DA2RK5I4Z26GWEYIRXM` | 0.02 USDC, stranded               |
| Sponsor `GC7ZLFZRPVDTCYBIR6KCZFWA4MGHE2DJZXU4O3SBYGEL2ZTDYM6IX736` | key in `experiments/e4/.local/`                            | about 9,999.73 test XLM           |

E7 pots A, B, C (`CC7WSKPS…4IUK`, `CBGHPYJT…4FXC`, `CDZRPBBT…2D4W`) hold 0; the E7 test recipient `GCBZ3BW3…UNOS` holds 11.1095678 KEOTEST and 0 USDC (the 0.05 USDC was returned to the treasury). Generated E7 keys were not saved.

USDC contract `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` (issuer `GBBD47IF…LA5`). Budget rule: no more faucet requests without need; the faucet allows one request per address every 2 hours.

## Blockers and open items

- No technical blockers. Implementation is blocked only on maintainer approval of gate 1.
- Prerequisites for K07: approval of D22 and D23; project-local CLI 30.0.1 and Rust toolchain (present).
- Prerequisites before M6: hosting account, Supabase project, funded treasury, approval of D26.
- Optional: OpenZeppelin Relayer API key if Channels should replace the Keo sponsor (D18).

## Manual steps still required

- Approve or amend gate 1 decisions (above).
- Confirm eligibility, solo or team, and register on DoraHacks ([hackathon.md](hackathon.md)).
- Faucet requests by 22 Dec (reCAPTCHA; only the maintainer can do them).
- Start the market-validation calls (17 to 26 Dec).

## Next task

After approval: M1, K07 production factory and pot (D20, D22, D23) in `contracts/`, with contract acceptance tests 1 to 10 from [architecture.md](architecture.md) in CI, then a testnet deployment with recorded IDs. Do not start E8, E9, app scaffolding or dependency installs before approval.
