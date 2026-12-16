# Architecture

Status: **confirmed at gate 1 (16 Dec 2026)** for the hackathon MVP. Nothing below is built as a product yet. "Validated" means a feasibility experiment passed within its tested boundary ([experiments.md](experiments.md)); it does not mean the product requirement is done ([requirements.md](requirements.md)). Decisions: D15 to D27 in [decisions.md](decisions.md).

## Components and trust boundaries

| Component                                                                  | Responsibility                                                                                            | Trust boundary                                                          | Basis                      |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | -------------------------- |
| Web app (`apps/web`, Next.js, mobile-first)                                | Screens, drafts, invitations, acceptance, guided payments, display estimates, summaries, pot verification | Untrusted client; server routes validate every input                    | Proposed                   |
| Passkey wallet (smart-account-kit 0.11.1, OZ stellar-accounts v0.8.0, D17) | Seedless smart account per user; passkey signs on the device                                              | Keys never leave the device; Keo cannot sign for users                  | Validated (E4)             |
| Fee sponsor (server route, D18)                                            | Builds, simulates, fee-checks, signs and submits allowlisted host functions only                          | Server secret `SPONSOR_SECRET`; can pay fees, cannot move user funds    | Validated (E5)             |
| Treasury grants (server route, D19)                                        | One-tap test funds from a treasury, with durable reservations                                             | Separate server secret `TREASURY_SECRET`; never shared with the sponsor | Validated technically (E6) |
| Factory contract (`contracts/factory`, Soroban SDK 30)                     | Pinned pot wasm hash, token allowlist, recipient acceptance, pot creation, registry of genuine pots       | Immutable after deployment: no admin, setter or upgrade                 | Designed here (D22)        |
| Pot contract (`contracts/pot`)                                             | Holds contributions; the only exit is `release` to the fixed recipient under D04                          | Immutable; no destination parameter anywhere                            | Validated (E7, D20)        |
| Settlement token                                                           | Circle testnet USDC (hosted) or a session `KEOTEST` asset (fresh clone, seeded sessions); 7 decimals      | External contract; allowlisted by contract ID per network               | Validated (E1, E6)         |
| Indexer (`apps/indexer`, Node worker)                                      | Reads token, factory and pot events; writes payments and releases; persistent cursors                     | Read-only on chain; writes only derived data                            | Validated (E2, E3)         |
| Database (Postgres: Supabase hosted, PGlite file for fresh clones, D26)    | Users, collections, acceptances, members, events, payments, releases, cursors, grants, demo sessions      | Server-only access; never the source of truth for money                 | Proposed                   |
| Shared logic (`packages/shared`)                                           | Integer money, rounding, terms canonicalization and hashing, classification, statuses, summaries          | Pure functions, unit-tested                                             | Proposed                   |

```mermaid
flowchart LR
  Phone["Phone: web app + passkey wallet"] -->|"{func, auth}"| Sponsor["Fee sponsor (allowlist)"]
  Phone -->|drafts, invites, joins| API["Server routes"]
  API --> DB[("Postgres")]
  Treasury["Treasury grants"] -->|test funds| Phone
  Sponsor -->|submit| Chain
  subgraph Chain["Stellar testnet"]
    Factory["Factory (pinned wasm, token allowlist, registry)"] -->|deploys| Pot["Pot"]
    Token["Settlement token"] -->|transfer to W address| Pot
  end
  Pot -->|release: recipient only| Recipient["Recipient account"]
  Chain -.->|events| Indexer["Indexer"] --> DB
```

### Sources of truth

| Fact                                                                  | Authoritative source                                                       |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Pot balance, released total, payout count, recipient, token, deadline | Chain (token balance, pot state)                                           |
| Pot is genuine                                                        | Configured factory ID, `factory.is_pot(pot)` and the pot's executable hash |
| Terms (type, amounts, expected members, goal, title)                  | Off-chain terms document in Postgres, committed on-chain by `terms_hash`   |
| Member numbers and display names                                      | Postgres (off-chain, never on-chain)                                       |
| Payment attribution                                                   | Token `transfer` events, classified by D16, stored keyed by RPC event id   |
| Display currency values                                               | Labelled fixed demo rate (D12); never used on-chain                        |

