# Application foundation (Prompt 12)

What exists in the repository now, how to run it, and what is still pending. Decisions: D36 to D41 in [decisions.md](decisions.md). Nothing here is a customer screen or a blockchain integration yet.

## Workspace

| Path                                     | Contents                                                                                                                         |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `packages/shared`                        | `@keo/shared`: framework-independent logic. `@keo/shared` is browser-safe; `@keo/shared/server` adds Node hashing and randomness |
| `packages/db`                            | `@keo/db`: SQL migrations, PGlite client, repositories, local CLI                                                                |
| `apps/web`                               | Next.js 16 App Router shell: `/` placeholder and `/api/health`. Server-only modules `src/server/env.ts` and `src/server/db.ts`   |
| `apps/indexer`                           | Reserved for its milestone                                                                                                       |
| `contracts/`, `experiments/`, `scripts/` | Unchanged. Experiments stay evidence; product logic lives in `packages/`                                                         |

Packages ship TypeScript source (no build step); Next transpiles them. TypeScript is strict with `noUncheckedIndexedAccess`.

## Commands

| Command                                                    | Does                                                                                                                                                                                                                                                   |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run dev` / `build` / `start`                          | Web app                                                                                                                                                                                                                                                |
| `npm run check`                                            | Prettier, ESLint, typecheck of every workspace, docs links                                                                                                                                                                                             |
| `npm test`                                                 | Shared and database tests (no network, no Docker, in-memory PGlite)                                                                                                                                                                                    |
| `npm run verify`                                           | check, tests, experiment tests, deployment tests, production build                                                                                                                                                                                     |
| `npm run db:migrate` / `db:reset` / `db:seed` / `db:adopt` | Local PGlite `.local/<name>` only. `reset` deletes only a PGlite directory with Keo's marker file beside it; an older unmarked database needs `db:adopt` first. Refuses a hosted `DATABASE_URL`, traversal, nesting, symlinks and any other path (D40) |

`.env.example` lists variable names with safe values. Nothing needs a secret to install, migrate, seed, test or build.

## Shared business rules (`packages/shared/src`)

| Module                    | Rule                                                                                                                                                                                                                                                                                        |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `money.ts`                | bigint base units, i128 bounds, exact decimal parse and print, `numeric(39,0)` transport, asset identity includes the contract; KEOTEST never labelled USDC                                                                                                                                 |
| `currency.ts`             | NGN, GBP, USD, EUR entry and display; strict amount parsing (`parseMinor`, `parseMoneyInput`: `1,50` is refused); labelled demo rates (D12) with 6-decimal scale (daily rates are in `rates.ts`, D73); required amounts round up, contributions half up (D08); entry and rate snapshot kept |
| `accounting.ts`           | E3 classification extracted (parity-tested), statuses per type, counts kept distinct, guided-payment bounds (K09), collected, released and held kept apart                                                                                                                                  |
| `release.ts`              | D04 release decision, goals never involved                                                                                                                                                                                                                                                  |
| `lifecycle.ts`            | Collection states, transitions, D34 revocation, D32 self-collection, immutability, release history as separate records                                                                                                                                                                      |
| `receiving.ts`            | D33 decision over supplied evidence; unknown without it                                                                                                                                                                                                                                     |
| `transactions.ts`         | D25 and D35 state machine: uncertain is reconciled by hash, never replaced early, success clears the active error and keeps history                                                                                                                                                         |
| `grants.ts`               | Treasury reservation arithmetic                                                                                                                                                                                                                                                             |
| `terms.ts` (server)       | D24 v1 canonical terms, hash, commitment check, offer validation. Golden vectors from the Prompt 11 Testnet offers                                                                                                                                                                          |
| `invitations.ts` (server) | 32-byte tokens, stored as SHA-256, expiring, single use                                                                                                                                                                                                                                     |
| `access.ts`               | Role from server-side facts; `projectCollection` gives each role only its data                                                                                                                                                                                                              |
| `contributors.ts`         | Contributed, completed, joined and expected as separate facts, and the one progress share (D78). Reads the accounting, changes nothing in it                                                                                                                                                |
| `summary.ts`              | WhatsApp text; Minimum and Flexible carry no individual amounts or names, and no total while one person has paid (D70)                                                                                                                                                                      |
| `fixtures.ts`             | Synthetic wedding scenario; every figure is computed from its rows                                                                                                                                                                                                                          |

## Database (`packages/db`)

Plain PostgreSQL SQL in `migrations/`, applied in order with a checksum table (editing an applied migration is refused). The same files run on PGlite and, later, Supabase. Money is `base_units` (`numeric(39,0)` limited to the i128 range); hashes, network and currency are domains with checks.

Migrations: `0001` core, `0002` transactions and grants, `0003` terms v2 (the database re-derives and checks every committed field of a new snapshot; version 1 becomes read-only), `0004` integrity (non-demo treasury uniqueness, transaction request context and immutability, monotonic indexer cursor). The two applied migrations were not edited.

Tables: users, wallets, passkey credentials (public references only), auth sessions (interface only), assets, factories, rate snapshots (append-only), collections, terms snapshots (append-only, database re-hashes the canonical text), members (atomic numbers), invitations (token hash), recipient acceptances, chain events, indexer cursors, reconciliation runs, audit log (append-only), transaction requests and their event history, treasury accounts and grants, demo sessions.

Database-enforced rules: terms and recipient frozen after the draft stage (recipient bindable once while invited), `active` and `abandoned` terminal, one pot per network, unique chain event per network, synthetic events carry no transaction hash and real ones always do, a confirmed transaction never has an active error, one live grant per wallet, row-level security on every table with no policies.

## Trust boundaries

Implemented: server-only modules (`server-only`), deny-by-default RLS, role derived from stored facts, role projections, session-scoped demo data, hashed invitations and sessions, no secrets in the repo, health endpoint without paths or hosts.

Awaiting integration: real authentication (the repositories take a `userId` that must come from a verified session; there is no login and no bypass), Supabase policies, a hosted database driver, the indexer, the sponsor and grant endpoints, receiving-capability reads, the signed-envelope worker. The signed envelope is stored only while an identical retry may be needed and is cleared when a request is final; encrypting it at rest belongs to the sponsor milestone.

## Pending and risks

- `experiments/e4` still holds sponsor requests in memory. It must not carry product traffic; the durable store is `transaction_requests`.
- Terms v1 collections frozen before Prompt 12A (none outside local development data) stay verifiable and are never rewritten; new collections use v2 (D39). The indexer, sponsor and grant workers must call `commitEventPage` with `expectedPrevious` and `createRequest` with the full context (D40); neither exists yet.
- The indexer adapter must pass `requestedCursor` (the cursor it sent to `getEvents`) to `commitEventPage`, and use `backfillEvents` for older ranges; the database cannot verify opaque cursor order (D41).
- A `commitEventPage` conflict means "reload the stored checkpoint and re-read"; position inside one ledger is trusted to the single worker holding the current checkpoint, because RPC cursors are opaque.
- Local database directories made before Prompt 12A have no marker: `db:reset` refuses them until `db:adopt`.
- Hosted Postgres behaviour is untested; PGlite is real PostgreSQL compiled to WebAssembly, but locking and RLS roles differ from Supabase.
- The factory's wasm hash in `demo.ts` is the pinned pot hash from `contracts/release.sha256`; the seed's pot and events are synthetic and are never evidence.

- Prompt 13C (D44): the organizer screens keep drafts in browser `localStorage`, not in the database. No server write path or migration was added; the database helpers remain unused by the UI until authentication exists.

## Prompt 13 handoff

Build the UI and design system on the existing shell: mobile-first screens for create, invite, accept, join, contribute, dashboard, release and receipts, using `packages/shared` outputs (`projectCollection`, `whatsappSummary`, `viewInCurrency`) and the seeded synthetic session. No authentication, sponsor, indexer or chain calls yet: labelled demo state only.
