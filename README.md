# Keo

**Giving together, made simple.**

Keo is a group contribution platform built on Stellar that automatically tracks contributions and restricts payouts to the intended recipient.

> **Status: implementation is in progress. No customer workflow (sign-in, creating, joining or paying) exists yet.** The repository holds the contracts, the application foundation (shared business logic, database, web shell; see [docs/foundation.md](docs/foundation.md)), the design system, and a public homepage, How it works, FAQ and `/demo` page whose collection views use synthetic data and simulated actions with no chain calls (see [docs/design-system.md](docs/design-system.md)), plus specifications. The [interactive walkthrough](https://claude.ai/artifact/5gETUFDUivKeYrnw9fPp5s) is a **simulated prototype** with pretend money; it is not an implementation.

## Problem and audience

Groups collect money by bank transfer and memory. The organizer's personal account holds the money, the paid list is kept by hand, chasing is awkward, and members abroad are left out. Keo is built first for Nigerian friends and family groups (weddings, birthdays, burials), including members abroad, then for alumni, religious, town and estate groups.

## Proposed solution

One shareable collection link. Each member gets a personal payment address, so every payment is matched to them automatically. The list updates itself, goals and totals stay visible, and the money can only be released to the recipient who accepted the collection. Screens use plain language; technical proof is one tap away.

## Capabilities and status

| Capability                                        | Status                                                              |
| ------------------------------------------------- | ------------------------------------------------------------------- |
| Fixed, Minimum and Flexible contribution types    | Prototype only                                                      |
| Recipient invitation, acceptance and activation   | On-chain acceptance on testnet (ordinary accounts); app not started |
| Personal payment addresses and automatic matching | Not started (E2, E3)                                                |
| Passkey accounts (sign-up, sign-in, sessions)     | Built for localhost (Prompt 14); hosted domain not set up           |
| Smart wallet and sponsored fees                   | Not started in the app (proven in E4, E5)                           |
| Recipient-only payout enforced by a contract      | Contracts deployed on Stellar Testnet; app pending                  |
| Receipts, WhatsApp summary, explorer links        | Prototype only                                                      |
| Reproducible test funding and one-command demo    | Not started                                                         |

Requirement IDs and statuses: [docs/requirements.md](docs/requirements.md). Only K07 (the contracts, against their Testnet criteria) is Verified; nothing user-facing is. Keo's factory is deployed on Stellar Testnet with ordinary-account acceptance tests (contract IDs, wasm hashes and transactions: [docs/deployment.md](docs/deployment.md)); there are no product transactions from an app or hosted URLs yet.

## Testnet contracts

| Contract            | ID (Stellar Testnet)                                                                                                                                                    | Wasm SHA-256                                                       |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Factory (USDC only) | [`CBQJTPETDOARXJJMPGR6WLHH4FYO5ASCUCUZ3QKH23CTW4U4JOWWMTZ4`](https://stellar.expert/explorer/testnet/contract/CBQJTPETDOARXJJMPGR6WLHH4FYO5ASCUCUZ3QKH23CTW4U4JOWWMTZ4) | `e818826658460d01826377ccd4754ceae3d140465dc21201a141354f9eb8d5a5` |
| Pot (pinned code)   | Deployed only by the factory; example pot [`CDLEQ3X5…E26B`](https://stellar.expert/explorer/testnet/contract/CDLEQ3X5WPPQEZ6UJXZHYUNB2OUD7AAVKRNRDH4IF5NB6FBS5STHE26B)  | `3d54961efd9312e25e32bb7ac60a503a06eb3ce129b0a4badc6b2bd329b48200` |

Reproducible build (Rust 1.100.1, Stellar CLI 30.0.1, CI checks the hashes), acceptance-test transactions with ordinary accounts, fees and limitations: [docs/deployment.md](docs/deployment.md). Check it yourself, read-only and without keys: `npm run verify:deployment`. Internal review findings (not a professional audit): [docs/assurance.md](docs/assurance.md). Passkey and sponsored factory calls are not shown yet.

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

## Setup that works today

```bash
npm install
npm run check        # format, lint, typecheck, docs
npm test             # shared and database tests (in-memory PGlite, no services)
npm run db:reset     # recreate .local/pglite from empty (only a Keo-marked dev database is ever deleted)
npm run db:adopt     # one-off: mark an existing .local/pglite (made before the marker existed) as resettable
npm run db:seed      # synthetic wedding session (made-up rows, not blockchain evidence)
npm run dev          # web shell at http://localhost:3000, health at /api/health
npm run build        # production build
npm run verify       # everything above plus experiment and deployment tests
npm run test:e2e     # browser tests with a virtual passkey (needs Google Chrome; run after npm run build)
npm run test:contracts      # needs Rust and .tools/bin/stellar 30.0.1; see contracts/factory/README.md
npm run verify:deployment   # read-only check of the Testnet deployment (network access, no keys)
```

No account, secret or Docker is needed for any command except the contract build. `npm run demo` does not exist yet.

Passkeys: open the app at `http://localhost:3000` (not `127.0.0.1`, which is a different site for passkeys) and choose **Sign in**, then **Create your Keo account**. Your device's own passkey prompt (fingerprint, face or device unlock) creates the account; Keo never receives biometric data. A passkey made here works only for this local app. In this test version a lost passkey cannot be recovered. Signing in never approves a payment, a collection or a payout. Without signing in, the demonstration still works and stores its made-up data only in your browser.

## Development status

Current phase and next task: [docs/progress.md](docs/progress.md). Contributor and agent instructions: [AGENTS.md](AGENTS.md). Hackathon rules and checklists: [docs/hackathon.md](docs/hackathon.md).

## AI-assisted development

Keo is built with AI assistance (Claude Code) under the maintainer's direction. Every claim in this repository is backed by evidence in [docs/experiments.md](docs/experiments.md) or labelled as not yet built.

## Licence

[MIT](LICENSE).
