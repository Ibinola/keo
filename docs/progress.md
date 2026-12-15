# Progress

Short handoff. Update after each meaningful task.

## Phase

Feasibility experiments (gate 1, 17 Dec). Foundation done; E1 to E5 passed (E4 with a virtual authenticator); no product features yet.

## Completed

- Local repository, MIT licence, `.gitignore`, `.editorconfig`, `.env.example` (placeholders), `.nvmrc`, `rust-toolchain.toml`.
- AGENTS.md (canonical) and CLAUDE.md (imports it).
- Docs: product, architecture, requirements (K01 to K33, O1 to O7), decisions, experiments (E1 to E9), hackathon.
- Published as a public repository: https://github.com/Ibinola/keo (main). First CI run passed.
- E1 passed (see docs/experiments.md): Circle testnet USDC has 7 decimals; a bare pot holds it. Stellar CLI 30.0.1 is built locally in `.tools/` (git-ignored); the global CLI is still 27.1.0.
- E2 and E3 passed: payments to W addresses on the unchanged pot are attributed per member from RPC events alone; replay-safe; direct transfers are Unassigned. See docs/experiments.md, D15 and D16.
- E3 parser corrected (foreign assets excluded from settlement totals; full-category replay check) with 6 regression tests.
- E4 and E5 passed: a passkey smart account paid a member W address; a policy-restricted Keo sponsor paid all fees; wallet holds no XLM. Real-device passkey run still pending. See D17, D18.
- Foundation checks: Prettier format check and a docs link and ID check, run by CI.

## Active

Nothing in progress.

## Next

Real-device E4 run (manual, docs/experiments.md), then E6 and E7. Gate 1 on 17 Dec.

## Outstanding decisions

- Solo entry or team; participant eligibility is unconfirmed (docs/hackathon.md).
- Whether to upgrade the global Stellar CLI (project-local 30.0.1 works for now).
- Optional: an OpenZeppelin Relayer API key if OZ Channels should replace the Keo sponsor (D18).

## Blockers

- None. (Global Stellar CLI is 27.1.0; experiments use the project-local 30.0.1.)

## Last verified checks

15 Dec 2026: `npm run check` (format, docs links and IDs) and `npm run test:experiments` (6 E3 accounting tests, 13 E5 sponsor-policy tests) pass locally. E1 to E5 verified on testnet with transaction evidence in docs/experiments.md. No contract or app tests exist yet.

## Relevant IDs

O1 (repository public; licence label not yet shown by GitHub), K19 (In progress). E1 to E5 passed; E6 and E7 next; K02 and K03 validated at experiment level only.