## Contracts (production MVP, K07)

Both contracts follow the E7 shape (D20) and add the factory (D22). Rust, checked arithmetic, no `mock_all_auths` on tested paths.

**Factory.** Constructed once with `pot_wasm_hash` (32 bytes) and `allowed_tokens` (token contract IDs for that network). Both are immutable: no admin, setter, upgrade or pause. A different hash or token list means a new factory, published with a new ID.

- `accept(recipient, offer)`: `recipient.require_auth()`; stores `sha256(offer)` as an acceptance with a TTL, where `offer` = organizer, recipient, token, deadline, `terms_hash`, salt. One root call signed by the recipient only, the same shape as the E4 passkey payment.
- `create(organizer, recipient, token, deadline, terms_hash, salt)`: `organizer.require_auth()`; token in `allowed_tokens`; a stored acceptance for exactly these arguments exists and is consumed; deploys the pinned wasm at a deterministic address (factory plus salt); records `pot → (organizer, recipient, token, created ledger)` in persistent storage; emits `created`. Refuses a reused salt.
- `is_pot(address) -> bool`, `pot_wasm_hash()`, `allowed_tokens()`: views for verification.

**Pot.** Constructor arguments as E7 (organizer, recipient, token, deadline, `terms_hash`) plus `factory`; the constructor calls `factory.require_auth()`, so only a deployment made by the factory itself can construct a pot that names it. Recipient consent is checked by the factory, not repeated in the pot. `release(caller)` keeps D04 exactly: ledger timestamp `< deadline` and `payouts == 0` means organizer only; from `deadline` or after the first positive payout, anyone; a zero balance returns 0 and changes nothing; a failed transfer reverts everything. It emits `released(amount, caller, payouts)`. Foreign assets are ignored (K26 deferred, D27).

**Terms hash (D24).** `terms_hash = sha256(canonical JSON)` of a versioned document: `{v: 1, network, factory, token, type, amount_base, entered_amount, entered_currency, demo_rate, expected_members, goal_base, deadline, title, salt}`. Canonical form: keys sorted, no whitespace, integers as decimal strings, UTF-8 NFC strings. A random 32-byte salt stops dictionary guessing of the title. No member names, phone numbers or emails are included. The app recomputes the hash from the stored document before showing terms and refuses a mismatch.

**Storage lifetime.** Pot config, state and factory registry entries are persistent or instance storage with TTL extended on creation and on each release (threshold about 30 days, extend to about 180). Archived entries can be restored by anyone; clients detect `EntryArchived` and restore before calling. The hackathon window is far shorter than the TTL.

### Guarantees by layer

| Rule                                                               | Contract guarantee                                  | App protection                                                      | Cannot be prevented                              |
| ------------------------------------------------------------------ | --------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------ |
| Money leaves only to the accepted recipient                        | Yes: no destination parameter, no withdraw or admin |                                                                     |                                                  |
| Recipient, token, deadline and `terms_hash` fixed after activation | Yes: constructor only, immutable code               | Terms document recomputed against `terms_hash`                      |                                                  |
| Only approved code and assets                                      | Yes: factory pins wasm hash and token allowlist     | App trusts only the configured factory ID                           |                                                  |
| Recipient authorized these exact terms                             | Yes, if `factory.accept` is signed on-chain (D23)   | Check code confirmed by organizer; fallback acceptance record (D23) | Recipient's account is not a verified identity   |
| Who may release, when                                              | Yes (D04)                                           | Buttons follow the same rule                                        |                                                  |
| Counterfeit pots                                                   | Factory registry and executable hash are checkable  | App verifies before showing, guiding a payment or sponsoring        | Payments sent outside Keo to an unknown contract |
| Fixed amount or minimum                                            |                                                     | Guided payment refuses other amounts                                | Direct transfers of any amount                   |
| Statuses, counts, goal progress                                    |                                                     | Derived from indexed events                                         |                                                  |
| Display currency                                                   |                                                     | Labelled estimate only                                              | No fiat settlement or cash-out                   |
| Payer identity                                                     |                                                     | A member number attributes to an address, shown as such             | Anyone can pay any W address                     |

