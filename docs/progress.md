# Progress

Handoff for a fresh session. Update after each meaningful task. Evidence and detail live in [experiments.md](experiments.md); decisions in [decisions.md](decisions.md).

## Phase

Feasibility experiments before gate 1 (17 Dec 2026). Foundation done. No product features, production contracts or app exist yet. Repository: <https://github.com/Ibinola/keo> (public, `main`, CI green).

## Experiment verdicts (all Stellar testnet, 15 and 16 Dec 2026)

| ID     | Verdict | One line                                                                                                                                                                                                  |
| ------ | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E1     | Passed  | Bare pot holds Circle testnet USDC; asset has 7 decimals                                                                                                                                                  |
| E2     | Passed  | Transfers to member W addresses credit the unchanged pot; no deposit function                                                                                                                             |
| E3     | Passed  | Per-member totals rebuilt from RPC events alone; replay-safe; direct transfers are Unassigned. Parser corrected after review (foreign assets excluded; full replay comparison; 6 tests)                   |
| E4     | Passed  | Passkey smart account paid a W address, with a virtual authenticator and with real Touch ID                                                                                                               |
| E5     | Passed  | Keo-controlled, policy-restricted sponsor paid all fees; contributor wallet holds 0 XLM (13 policy tests)                                                                                                 |
| E6     | Passed  | Technical only. Hosted treasury grant of Circle USDC (0.01, duplicate refused); fresh-clone `KEOTEST` asset, two isolated sessions, same pot and E3 accounting; 11 tests (session-count bug fixed 16 Dec) |
| E7     | Passed  | Recipient-only release (D04) proven by 17 contract tests and testnet pots with KEOTEST and Circle USDC. K25 co-signing passed with ed25519 accounts only; passkey co-signing not shown                    |
| E8, E9 | Not run | Conditional                                                                                                                                                                                               |

E6 findings so far: Circle faucet lists Stellar Testnet, delivered 20 USDC about 9 minutes late, 2-hour limit per address, reCAPTCHA (no scripted grants).

## Architecture decisions in force

D15 to D21 are the current ones. Pot shape and co-signing: D20, D21 (production pots via a Keo factory with a fixed wasm hash). contributions are plain token transfers to W addresses, attributed from token-contract events (D15, D16); wallets use smart-account-kit 0.11.1 with OpenZeppelin stellar-accounts v0.8.0 (D17); Keo runs its own restricted sponsor endpoint (D18). Earlier D01 to D14 still apply, including the release rules (D04) and test-asset policy (D05).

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

- No technical blockers.
- Participant eligibility, solo or team, and DoraHacks registration are unconfirmed ([hackathon.md](hackathon.md)).
- Optional: OpenZeppelin Relayer API key if Channels should replace the Keo sponsor (D18).
- Production sponsor allowlist must change from one pot to "pots deployed by the Keo factory" (D21).
- K25 for passkey recipients is unproven (D21); a real-passkey co-signing run is needed, or acceptance stays app-level and is disclosed.
- Operational funding (due 22 Dec): treasury holds 18.2975 USDC, below the 20 USDC grant floor; needs faucet requests. Seeded scenario wallets need their own balances (E6 future requirements).

## Manual steps still required

- None. The E4 server on port 5174 was stopped on 16 Dec.

## Next task

Gate 1 review (17 Dec): E1 to E7 done; do not start E8, E9 or production contracts without approval. Then K07 (production pot and factory, from D20 and D21), operational funding by 22 Dec. Requirement status: O1 and K19 In progress; K02, K03, K10, K07 (release rules) and K25 (ed25519 only) validated at experiment level only (still Not started as product features).
