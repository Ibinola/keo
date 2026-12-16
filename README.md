# Keo

**Collect together. Give with confidence.**

Keo is a group contribution platform built on Stellar that automatically tracks contributions and restricts payouts to the intended recipient.

> **Status: implementation is in progress. No product feature exists yet.** The repository currently holds the engineering foundation and specifications. The [interactive walkthrough](https://claude.ai/artifact/5gETUFDUivKeYrnw9fPp5s) is a **simulated prototype** with pretend money; it is not an implementation.

## Problem and audience

Groups collect money by bank transfer and memory. The organizer's personal account holds the money, the paid list is kept by hand, chasing is awkward, and members abroad are left out. Keo is built first for Nigerian friends and family groups (weddings, birthdays, burials), including members abroad, then for alumni, religious, town and estate groups.

## Proposed solution

One shareable collection link. Each member gets a personal payment address, so every payment is matched to them automatically. The list updates itself, goals and totals stay visible, and the money can only be released to the recipient who accepted the collection. Screens use plain language; technical proof is one tap away.

## Capabilities and status

| Capability                                        | Status                                             |
| ------------------------------------------------- | -------------------------------------------------- |
| Fixed, Minimum and Flexible contribution types    | Prototype only                                     |
| Recipient invitation, acceptance and activation   | On-chain acceptance built locally; app not started |
| Personal payment addresses and automatic matching | Not started (E2, E3)                               |
| Passkey sign-up and sponsored fees                | Not started (E4, E5)                               |
| Recipient-only payout enforced by a contract      | Contracts built and tested locally; not deployed   |
| Receipts, WhatsApp summary, explorer links        | Prototype only                                     |
| Reproducible test funding and one-command demo    | Not started                                        |

Requirement IDs and statuses: [docs/requirements.md](docs/requirements.md). Nothing here is Verified. There are no deployed Keo contracts, product transactions or hosted URLs yet.

## Why Stellar

Protocol 30 added muxed contract addresses, which let one contract give every member their own address while each payment names its sender. Fees are low, and passkey smart accounts with sponsored fees can hide wallet complexity. These are design reasons from Stellar's documentation; we validate them in [experiments E1 to E7](docs/experiments.md) before relying on them.

## Repository structure

```text
apps/web        Planned web app (not started)
apps/indexer    Planned event indexer (not started)
contracts/      Factory and pot contracts (local tests pass; not deployed)
packages/shared Planned shared logic (not started)
experiments/    Feasibility experiments E1 to E7 (code and evidence)
scripts/        Repository scripts (docs check)
docs/           Product, architecture, requirements, decisions, experiments, hackathon, progress
```

## Prerequisites

- Node.js 22.12 or later (`.nvmrc` pins 22.12) and npm
- For later phases: Rust (stable) with the `wasm32v1-none` target, and Stellar CLI 30.0.1 (reference versions are listed in [docs/decisions.md](docs/decisions.md), D14)

## Setup that works today

```bash
npm install
npm run check   # formats and docs checks
npm run test:contracts   # needs Rust and .tools/bin/stellar 30.0.1; see contracts/factory/README.md
```

`npm run demo` does not exist yet.

## Development status

Current phase and next task: [docs/progress.md](docs/progress.md). Contributor and agent instructions: [AGENTS.md](AGENTS.md). Hackathon rules and checklists: [docs/hackathon.md](docs/hackathon.md).

## AI-assisted development

Keo is built with AI assistance (Claude Code) under the maintainer's direction. Every claim in this repository is backed by evidence in [docs/experiments.md](docs/experiments.md) or labelled as not yet built.

## Licence

[MIT](LICENSE).
