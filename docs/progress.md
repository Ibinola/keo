# Progress

Short handoff. Update after each meaningful task.

## Phase

Repository foundation. Product features and experiments have not started.

## Completed

- Local repository, MIT licence, `.gitignore`, `.editorconfig`, `.env.example` (placeholders), `.nvmrc`, `rust-toolchain.toml`.
- AGENTS.md (canonical) and CLAUDE.md (imports it).
- Docs: product, architecture, requirements (K01 to K33, O1 to O7), decisions, experiments (E1 to E9, all Not run), hackathon.
- Foundation checks: Prettier format check and a docs link and ID check, run by CI.

## Active

Nothing in progress.

## Next

Run experiments E1 to E7 (gate 1, 17 Dec). Start with E1 and E2.

## Outstanding decisions

- Which GitHub account owns the repository (see Blockers).
- Solo entry or team; participant eligibility is unconfirmed (docs/hackathon.md).
- Whether to upgrade the local Stellar CLI to 30.0.1.

## Blockers

- The repository is not yet published. Several GitHub accounts are logged in and the active one has an invalid token, so the owner must be chosen.
- Stellar CLI 27.1.0 is installed; the reference version is 30.0.1.

## Last verified checks

15 Dec 2026, local: `npm run check` passes (Prettier format check; docs links and IDs, including a negative test that a broken link fails). CI has not run because the repository is not published. No contract, app or experiment checks exist yet.

## Relevant IDs

O1, K19 (In progress). E1 to E7 next.
