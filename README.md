# Keo

**Giving together.**

Keo is a group contribution platform built on Stellar that automatically tracks contributions and restricts payouts to the intended recipient.

> **What works today** — Local passkey sign-in, private drafts and account-owned collection records work. The [testnet contracts](docs/deployment.md) run separately. The public demo uses synthetic data and simulated participation, payments and receipts. Signed-in members can pay test USDC on Stellar Testnet, and one live release (payout) to a recipient has been run ([evidence](docs/deployment.md#live-release-payout-on-testnet-d53-20-dec-2026)). The [original walkthrough](https://claude.ai/artifact/5gETUFDUivKeYrnw9fPp5s) is also a simulation.

## Problem and audience

Groups collect money by bank transfer and memory. The organizer's personal account holds the money, the paid list is kept by hand, chasing is awkward, and members abroad are left out. Keo is built first for Nigerian friends and family groups (weddings, birthdays, burials), including members abroad, then for alumni, religious, town and estate groups.

## Proposed solution

One shareable collection link. Each member gets a personal payment address, so Keo can match a payment to a member number without claiming to identify the sender. The list updates itself, goals and totals stay visible, and the money can only be released to the recipient who accepted the collection. Screens use plain language; technical proof is one tap away.

## Capabilities and status

| Capability                                        | Status                                                                                 |
| ------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Fixed, Minimum and Flexible contribution types    | Built in the app on Testnet (Prompt 16); live funded payment not yet run               |
| Recipient invitation, acceptance and activation   | Built in the app on Testnet (Prompt 15); virtual-passkey evidence                      |
| Personal payment addresses and automatic matching | Built (member W addresses, indexer, reconciliation); read-only Testnet probe           |
| Passkey accounts (sign-up, sign-in, sessions)     | Built (Prompt 14); also on an invitation-only beta                                     |
| Smart wallet and sponsored fees                   | Built in the app on Testnet (Prompt 15)                                                |
| Recipient-only payout enforced by a contract      | Pots created by the app on Testnet; guided payments and one organizer release run live |
| Receipts, WhatsApp summary, explorer links        | Receipts and explorer links built (Prompt 16); WhatsApp summary prototype only         |
| Reproducible test funding and one-command demo    | Not started                                                                            |

Requirement IDs and statuses: [docs/requirements.md](docs/requirements.md). Only K07 (the contracts, against their Testnet criteria) is Verified; nothing user-facing is. Keo's factory is deployed on Stellar Testnet with ordinary-account acceptance tests (contract IDs, wasm hashes and transactions: [docs/deployment.md](docs/deployment.md)); the signed-in app now deploys passkey wallets and accepts, revokes and opens collections on Testnet (app transactions in the same file, made with a virtual passkey in automated tests). Guided contributions, the indexer and pot verification are built (Prompt 16) and tested offline and read-only against Testnet; three live payments (Fixed and Minimum, two members) were made and credited and one organizer release paid 2.50 test USDC to the recipient (see [deployment evidence](docs/deployment.md#live-funded-contribution-on-testnet-prompt-16-20-dec-2026); `npm run verify:deployment` re-checks them read-only). The only hosted site is an invitation-only beta with wallets and payments switched off ([docs/beta.md](docs/beta.md)).

## Testnet contracts

| Contract            | ID (Stellar Testnet)                                                                                                                                                    | Wasm SHA-256                                                       |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Factory (USDC only) | [`CBQJTPETDOARXJJMPGR6WLHH4FYO5ASCUCUZ3QKH23CTW4U4JOWWMTZ4`](https://stellar.expert/explorer/testnet/contract/CBQJTPETDOARXJJMPGR6WLHH4FYO5ASCUCUZ3QKH23CTW4U4JOWWMTZ4) | `e818826658460d01826377ccd4754ceae3d140465dc21201a141354f9eb8d5a5` |
| Pot (pinned code)   | Deployed only by the factory; example pot [`CDLEQ3X5…E26B`](https://stellar.expert/explorer/testnet/contract/CDLEQ3X5WPPQEZ6UJXZHYUNB2OUD7AAVKRNRDH4IF5NB6FBS5STHE26B)  | `3d54961efd9312e25e32bb7ac60a503a06eb3ce129b0a4badc6b2bd329b48200` |

Reproducible build (Rust 1.100.1, Stellar CLI 30.0.1, CI checks the hashes), acceptance-test transactions with ordinary accounts, fees and limitations: [docs/deployment.md](docs/deployment.md). Check it yourself, read-only and without keys: `npm run verify:deployment`. Internal review findings (not a professional audit): [docs/assurance.md](docs/assurance.md). Passkey and sponsored factory calls from the app: [docs/deployment.md](docs/deployment.md#app-journey-on-testnet-prompt-15-17-dec-2026).

## Why Stellar

Protocol 30 added muxed contract addresses, which let one contract give every member their own address while each payment names its sender. Fees are low, and passkey smart accounts with sponsored fees can hide wallet complexity. These are design reasons from Stellar's documentation; we validate them in [experiments E1 to E7](docs/experiments.md) before relying on them.

## Repository structure

```text
apps/web        Next.js shell: placeholder page and /api/health (screens come later)
apps/indexer    Planned event indexer (not started)
contracts/      Factory and pot contracts (local tests; testnet deployment scripts in contracts/testnet)
packages/shared Money, accounting, terms, lifecycle and access logic (tested)
packages/db     PostgreSQL migrations and repositories (PGlite locally)
experiments/    Feasibility experiments E1 to E7 (code and evidence)
scripts/        Repository scripts (docs check)
docs/           Product, architecture, requirements, decisions, experiments, hackathon, progress
```

## Prerequisites

- Node.js 22.13 or later (`.nvmrc` pins 22.13) and npm
- For contract builds: Rust 1.100.1 (pinned by `rust-toolchain.toml`) with the `wasm32v1-none` target, and Stellar CLI 30.0.1 (reference versions are listed in [docs/decisions.md](docs/decisions.md), D14)

## How to run

From the repository root, install dependencies with `npm ci`. Start the local demo with **`npm run dev`** and open [localhost:3000/demo](http://localhost:3000/demo). No credentials, wallet or environment file are required for this simulation. The app uses local PGlite. See [.env.example](.env.example) for configuration, including `KEO_APP_ENV`, `KEO_PGLITE_DIR` and `KEO_WEBAUTHN_ORIGINS`. Keep `DATABASE_URL` unset for this local run. For verifiable Stellar activity see [deployment evidence](docs/deployment.md).

Hosted version: an invitation-only beta runs at `https://beta.givewithkeo.com` for accounts and drafts; wallets, payments and grants are switched off there. The public site is **not live yet.** The code, [render.yaml](render.yaml) and PostgreSQL support are ready and tested locally and in CI; the public site `https://givewithkeo.com` will exist only after its paid Render resources are activated (planned around 25 Dec 2026). Status, costs and the activation checklist: [docs/hosting.md](docs/hosting.md). Until then, judges run the local demo above.

## Development commands

```bash
npm ci
npm run check        # format, lint, typecheck, docs
npm test             # shared and database tests (in-memory PGlite, no services)
npm run test:pg      # the same suites on PostgreSQL: set KEO_TEST_DATABASE_URL (throwaway databases)
npm run db:migrate   # apply outstanding migrations while keeping existing data
npm run db:seed      # synthetic wedding session (made-up rows, not blockchain evidence)
npm run dev          # web app at http://localhost:3000, health at /api/health
npm run build        # production build
npm run verify       # check, test, experiment and deployment tests, build
npm run test:e2e     # browser tests with a virtual passkey (needs Google Chrome; run after npm run build)
npm run test:ui      # layout, contrast, keyboard and lost-connection checks on seeded data (same needs)
npm run test:contracts      # needs Rust and .tools/bin/stellar 30.0.1; see contracts/factory/README.md
npm run verify:deployment   # read-only check of the Testnet deployment (network access, no keys)
```

Use a separate KEO_PGLITE_DIR (for example `.local/preview`) for each concurrent server. For a deliberate reset only, `npm run db:reset` deletes the marked development database. `npm run db:adopt` marks an older database for reset after you verify its contents and back it up.

No account, secret or Docker is needed for any command except the contract build and the optional Testnet journey. `npm run demo` does not exist yet.

Stellar Testnet steps in the app (optional): set `FEE_SPONSOR_SECRET`, `KEO_ENVELOPE_KEY` and, for test-USDC grants, `TEST_FUNDS_TREASURY_SECRET` in `apps/web/.env.local` (git-ignored; see [.env.example](.env.example)). Then a signed-in account can set up its passkey wallet on **Profile**, invite a recipient with a private link, have them accept with their passkey and read a six-digit check code to you, and open the collection with your own passkey. Every network step is a separate button and a fresh passkey approval of the exact terms; Keo's sponsor pays the fees. Without these variables the app works as before and network steps say they are not available. `KEO_E2E_TESTNET=1 npm run test:e2e` runs the whole journey on Testnet with a virtual passkey (it spends a little Testnet XLM).

Passkeys: open the app at `http://localhost:3000` (not `127.0.0.1`, which is a different site for passkeys) and choose **Sign in**, then **Create your Keo account**. Your device's own passkey prompt (fingerprint, face or device unlock) creates the account; Keo never receives biometric data. A passkey made here works only for this local app. In this test version a lost passkey cannot be recovered. Signing in never approves a payment, a collection or a payout. Without signing in, the demonstration still works and stores its made-up data only in your browser.

Contributions (Prompt 16): on an active collection a member joins from its link (optional display name), presses **Check now** (the server verifies the pot against the accepted terms and reconciles indexed payments with the live balance), enters an amount within the type's rules, reviews the exact test USDC, member address and a labelled estimate, and approves with a passkey. Keo's sponsor pays the fee. A payment counts only once its own transfer event is indexed. The indexer runs inside the server every 5 s when the chain variables are set (`KEO_INDEXER=off` disables it; optional `STELLAR_RPC_URL`). `npm run probe:index` runs a read-only Testnet indexer check without keys.

Real and simulated: the `/demo` journey and the seeded example collections are simulated and labelled. Signed-in wallets, invitations, acceptance, activation, pot verification, indexing and guided payments use Stellar Testnet. Limitations: Testnet only, localhost passkeys until the hosted site is live (see [hosting](docs/hosting.md)), only one live release so far (by an organizer, before the deadline; releases by others after the deadline or for late funds are tested offline only), estimates use labelled demo rates, and three live contributions so far (more need a funded test-USDC treasury: grants stop at its 20 USDC floor).

Use **Check again** to recover an unfinished network operation. Viewing status alone never sends a transaction. If self-collection approval expires before the deadline, accept the original terms again and approve opening separately.

For live browser tests, export the test credentials in the test process. Leave the treasury unset to check disabled grants. With a treasury, set `KEO_E2E_GRANT=refused` for an underfunded account or `KEO_E2E_GRANT=confirmed` to send **5 test USDC** and verify a duplicate returns the same transaction. A network outage fails either test. `KEO_E2E_DATABASE_URL=postgres://…` runs the browser tests with the app on PostgreSQL (a throwaway database is created and dropped).

## Development status

Current phase and next task: [docs/progress.md](docs/progress.md). Contributor and agent instructions: [AGENTS.md](AGENTS.md). Hackathon rules and checklists: [docs/hackathon.md](docs/hackathon.md).

## AI-assisted development

Keo is built with AI assistance (Claude Code and Codex) under the maintainer's direction. Every claim in this repository is backed by evidence in [docs/experiments.md](docs/experiments.md) or labelled as not yet built.

## Licence

[MIT](LICENSE).
