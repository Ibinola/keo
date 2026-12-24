# Architecture

Status: **confirmed at gate 1 (16 Dec 2026)** for the hackathon MVP. The factory and pot contracts (K07) are implemented, tested locally and deployed on Stellar Testnet ([deployment.md](deployment.md)); the app, passkey wallets, fee sponsor, indexer and database were built on top of them afterwards ([progress.md](progress.md)). Status columns below record the state at gate 1. "Validated" means a feasibility experiment passed within its tested boundary ([experiments.md](experiments.md)); it does not mean the product requirement is done ([requirements.md](requirements.md)). Decisions: D15 to D27 in [decisions.md](decisions.md).

## Components and trust boundaries

| Component                                                                  | Responsibility                                                                                            | Trust boundary                                                          | Basis                      |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | -------------------------- |
| Web app (`apps/web`, Next.js, mobile-first)                                | Screens, drafts, invitations, acceptance, guided payments, display estimates, summaries, pot verification | Untrusted client; server routes validate every input                    | Proposed                   |
| Passkey wallet (smart-account-kit 0.11.1, OZ stellar-accounts v0.8.0, D17) | Seedless smart account per user; passkey signs on the device                                              | Keys never leave the device; Keo cannot sign for users                  | Validated (E4)             |
| Fee sponsor (server route, D18)                                            | Builds, simulates, fee-checks, signs and submits allowlisted host functions only                          | Server secret `SPONSOR_SECRET`; can pay fees, cannot move user funds    | Validated (E5)             |
| Treasury grants (server route, D19)                                        | One-tap test funds from a treasury, with durable reservations                                             | Separate server secret `TREASURY_SECRET`; never shared with the sponsor | Validated technically (E6) |
| Factory contract (`contracts/factory`, Soroban SDK 30)                     | Pinned pot wasm hash, token allowlist, recipient acceptance, pot creation, registry of genuine pots       | Immutable after deployment: no admin, setter or upgrade                 | Built, local tests (D22)   |
| Pot contract (`contracts/pot`)                                             | Holds contributions; the only exit is `release` to the fixed recipient under D04                          | Immutable; no destination parameter anywhere                            | Built, local tests (D20)   |
| Settlement token                                                           | Circle testnet USDC (hosted) or a session `KEOTEST` asset (fresh clone, seeded sessions); 7 decimals      | External contract; allowlisted by contract ID per network               | Validated (E1, E6)         |
| Indexer (`apps/indexer`, Node worker)                                      | Reads token, factory and pot events; writes payments and releases; persistent cursors                     | Read-only on chain; writes only derived data                            | Validated (E2, E3)         |
| Database (Postgres: Render hosted, D55; PGlite file for fresh clones, D26) | Users, collections, acceptances, members, events, payments, releases, cursors, grants, demo sessions      | Server-only access; never the source of truth for money                 | Approved (D26); not built  |
| Shared logic (`packages/shared`)                                           | Integer money, rounding, terms canonicalization and hashing, classification, statuses, summaries          | Pure functions, unit-tested                                             | Implemented (Prompt 12)    |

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

| Fact                                                                  | Authoritative source                                                                                                           |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Pot balance, released total, payout count, recipient, token, deadline | Chain (token balance, pot state)                                                                                               |
| Pot is genuine                                                        | Configured factory ID: `is_pot`, matching `pot(pot)` record, wasm hash                                                         |
| Terms (type, amounts, expected members, goal, title)                  | Off-chain terms document in Postgres, committed on-chain by `terms_hash`                                                       |
| Display names and which person holds a member number                  | Postgres, off-chain (numbers are public in W addresses and events)                                                             |
| Payment attribution                                                   | Token `transfer` events, classified by D16, stored keyed by RPC event id                                                       |
| Display currency values                                               | Daily reference rate with date and source in real collections (D73), labelled demo rate in practice (D12); never used on-chain |

## Contracts (production MVP, K07)

Both contracts follow the E7 shape (D20) and add the factory (D22, D28). Rust, checked arithmetic, no `mock_all_auths` as authorization evidence. **Implemented in `contracts/`, tested locally and deployed on testnet (16 Dec, [deployment.md](deployment.md)).** Exact interfaces, errors, storage and verification rules: [factory README](../contracts/factory/README.md), [pot README](../contracts/pot/README.md).

**Factory.** Constructed once with `pot_wasm_hash` and `allowed_tokens` (1 to 8 token contract IDs for that network). Both are immutable: no admin, setter, upgrade or pause. A different hash or token list means a new factory, published with a new ID.

