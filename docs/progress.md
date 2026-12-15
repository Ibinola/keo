# Progress

Short handoff. Update after each meaningful task.

## Phase

Repository foundation. Product features and experiments have not started.

## Completed

- Local repository, MIT licence, `.gitignore`, `.editorconfig`, `.env.example` (placeholders), `.nvmrc`, `rust-toolchain.toml`.
- AGENTS.md (canonical) and CLAUDE.md (imports it).
- Docs: product, architecture, requirements (K01 to K33, O1 to O7), decisions, experiments (E1 to E9, all Not run), hackathon.
- Published as a public repository: https://github.com/Ibinola/keo (main). First CI run passed.
- Foundation checks: Prettier format check and a docs link and ID check, run by CI.

## Active

E1 started: obtaining Stellar CLI 30.0.1 without changing global tools.

## Next

Run experiments E1 to E7 (gate 1, 17 Dec). Start with E1 and E2.

## Outstanding decisions

- Solo entry or team; participant eligibility is unconfirmed (docs/hackathon.md).
- Whether to upgrade the local Stellar CLI to 30.0.1.

## Blockers

- None for the repository. E1 needs a Protocol 30 Stellar CLI (see Active).
- Stellar CLI 27.1.0 is installed; the reference version is 30.0.1.

## Last verified checks

15 Dec 2026, local: `npm run check` passes (Prettier format check; docs links and IDs, including a negative test that a broken link fails). CI passed on GitHub for commit 0cf12ba. No contract, app or experiment checks exist yet.

## Relevant IDs

O1 (repository public; licence label not yet shown by GitHub), K19 (In progress). E1 to E7 next.