### Contract acceptance tests (K07, K14, K25)

Each runs in `cargo test` with explicit authorization entries; the starred ones also run once on testnet with hashes recorded.

1. Unauthorized creation: `create` without the organizer's auth fails; without a matching recipient acceptance fails.*
2. Altered terms: acceptance for deadline, token, `terms_hash`, organizer or salt X cannot create a pot with Y.*
3. Unapproved code or asset: the factory deploys only its pinned hash; a token outside the allowlist is refused.
4. Counterfeit pot: a pot deployed directly (same wasm, not via the factory) is `is_pot == false`; one with other code fails the executable-hash check in the app's verifier test.
5. Missing authorization: stranger release before the deadline fails; naming the organizer without its signature fails.*
6. Payout redirection: no entry point accepts a destination; release always credits the stored recipient (balance assertions).
7. Repeated releases: a second release with no new funds returns 0; a late payment is then releasable by anyone; a zero-balance release unlocks nothing; exact deadline boundary (`deadline - 1` refused, `deadline` allowed).*
8. Failed transfer: a frozen or trustline-less recipient reverts the release with state and balance unchanged; a retry succeeds.
9. Acceptance replay: a consumed acceptance cannot create a second pot; a reused salt is refused.
10. Constructor: cannot be called again; cannot be called except through the factory.

## Recipient acceptance and activation (K06, K25, D23)

1. Organizer creates a draft (terms document, salt, `terms_hash`) and invites the recipient by link.
2. Recipient signs in with a passkey on their own device, reads the terms, and accepts. Primary: the recipient's smart account signs `factory.accept(offer)` on-chain (sponsored). The app shows a 6-digit check code derived from the acceptance.
3. Organizer confirms the check code with the recipient out of band, then signs `factory.create` (sponsored). Only then does a payment address exist.
4. The collection is active; the indexer sees `created`; the link is shareable.

The primary path is passkey on-chain authorization of a root call, the shape proven by E4, but not yet run against a factory. It must be shown on testnet with a real passkey by 20 Dec. If it fails, the fallback (D23) is app-level acceptance: the recipient's passkey signs a WebAuthn assertion over `terms_hash`; the server verifies and stores it; the factory then runs in a mode without on-chain acceptance; the app refuses to show, guide payments to or sponsor any pot without a verified acceptance record. Fallback trust assumptions: the Keo server is honest and uncompromised; an organizer calling the factory directly could create a pot naming any address, which Keo will not list or sponsor, but whose W addresses could be shared outside Keo. Funds in such a pot still go only to the address it names. The fallback is disclosed and never called co-signing. Ed25519 co-signing in one transaction (E7) is evidence only and is not a product path.

## Collection lifecycle

`draft → invited → accepted → active → (deadline passed) → released → (late funds) → released`. Draft to accepted live in Postgres; `active` starts at the factory `created` event. From `active`, balances, released totals and payout counts are read from chain and indexed events, not stored as editable fields. A draft may be abandoned; an active collection cannot be edited or deleted.

## Data model (minimum)

Amounts are `numeric(39,0)` base units in Postgres and `bigint` in TypeScript; never floats.