- `offer` = organizer, recipient, token, deadline, `terms_hash`, public deployment salt and `expires_at` (acceptance validity, at most 30 days). Both parties sign this same struct.
- `accept(offer)`: `offer.recipient.require_auth()`; validates; stores the acceptance under a domain-separated digest with its own TTL. One root call signed by the recipient only, the same shape as the E4 passkey payment. `revoke(offer)` removes an unused acceptance.
- `create(offer)`: `offer.organizer.require_auth()`; validates again (allowlisted token, unexpired offer, deadline, parties, unused address); consumes the matching acceptance; authorizes exactly the pot constructor and deploys the pinned wasm at an address derived from the factory, the organizer and the salt; registers the pot persistently; emits `created`. All or nothing.
- `is_pot`, `pot`, `is_accepted`, `offer_digest`, `pot_address`, `pot_wasm_hash`, `allowed_tokens`: views for verification. A predicted address means nothing until its pot is registered.

**Pot.** Constructor arguments: factory, organizer, recipient, token, deadline, `terms_hash`; the constructor calls `factory.require_auth()`, so only a deployment made by the factory itself can construct a pot that names it. Recipient consent is checked by the factory, not repeated in the pot. `release(caller)` keeps D04 exactly: ledger timestamp `< deadline` and `payouts == 0` means organizer only; from `deadline` or after the first positive payout, anyone; a zero balance returns 0 and changes nothing; a failed transfer reverts everything. It emits `released(recipient; caller, amount, total, payouts)`. Foreign assets are ignored (K26 deferred, D27).

**Terms hash (D24, version 1).** `terms_hash = sha256(UTF-8 bytes of the canonical JSON)` of the terms document `{v, network, factory, token, salt, type, amount_base, entered_amount, entered_currency, demo_rate, expected_members, goal_base, deadline, title, blinding}`. Canonical form: every key present; keys sorted by code point; no whitespace; `v` is the string `"1"`; integers as decimal strings without leading zeros; addresses as strkeys; byte values (`salt`, `blinding`) as 64-character lowercase hex; other strings NFC-normalized. `salt` is the public deployment salt also in the offer. `blinding` is 32 private random bytes, generated separately, never put on-chain, in events or in shared summaries; it stops dictionary guessing of the title and amounts. No member names, phone numbers or emails. Any field change means `v: "2"`. The app recomputes the hash from the stored document before showing terms and refuses a mismatch. Implementation and test vectors are in `packages/shared` (Prompt 12).

**Terms hash, version 2 (D39).** Same hash mechanics (SHA-256 of canonical JSON, 32 bytes, so the deployed `terms_hash` field and factory are unchanged). Keys: `amount_base, blinding, deadline, entered_currency, entered_decimals, entered_minor, expected_members, factory, goal_base, network, rate_captured_at, rate_decimals, rate_direction, rate_micro, rate_source, rounding, salt, settlement_decimals, title, token, type, v` (`v` is `"2"`). The organizer entry is stored in exact minor units; the rate is an integer scaled by 10^6 in a stated direction. New collections use v2; v1 is only verified. Version 1 collections already frozen are never rewritten.

**Storage lifetime.** Factory configuration and pot state are instance storage; the registry and acceptances are persistent. TTLs are extended on creation and on each release (threshold about 30 days, extend to about 180); an acceptance is kept 45 days, beyond its 30-day logical validity. Logical expiry (`expires_at`, `deadline`) is checked against the ledger timestamp and never depends on storage retention. Archived entries cannot be recreated, only restored (automatic restoration since protocol 23); a consumed acceptance is deleted, so restoration cannot revive it, and a restored registry record still blocks its address. The hackathon window is far shorter than the TTL.

### Guarantees by layer

| Rule                                                               | Contract guarantee                                  | App protection                                               | Cannot be prevented                              |
| ------------------------------------------------------------------ | --------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------ |
| Money leaves only to the accepted recipient                        | Yes: no destination parameter, no withdraw or admin |                                                              |                                                  |
| Recipient, token, deadline and `terms_hash` fixed after activation | Yes: constructor only, immutable code               | Terms document recomputed against `terms_hash`               |                                                  |
| Only approved code and assets                                      | Yes: factory pins wasm hash and token allowlist     | App trusts only the configured factory ID                    |                                                  |
| Recipient authorized these exact terms                             | Yes: `factory.create` consumes `factory.accept`     | Check code confirmed by organizer                            | Recipient's account is not a verified identity   |
| Who may release, when                                              | Yes (D04)                                           | Buttons follow the same rule                                 |                                                  |
| Counterfeit pots                                                   | Factory registry and executable hash are checkable  | App verifies before showing, guiding a payment or sponsoring | Payments sent outside Keo to an unknown contract |
| Fixed amount or minimum                                            |                                                     | Guided payment refuses other amounts                         | Direct transfers of any amount                   |
| Statuses, counts, goal progress                                    |                                                     | Derived from indexed events                                  |                                                  |
| Display currency                                                   |                                                     | Labelled estimate only                                       | No fiat settlement or cash-out                   |
| Payer identity                                                     |                                                     | A member number attributes to an address, shown as such      | Anyone can pay any W address                     |

