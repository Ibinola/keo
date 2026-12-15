# Architecture

Status: **proposed**. Nothing below is built. Items marked verified are confirmed from official documentation only, not tested by us; they remain unvalidated until the listed experiment passes ([experiments.md](experiments.md)).

## Components

| Component                                                             | Responsibility                                                                         | Status                                                        |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Web app (`apps/web`, Next.js)                                         | Screens, drafts, invitations, guided-payment validation, display currencies, summaries | Proposed                                                      |
| Passkey wallet (smart-account-kit 0.11.1, OZ stellar-accounts v0.8.0) | Seedless smart accounts; keys stay on the device                                       | Validated on testnet (E4, virtual authenticator and Touch ID) |
| Fee sponsor (Keo endpoint, kit relayer protocol)                      | Pays network fees only, for policy-approved calls                                      | Validated on testnet (E5)                                     |
| Factory + pot contracts (`contracts/`, Rust, Soroban SDK 30)          | One pot per collection; only exit is a release to the recipient                        | Proposed, E1, E2, E7                                          |
| Settlement token (Stellar token contract)                             | Holds the pot balance; standard `transfer` to a member's address                       | Proposed, E1                                                  |
| Indexer (`apps/indexer`, Node)                                        | Reads transfer events, matches member numbers, writes payments                         | Proposed, E2, E3                                              |
| Database (Supabase Postgres)                                          | Users, collections, members, indexed payments, test-fund grants                        | Proposed                                                      |
| Shared logic (`packages/shared`)                                      | Money in integer base units, statuses, summaries                                       | Proposed                                                      |

```mermaid
flowchart LR
  Phone["Member phone: web app + passkey wallet"] -->|signed tx| Sponsor["Fee sponsor"]
  Sponsor -->|submit| Chain
  subgraph Chain["Stellar testnet"]
    Factory["Factory"] -->|deploys| Pot["Pot contract"]
    Token["Settlement token"] -->|transfer to member address| Pot
  end
  Pot -->|release: recipient only| Recipient["Recipient account"]
  Token -.->|transfer events| Indexer["Indexer"]
  Indexer -->|payments| DB[("Database")]
  DB --> Phone
  Phone -->|drafts, invites, joins| DB
```

## Settlement and integration

- Settlement asset: Circle testnet USDC on the hosted demo; a clearly labelled self-issued Keo test asset is a fresh-clone fallback and is never called USDC (D05). Asset code, issuer, network and decimals are recorded explicitly and fixed only after E1.
- Tested on testnet (E2, E3): a token `transfer` to a W address (pot contract ID plus member number) credits the pot without calling the pot's code, so the pot needs no deposit function. The event is emitted by the token contract; its `to` topic is the plain pot address and the member number is `to_muxed_id` in the event data. From the Bell guide, not yet tested by us: a contract function taking a plain `Address` rejects a W address, and a W address cannot be a storage key.
- A personal payment address is the pot contract ID plus a 64-bit member number (the member's join order).

## Responsibilities by layer

| Rule                                        | Contract (on-chain) | App                                  | Informational           |
| ------------------------------------------- | ------------------- | ------------------------------------ | ----------------------- |
| Money leaves only to the accepted recipient | Yes                 |                                      |                         |
| Terms and recipient fixed after activation  | Yes                 |                                      |                         |
| Who may release                             | Yes                 |                                      |                         |
| Fixed amount or minimum                     |                     | Guided payment refuses other amounts | Terms readable on-chain |
| Direct transfers of any amount              | Cannot be blocked   | Classified after arrival             |                         |
| Statuses, counts, goal progress             |                     | Derived from indexed events          | Yes                     |
| Display currency                            |                     |                                      | Estimate only           |

## Release rules

- Before the deadline and before the first successful positive payout: only the organizer may release.
- After the deadline: anyone may release.
- After the first successful positive payout: anyone may release again, for late-arriving funds.
- A zero-balance release succeeds with no effect and unlocks nothing.
- Every release sends the token balance only to the immutable recipient. No function takes a destination.

## Recipient confirmation and payout restriction

Draft and invitation live in the database. The recipient accepts on their own device; the organizer confirms a check code; only then does the factory deploy the pot with the recipient's account as its fixed recipient. Before deployment the restriction is application-level; after deployment it is enforced by the contract (E7). Co-signing by the recipient at deployment is optional (K25).

## Event indexing and reconciliation

Payments are keyed by the RPC event id (ledger TOID plus event index, equivalent to transaction hash plus event index), so replays are harmless (E3). The indexer queries `getEvents` for the token contract with a `to` topic equal to the pot, pages with the cursor, and treats only a `u64` `to_muxed_id` as a member number. The indexer stores events as read and keeps a cursor, because public RPC retains limited history. Per-member balances and statuses are derived. The on-chain token balance is authoritative; reconciliation checks matched + unassigned payments - released = on-chain balance. Transfers without a known member number are shown as Unassigned.

## Passkeys and sponsorship

Validated by E4 and E5 (see [experiments.md](experiments.md), D17, D18). The web app uses smart-account-kit; each member's wallet is an OpenZeppelin smart account whose signer is their passkey, checked on-chain by the WebAuthn verifier. Keo's sponsor endpoint receives `{ func, auth }`, checks it against a fixed policy (settlement-token transfers from smart accounts to Keo pots, approved wallet deployments), then builds, simulates, fee-checks, signs and submits its own transaction. It never signs a client-built envelope and never accepts source-account authorization. The kit is unaudited, so the build stays on testnet.

## Test funding and judge isolation

- Hosted: a "Get test funds" grant from a project treasury, once per wallet with a daily limit. Fresh clone: the demo script creates accounts and funds them with the fallback asset, or uses a funded key the judge supplies locally. Judges never send us private keys.
- Judge isolation (D10): each judge session gets its own wallet and freshly seeded collection, with a reset mechanism, so one judge cannot consume, corrupt or release another's collection.
