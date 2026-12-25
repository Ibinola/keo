# Keo: engineering instructions

Canonical instructions for every coding session. Specs live in `docs/`; do not restate them here.

## Project

- Keo is a mobile-first group contribution platform on Stellar. Audience: Nigerian groups, including members abroad.
- Principles: simple language, automatic tracking, transparent collections, recipient-restricted payouts.
- Customer screens need minimal blockchain knowledge. Technical proof stays one tap away.
- State and next task: `docs/progress.md`. Product: `docs/product.md`. Decisions: `docs/decisions.md`.

## Hackathon constraints (Stellar Hacks: Full Orbit)

- Official rules beat project preferences. Re-verify them at meaningful milestones: <https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules>.
- Internal submission target 29 Dec 2026, 18:00 WAT. Official deadline 21:00 WAT, per the DoraHacks countdown.
- Only work done during the submission period is scored. Public full-source repo, working Stellar testnet integration, verifiable contract IDs and transaction hashes, reproducible judge setup.
- Disclose every simulated, unfinished or unsupported feature. Never fabricate progress, transactions or evidence. Claims judges cannot confirm count as not done.
- Respect originality and licences. Never commit secrets.
- Scoring: working product 30, innovation 25, market fit 25, code quality 20.
- Every recommendation, implementation, dependency and submission claim must comply with the official Rules and Details. Keep official requirements apart from internal decisions (`docs/hackathon.md`). Never claim eligibility or registration the maintainer has not confirmed. If the official pages cannot be reached, say so and use the last verified rules provisionally.
- Flag any conflict with these constraints before implementing.
- One maintainer directs this project and uses AI coding tools (Claude Code and Codex) to write it. Say so plainly in the README and any submission text, under "How Keo was built". Never present generated work as hand-written or unreviewed output as verified.

## Product invariants

- Types: Fixed, Minimum, Flexible. Terms are immutable after activation.
- Recipient acceptance precedes activation. The recipient cannot change after activation.
- A payout reaches only the accepted recipient. No function takes a destination.
- Release: before the deadline and before the first successful positive payout, only the organizer. After the deadline, anyone. After the first positive payout, anyone, for late funds. A zero-balance release unlocks nothing.
- Goals are informational and never block release.
- Payment count and contributor count are distinct. A contributor's payments accumulate. Never double-count an event.
- Separate partial, complete, excessive and unassigned payments. Do not assume external transfers can be rejected or refunded.
- Guided-payment validation (app) and on-chain enforcement (contract) are different responsibilities. Record which each rule uses.
- Money is integer base units. Use 7-decimal units only after the asset's precision is confirmed. No floats.
- Local currency values are estimates. No guaranteed fiat conversion or payout.
- Keep personal data off-chain. Minimum and Flexible shared summaries omit individual amounts but keep aggregate totals. Stellar data may still be public.
- Recipient acceptance and check codes confirm an account, not real-world identity.
- Testnet only until separately approved.

## Tooling

- Use the project-local Stellar CLI `.tools/bin/stellar` (30.0.1), not the global one. Build contracts with `stellar contract build`. Testnet identity `keo-e1` lives outside the repo.
- Checks: `npm run check` and `npm run test:experiments`. Current state, balances and next task: `docs/progress.md`.

## Engineering conventions

- Small, focused changes. Avoid needless abstractions and dependencies.
- TypeScript strict. Rust contracts use checked arithmetic. Handle errors explicitly. Validate external input.
- Keep shared business logic in `packages/shared`.
- Money and authorization rules need automated tests. Run relevant checks after changes.
- Never say tests passed unless you ran them successfully. Never replace working functionality with a mock without saying so.
- Keep setup reproducible (`.nvmrc`, `rust-toolchain.toml`, lockfile).
- Record significant architecture decisions in `docs/decisions.md`. Update `docs/progress.md` after meaningful tasks.
- Keep unrelated user changes. No destructive commands, force pushes or history rewrites without approval.
- Do not change global Git config. The only GitHub account to use is `Ibinola`: switching the active `gh` account to it (`gh auth switch -h github.com -u Ibinola`) is allowed when pushing needs it; never switch to any other account.

## Token efficiency

- Start from the current task. Read `docs/progress.md` when you need state. Do not reread every document each turn.
- Load only the spec sections and files the task needs. Cite requirement IDs (O1 to O7, K01 to K33) and experiment IDs (E1 to E9) instead of restating them.
- Prefer targeted searches and edits. Do not regenerate unchanged files or repeat finished research.
- No planning narration. Summarize long command output. Keep reports short.
- Keep each fact in one file; link instead of copying.
- Decide routine, reversible matters yourself. Ask only when blocked, when a decision is consequential, or when authorization is needed.
