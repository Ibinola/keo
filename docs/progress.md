# Progress

Short handoff. Update after each meaningful task.

## Phase

Repository foundation. Product features and experiments have not started.

## Completed

- Local repository, MIT licence, `.gitignore`, `.editorconfig`, `.env.example` (placeholders), `.nvmrc`, `rust-toolchain.toml`.
- AGENTS.md (canonical) and CLAUDE.md (imports it).
- Docs: product, architecture, requirements (K01 to K33, O1 to O7), decisions, experiments (E1 to E9), hackathon.
- Published as a public repository: https://github.com/Ibinola/keo (main). First CI run passed.
- E1 passed (see docs/experiments.md): Circle testnet USDC has 7 decimals; a bare pot holds it. Stellar CLI 30.0.1 is built locally in `.tools/` (git-ignored); the global CLI is still 27.1.0.
- Foundation checks: Prettier format check and a docs link and ID check, run by CI.

## Active

Nothing in progress.

## Next

Run E2 to E7 (gate 1, 17 Dec). E2 first: personal muxed addresses and attribution.

## Outstanding decisions

- Solo entry or team; participant eligibility is unconfirmed (docs/hackathon.md).
- Whether to upgrade the global Stellar CLI (project-local 30.0.1 works for now).

## Blockers

- None.
- Stellar CLI 27.1.0 is installed; the reference version is 30.0.1.

## Last verified checks

15 Dec 2026, local: `npm run check` passes (Prettier format check; docs links and IDs, including a negative test that a broken link fails). CI passed on GitHub for commit 0cf12ba. No contract, app or experiment checks exist yet.

## Relevant IDs

O1 (repository public; licence label not yet shown by GitHub), K19 (In progress). E2 to E7 next; E1 done; E6 findings in docs/experiments.md.
