# Progress

Short handoff. Update after each meaningful task.

## Phase

Feasibility experiments (gate 1, 17 Dec). Foundation done; E1 to E3 passed; no product features yet.

## Completed

- Local repository, MIT licence, `.gitignore`, `.editorconfig`, `.env.example` (placeholders), `.nvmrc`, `rust-toolchain.toml`.
- AGENTS.md (canonical) and CLAUDE.md (imports it).
- Docs: product, architecture, requirements (K01 to K33, O1 to O7), decisions, experiments (E1 to E9), hackathon.
- Published as a public repository: https://github.com/Ibinola/keo (main). First CI run passed.
- E1 passed (see docs/experiments.md): Circle testnet USDC has 7 decimals; a bare pot holds it. Stellar CLI 30.0.1 is built locally in `.tools/` (git-ignored); the global CLI is still 27.1.0.
- E2 and E3 passed: payments to W addresses on the unchanged pot are attributed per member from RPC events alone; replay-safe; direct transfers are Unassigned. See docs/experiments.md, D15 and D16.
- Foundation checks: Prettier format check and a docs link and ID check, run by CI.

## Active

Nothing in progress.

## Next

E4: a passkey smart account pays a W address (then E5, E6, E7). Gate 1 on 17 Dec.

## Outstanding decisions

- Solo entry or team; participant eligibility is unconfirmed (docs/hackathon.md).
- Whether to upgrade the global Stellar CLI (project-local 30.0.1 works for now).

## Blockers

- None. (Global Stellar CLI is 27.1.0; experiments use the project-local 30.0.1.)

## Last verified checks

15 Dec 2026, local: `npm run check` passes (Prettier format check; docs links and IDs, including a negative test that a broken link fails). Experiments E1 to E3 verified on testnet (evidence in docs/experiments.md); the E3 parser reproduces totals offline from `events.sample.json`. No contract or app tests exist yet.

## Relevant IDs

O1 (repository public; licence label not yet shown by GitHub), K19 (In progress). E1 to E3 passed; E4 to E7 next; E6 findings in docs/experiments.md.