| Table                   | Key fields                                                                                                                                         |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`                 | id, display_name, wallet_address (C), passkey credential id and public key                                                                         |
| `collections`           | id, organizer_id, recipient_id, status, terms_json, terms_hash, salt, network, factory_id, token_id, pot_address, created_tx                       |
| `recipient_acceptances` | collection_id, recipient_id, terms_hash, method (`onchain` or `app`), accept_tx or assertion, check_code_hash, confirmed_at                        |
| `members`               | collection_id, member_number (u64, join order), user_id, display_name; unique (collection_id, member_number) and (collection_id, user_id)          |
| `chain_events`          | event_id (RPC id, primary key), ledger, tx_hash, contract_id, kind, raw                                                                            |
| `payments`              | event_id (primary key), collection_id, member_number, from_address, amount_base, class (`member`, `unknown_member`, `unassigned`, `foreign_asset`) |
| `releases`              | event_id (primary key), collection_id, amount_base, caller, payouts, tx_hash                                                                       |
| `cursors`               | stream (primary key), cursor, last_ledger, updated_at                                                                                              |
| `grants`                | id, wallet (unique), ip_hash, amount_base, state (`reserved`, `submitted`, `confirmed`, `failed`, `uncertain`), tx_hash, tx_xdr, max_time          |
| `demo_sessions`         | id, collection_id, created_at, expires_at (D10)                                                                                                    |

## Event processing and reconciliation (K10, K11, K18)

- Streams: one per allowlisted token (`transfer` with `to` in the set of active pots, D15), one for the factory (`created`), one for pots (`released`). Polled every 5 seconds; a client may also trigger a sync after a guided payment so matching stays within 30 seconds.
- Each page is written in one database transaction: `chain_events` and derived rows inserted with `ON CONFLICT (event_id) DO NOTHING`, then the cursor advanced. A crash replays from the last committed cursor without double counting (E3).
- Classification follows D16. Payment count and contributor count are separate; a member's payments accumulate. Overpayment, partial and below-minimum are derived statuses, never rejections.
- Retention: testnet RPC keeps about 7 days (E3). If a cursor falls outside the window, the indexer stops that stream, flags the collection, and reconciles balances; events lost from the window are reported as an unattributed gap, never invented.
- Reconciliation per pot: `sum(settlement-asset payments) − sum(releases) = token.balance(pot)`. A mismatch is flagged to the organizer view and logged; it is not auto-corrected.

## Money and rounding (D08)

Settlement amounts are exact integers in the token's confirmed decimals (7). Local amounts are entered and preserved as entered. Conversion uses the labelled demo rate with integer arithmetic: required amounts round up to the next base unit; contribution estimates round half-up; display rounds to 2 decimals for the asset and whole naira. The settlement amount the user signs is shown exactly before confirmation.

## Sponsor, treasury and grants

- Sponsor allowlist (D18, updated by D22): `transfer` of an allowlisted token from a smart account to a pot where `factory.is_pot` is true; `factory.accept`; `factory.create`; `pot.release`; approved wallet deployments. Per-account and daily caps; no source-account credentials; never signs a client-built envelope.
- Treasury grants (D19, D25): a grant first inserts a `grants` row (unique wallet) and checks daily caps and the floor inside one transaction, with pending grants counted against the balance. The server builds the transfer with a short `max_time`, stores its hash and XDR (`submitted`), then submits. On timeout the row becomes `uncertain`; it is resolved only by `getTransaction(hash)`, and marked `failed` (retry allowed) only after `max_time` has passed and the hash is still not found. A timeout alone never permits a second grant.
- Secrets live only in server environment variables; `.env.example` lists names without values.
- Funds (16 Dec): treasury 18.2975 USDC, below the 20 USDC floor, so the default policy grants nothing today. Seeded members need balances beyond the 5 USDC grant (Assad pays 6.25). Funding plan and amounts: [hackathon.md](hackathon.md).

## Judge experience (O3, K04, K19, D10, D26)

- **Hosted (D26, pending approval):** live HTTPS link and passkey sign-up. "Create your own" uses Circle testnet USDC from a grant, with a second browser as recipient. The isolated pre-seeded wedding sessions (D10) are prepared in a pool in a hosted, labelled `KEOTEST` asset, because each wedding seed needs 33.75 units. One canonical wedding run in Circle USDC is recorded as evidence. Web app and indexer run as one long-lived Node service; the host is chosen at the hosting milestone.
- **Fresh clone:** `npm ci && npm run demo`, Node 22.12, no Docker, no maintainer credentials. The script creates Friendbot-funded sponsor, issuer and seed accounts, issues `KEOTEST`, builds and deploys the factory with that session's allowlist, seeds the wedding scenario, starts the web app and indexer on localhost with a local PGlite database, and prints the factory, pot and transaction IDs.
- Every contract ID and hash in the README comes from our own runs (O7).