### Contract acceptance tests (K07, K14, K25)

Each runs in `cargo test` against the built wasm with explicit authorization entries (all ten pass locally, 16 Dec; mapping in the [factory README](../contracts/factory/README.md#tests-26-srctestrs)); the starred ones also ran on testnet with ordinary accounts on 16 Dec, hashes in [deployment.md](deployment.md) (the exact deadline boundary of test 7 only locally).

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

The primary path is passkey on-chain authorization of a root call, the shape proven by E4, but not yet run against a factory. It must be shown on testnet with a real passkey by 20 Dec. If it fails, work stops for a maintainer decision. The factory has no mode that creates a pot without the recipient's on-chain acceptance, and none will be added without separate approval. The fallback considered at gate 1 (an app-level WebAuthn assertion over `terms_hash`, verified by the server) is weaker, was not approved, and would be disclosed and never called co-signing. Ed25519 co-signing in one transaction (E7) is evidence only and is not a product path.

## Accounts, passkeys and sessions (Prompt 14, D46, D47)

Four separate things, never inferred from one another:

| Layer                           | What proves it                                                                 | Where it lives                                                 | Status            |
| ------------------------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------- | ----------------- |
| WebAuthn authentication         | A verified passkey assertion for this RP ID and origin, with user verification | `passkey_credentials` (public key, counter), `auth_challenges` | Built (localhost) |
| Keo account identity            | An opaque account id with a random user handle; a session cookie points to it  | `users`, `auth_sessions` (hash of the token only)              | Built             |
| Stellar smart-account ownership | The passkey is a signer on the account's smart wallet (E4)                     | `wallets` (`pending`, no address, until deployed)              | Built (Testnet)   |
| Per-transaction authorization   | A fresh passkey signature over that transaction's auth entry                   | Never stored; asked for at the moment of each on-chain action  | Built (Testnet)   |

A session lets the server answer "which account is this?" and nothing more: it never approves a payment, a collection, a recipient acceptance or a payout. Every account-owned route reads the session on the server and derives the caller's roles (organizer, recipient, member number) from the collection rows; ids in a URL or body only select a record and are checked against those roles. Browser storage holds no session token or account data; the session cookie is HttpOnly.

## Collection lifecycle

Cancelling, duplicating, archiving and what closing means: [lifecycle.md](lifecycle.md).

`draft → invited → accepted → active → (deadline passed) → released → (late funds) → released`. Draft to invited live in Postgres; `accepted` is the factory `accepted` event; `active` starts at the factory `created` event, and only a registered pot that matches the draft is ever shown. From `active`, balances, released totals and payout counts are read from chain and indexed events, not stored as editable fields. A draft may be abandoned; an active collection cannot be edited or deleted.

## Data model (minimum)

Amounts are `numeric(39,0)` base units in Postgres and `bigint` in TypeScript; never floats.

| Table                   | Key fields                                                                                                                                            |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`                 | id, display_name, webauthn_user_handle (random, unique); passkeys in `passkey_credentials`, wallets in `wallets` (status, address once deployed)      |
| `collections`           | id, organizer_id, recipient_id, status, terms_json (incl. private blinding), terms_hash, salt, network, factory_id, token_id, pot_address, created_tx |
| `recipient_acceptances` | collection_id, recipient_id, offer_digest, accept_tx, expires_at, check_code_hash, confirmed_at                                                       |
| `members`               | collection_id, member_number (u64, join order), user_id, display_name; unique (collection_id, member_number) and (collection_id, user_id)             |
| `chain_events`          | event_id (RPC id, primary key), ledger, tx_hash, contract_id, kind, raw                                                                               |
| `payments`              | event_id (primary key), collection_id, member_number, from_address, amount_base, class (`member`, `unknown_member`, `unassigned`, `foreign_asset`)    |
| `releases`              | event_id (primary key), collection_id, amount_base, caller, payouts, tx_hash                                                                          |
| `cursors`               | stream (primary key), cursor, last_ledger, updated_at                                                                                                 |
| `grants`                | id, wallet (unique), ip_hash, amount_base, state (`reserved`, `submitted`, `confirmed`, `failed`, `uncertain`), tx_hash, tx_xdr, max_time             |
| `demo_sessions`         | id, collection_id, created_at, expires_at (D10)                                                                                                       |

## Event processing and reconciliation (K10, K11, K18)

- Streams: one per allowlisted token (`transfer` with `to` in the set of active pots, D15), one for the factory (`created`), one for pots (`released`). Polled every 5 seconds; a client may also trigger a sync after a guided payment so matching stays within 30 seconds.
- Each page is written in one database transaction: `chain_events` and derived rows inserted with `ON CONFLICT (event_id) DO NOTHING`, then the cursor advanced. A crash replays from the last committed cursor without double counting (E3).
- Classification follows D16. Payment count and contributor count are separate; a member's payments accumulate. Overpayment, partial and below-minimum are derived statuses, never rejections.
- Retention: testnet RPC keeps about 7 days (E3). If a cursor falls outside the window, the indexer stops that stream, flags the collection, and reconciles balances; events lost from the window are reported as an unattributed gap, never invented.
- Reconciliation per pot: `sum(settlement-asset payments) − sum(releases) = token.balance(pot)`. A mismatch is flagged to the organizer view and logged; it is not auto-corrected.

## Money and rounding (D08)

Settlement amounts are exact integers in the token's confirmed decimals (7). Local amounts are entered and preserved as entered. Conversion uses the daily reference rate (practice runs: the labelled demo rate) with integer arithmetic: required amounts round up to the next base unit; contribution estimates round half-up; display rounds to 2 decimals for the asset and whole naira. The settlement amount the user signs is shown exactly before confirmation.

### Daily reference rates

F16, D73. Code: `packages/shared/src/rates.ts` (reading and arithmetic), `packages/db/src/fx.ts` (storage), `apps/web/src/server/rates.ts` (when to ask), `draft-figures.ts` and `lock.ts` (drafts).

- **Asking.** One request to `open.er-api.com`, without a key or anything about Keo's users, when the provider's next update is due. A stored snapshot answers meanwhile. After a failure Keo waits 10 minutes (2 when nothing usable is stored), after "too many requests" 30, and after a repeated old answer an hour.
- **Cross rates.** Euro to naira is worked out inside one snapshot and rounded once, to the kobo. Required test USDC amounts are then rounded up to the next base unit.
- **Drafts.** `rateId` in the draft names the snapshot. A draft without one (made before daily rates, or a copy) or with one older than 48 hours gets new figures, a notice, and has to be confirmed again. What was typed never changes.
- **Maximum.** `convertEntries` in `lib/draft.ts` serves account drafts and practice. A result above one billion in its currency is refused with a reason for that entry, also for an entry the chosen type does not use, and the page checks again before it shows or applies one.
- **Lock.** Needs no provider. Error `RATE_REVIEW` means nothing was locked and the figures must be looked at again.
- **Estimates.** Worked out when a page or step is read, never stored. The payment review reuses an estimate the browser already has (`lib/estimate-cache.ts`); the server says how much of the 48 hours is left, and after that it is dropped and asked for again. Without a usable snapshot they say "Estimate unavailable" and everything else goes on.

## Sponsor, treasury and grants

- Sponsor allowlist (D18, updated by D22): `transfer` of an allowlisted token from a smart account to a pot where `factory.is_pot` is true; `factory.accept`; `factory.create`; `pot.release`; approved wallet deployments. Per-account and daily caps; no source-account credentials; never signs a client-built envelope.
- Treasury grants (D19, D25): a grant first inserts a `grants` row (unique wallet) and checks daily caps and the floor inside one transaction, with pending grants counted against the balance. The server builds the transfer with a short `max_time`, stores its hash and XDR (`submitted`), then submits. On timeout the row becomes `uncertain`; it is resolved only by `getTransaction(hash)`, and marked `failed` (retry allowed) only after `max_time` has passed and the hash is still not found. A timeout alone never permits a second grant.
- Secrets live only in server environment variables; `.env.example` lists names without values.
- Funds (16 Dec): treasury 18.2975 USDC, below the 20 USDC floor, so the default policy grants nothing today. Seeded members need balances beyond the 5 USDC grant (Assad pays 6.25). Funding plan and amounts: [hackathon.md](hackathon.md).

## Judge experience (O3, K04, K19, D10, D26)

- **Hosted (D26, approved 16 Dec):** live HTTPS link and passkey sign-up. "Create your own" uses Circle testnet USDC from a grant, with a second browser as recipient. The isolated pre-seeded wedding sessions (D10) are prepared in a pool in a hosted, labelled `KEOTEST` asset, because each wedding seed needs 33.75 units. One canonical wedding run in Circle USDC is recorded as evidence. Web app and indexer run as one long-lived Node service; the host is chosen at the hosting milestone.
- **Fresh clone (D66):** `npm ci && npm run demo`, Node 22.13, no Docker, no credentials, no network. It starts the production app on loopback with its own database and no keys. Judges run a simulated collection by hand and can inspect recorded transactions. The original plan, a script that funds its own Testnet accounts and issues `KEOTEST`, was not built.
- Each journey funds judges in the asset its pots settle in: "create your own" grants Circle testnet USDC; a seeded session is funded in that session's `KEOTEST`. Pots ignore other assets, so a mismatched grant would be stranded.
- Every contract ID and hash in the README comes from our own runs (O7).
