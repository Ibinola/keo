# Keo

**Giving together.** Keo helps a group collect money for someone, and makes sure the money can only go to that person.

One person sets up a collection. The recipient accepts it before anyone pays. Everyone uses one link, payments are matched to members automatically, and a Stellar smart contract pays out only to the recipient who accepted. Keo runs on the **Stellar test network**: no real money moves.

**Who it is for:** Nigerian friends and family groups collecting for weddings, birthdays and burials, including members abroad. Later: alumni, religious, town and estate groups.

## How to run

You need Node.js 22.13 or later and npm. No account, key, environment file, Docker or database is needed.

```bash
npm ci
npm run demo
```

The command builds the app, starts it on your computer only and opens the **Start** page (it prints the address, normally <http://localhost:3000/start>). After `npm ci` it works without internet. It ignores any keys or `.env` files on your machine, creates a new database for each run and deletes only that one when you press Ctrl+C. To choose a port: `npm run demo -- --port 4567`.

| On the Start page                         | What you get                                                                                                                                                                                    |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Run your own collection**               | Hands-on and **simulated**. Create and customise a collection, accept as the recipient, pay in as a contributor, watch the balance and send the payout. Switch person or start over at any time |
| **Explore verified Testnet transactions** | Eight transactions **recorded** on Stellar Testnet in earlier tests, each linked to a public explorer                                                                                           |
| **About this demo**                       | What is real, what is simulated and what is not built                                                                                                                                           |

Optional checks that read the live test network (internet needed; no keys, nothing is sent):

```bash
npm run verify:deployment   # Keo's contracts and earlier transactions
npm run verify:replay       # the eight recorded transactions
```

## What is real

Everything in the app carries one of these labels. Simulated steps never show a transaction hash, and the recorded transactions were not made by your practice run.

| Part                                      | Label               | Detail                                                                                                                                      |
| ----------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Practice runs and example collections     | Simulated           | You play every person and the payments are made up. Kept in your browser. No transaction exists, so no hash is shown.                       |
| Naira, pound, dollar and euro figures     | Simulated           | Estimates at fixed example rates. Keo moves test USDC only.                                                                                 |
| Passkey accounts and saved drafts         | Works in this demo  | Working code. An account you create is stored in this copy’s own database.                                                                  |
| Factory and collection contracts          | Live on Testnet     | Deployed on Stellar Testnet. Read their current state with npm run verify:deployment.                                                       |
| Acceptance, opening, payment and payout   | Recorded on Testnet | Run with passkey wallets in earlier local builds. Check all eight again with npm run verify:replay. Your practice run does not create them. |
| Matching a payment to a member            | Recorded on Testnet | The member number is in the recorded transfer events. npm run demo turns off the indexer that reads them.                                   |
| WhatsApp progress summary                 | Not built           | The text generator is written and tested, but no screen uses it yet. Invitations can be shared.                                             |
| Bank transfers, naira payouts and Mainnet | Not built           | Not built. Everything uses test money with no value.                                                                                        |
| Recovering a lost passkey                 | Not built           | Not built. Losing the passkey means losing that test account.                                                                               |

**Known limitations**

- **Wallet costs on Testnet can change sharply.** For part of 22 December one new wallet was quoted at about 34 test XLM, far above Keo's 0.11 safety cap, and Keo refused. The network's storage limit was then raised and wallets work again: that evening the private beta created a passkey wallet from an iPhone for 0.046 test XLM ([transaction](https://stellar.expert/explorer/testnet/tx/d3626ee3b51a32f0ffdfa825da5c720e312d5694e7cef1d1daa0ab2cc22c815c)). If the price rises again, Keo refuses rather than overpays; this copy explains why before asking for a passkey ([D64, D65](docs/decisions.md)).
- The contract enforces **who** is paid and **when** a payout may be sent. How much each member should pay is an app rule: the contract cannot refuse a transfer of another size.
- Accepting proves that a wallet agreed to the terms, not who holds it.
- Payments on Stellar are public. Keo keeps names off the network but does not promise anonymity.
- Test networks are reset from time to time. After the next Testnet reset, the explorer links stop working; only the saved copy can then be checked (`npm run verify:replay -- --offline`), which cannot prove that the network once included it.
- The hosted beta at `https://beta.givewithkeo.com` needs an invitation. It can create wallets, but does not hand out test USDC yet, and a full collection has not been run on it. Please use `npm run demo`.
- The contracts have had an internal review only, not a professional audit ([assurance](docs/assurance.md)).

## Evidence on Stellar Testnet

| Contract             | ID                                                                                                                                                                      | Wasm SHA-256                                                       |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Factory              | [`CBQJTPETDOARXJJMPGR6WLHH4FYO5ASCUCUZ3QKH23CTW4U4JOWWMTZ4`](https://stellar.expert/explorer/testnet/contract/CBQJTPETDOARXJJMPGR6WLHH4FYO5ASCUCUZ3QKH23CTW4U4JOWWMTZ4) | `e818826658460d01826377ccd4754ceae3d140465dc21201a141354f9eb8d5a5` |
| Collections ("pots") | Created only by the factory; the three below                                                                                                                            | `3d54961efd9312e25e32bb7ac60a503a06eb3ce129b0a4badc6b2bd329b48200` |
| Test USDC (Circle)   | [`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`](https://stellar.expert/explorer/testnet/contract/CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA) | Not ours                                                           |

| What happened                                                     | Collection                                                                                                                   | Transaction                                                                                                                    | Ledger  |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------- |
| Recipient accepts the terms                                       | [`CB2S75MR…SSLC`](https://stellar.expert/explorer/testnet/contract/CB2S75MRBJPS2LHGR4XYFCA2FAXKYWHUTRNVCJKZ3YEXMSXUSR57SSLC) | [`9f700f2e…3070`](https://stellar.expert/explorer/testnet/tx/9f700f2eaf9015cd58d63987d4e26a3292005a5b186674f2dbbb2533c45c3070) | 6373682 |
| Organizer opens the collection                                    | [`CB2S75MR…SSLC`](https://stellar.expert/explorer/testnet/contract/CB2S75MRBJPS2LHGR4XYFCA2FAXKYWHUTRNVCJKZ3YEXMSXUSR57SSLC) | [`ff070f76…c06d`](https://stellar.expert/explorer/testnet/tx/ff070f76c3bfbdee8910aed5b5f264d3d00cb7c5c13e34b2514d09c4a2c3c06d) | 6373735 |
| A member pays 1.00 test USDC                                      | [`CB2S75MR…SSLC`](https://stellar.expert/explorer/testnet/contract/CB2S75MRBJPS2LHGR4XYFCA2FAXKYWHUTRNVCJKZ3YEXMSXUSR57SSLC) | [`9d8be43f…34e7`](https://stellar.expert/explorer/testnet/tx/9d8be43f0ea7bbbc397136ac4df6227c7112698b1edcd89f865e4fba095934e7) | 6376271 |
| Organizer pays out before closing                                 | [`CB2S75MR…SSLC`](https://stellar.expert/explorer/testnet/contract/CB2S75MRBJPS2LHGR4XYFCA2FAXKYWHUTRNVCJKZ3YEXMSXUSR57SSLC) | [`b72fbe85…f98b`](https://stellar.expert/explorer/testnet/tx/b72fbe85885efe5d5db7989e1751db4f90cf8a6143752391f156cdb07922f98b) | 6376339 |
| A second collection receives 1.00                                 | [`CA5TTNYI…UA3F`](https://stellar.expert/explorer/testnet/contract/CA5TTNYIQRQNIKYK4LEEJC3DEN3JFNY6J3KNEAAE5VIRHDE7N7QXUA3F) | [`8e9aaf23…a466`](https://stellar.expert/explorer/testnet/tx/8e9aaf231e98fec127855c328a181e3ef7e1c9f72888861fec2512d9f959a466) | 6347068 |
| The recipient triggers the payout after closing                   | [`CA5TTNYI…UA3F`](https://stellar.expert/explorer/testnet/contract/CA5TTNYIQRQNIKYK4LEEJC3DEN3JFNY6J3KNEAAE5VIRHDE7N7QXUA3F) | [`bc771e97…57e4`](https://stellar.expert/explorer/testnet/tx/bc771e97954f5d0664e0cbaff6379d8608160890c6a7b90288285dd2973357e4) | 6383075 |
| Money arrives after an earlier payout                             | [`CBKMQIDT…DN6P`](https://stellar.expert/explorer/testnet/contract/CBKMQIDTNP5XB2QAHEDDNV5OKUADT6Z2V3BSXSDHVCQN7TJ7FUH7DN6P) | [`9cc0ece1…8826`](https://stellar.expert/explorer/testnet/tx/9cc0ece1932e93c747f8f9920f0c541e1955e37db79234ec7fd3a0b852cd8826) | 6373406 |
| A contributor triggers the payout; it still goes to the recipient | [`CBKMQIDT…DN6P`](https://stellar.expert/explorer/testnet/contract/CBKMQIDTNP5XB2QAHEDDNV5OKUADT6Z2V3BSXSDHVCQN7TJ7FUH7DN6P) | [`f8ca467f…872c`](https://stellar.expert/explorer/testnet/tx/f8ca467f448f586d23686d7a7127492fa60b5ae006c75862fe0d1802ed44872c) | 6373472 |

They were made with passkey wallets in local builds of Keo, 20 to 22 December 2026. Test notes: [docs/payout-tests.md](docs/payout-tests.md). Saved records and how they are checked: [evidence/replay](evidence/replay/README.md). Deployment, build and earlier transactions: [docs/deployment.md](docs/deployment.md).

## How it works

```mermaid
flowchart LR
  O["Organizer"] -->|"1. terms"| R["Recipient"]
  R -->|"2. accept"| F["Factory contract"]
  O -->|"3. open"| F
  F -->|creates| P["Collection contract"]
  M["Members"] -->|"4. pay a personal address"| P
  P -->|"5. pay out: recipient only"| R
  P -.->|events| I["Indexer"] --> A["Keo app: who paid, totals"]
```

- **Recipient first.** The factory opens a collection only if the recipient's wallet approved exactly the same terms. Recipient, asset and closing date are then fixed.
- **Personal payment addresses.** Each member pays an address that carries their member number (a multiplexed contract address), so one contract can tell payments apart without a deposit function.
- **No destination to choose.** `release` has no recipient or amount parameter. Before closing, only the organizer can send the first payout; after closing, or after that first payout, anyone can trigger one, and the money still only goes to the recipient. An absent organizer cannot trap it.
- **Passkeys instead of seed phrases.** Members approve with fingerprint, face or device PIN, and Keo pays the network fee within fixed caps.

**Why Stellar:** one contract can give every member a separate payment address, passkeys can control a wallet, someone else can pay the fee, and test USDC already exists there. Each was tried in an experiment before the design relied on it ([docs/experiments.md](docs/experiments.md)).

```text
apps/web        Next.js app: screens, server routes, passkeys, fee sponsor, indexer (runs in the server)
contracts/      Factory and collection contracts in Rust (Soroban), with tests
packages/shared Money, accounting, terms and payout rules used by every part
packages/db     PostgreSQL migrations and queries (PGlite locally)
evidence/       The eight recorded transactions and their checker
experiments/    Feasibility experiments E1 to E7
scripts/        Demo command, repository checks
docs/           Architecture, decisions, requirements, deployment, progress
```

More: [architecture](docs/architecture.md), [decisions](docs/decisions.md), [requirements and status](docs/requirements.md), [progress](docs/progress.md).

## Development

```bash
npm run dev          # web app at http://localhost:3000 (keeps its data in .local/)
npm run check        # format, lint, typecheck, docs
npm test             # shared, database and web tests (in-memory PGlite)
npm run test:pg      # the same on PostgreSQL: set KEO_TEST_DATABASE_URL (throwaway databases)
npm run test:replay  # Codex's offline tests of the recorded evidence
npm run test:demo    # the judge journey through the real demo command (needs Google Chrome)
npm run build        # production build; needed before the next two
npm run test:e2e     # accounts and collections with a virtual passkey (needs Google Chrome)
npm run test:ui      # layout, contrast, keyboard and lost-connection checks (needs Google Chrome)
npm run verify       # check, test, experiment and deployment tests, build
npm run test:contracts   # needs Rust 1.100.1 and Stellar CLI 30.0.1; see contracts/factory/README.md
```

Database: `npm run db:migrate`, `db:seed`, and `db:reset` (deletes the marked development database). Use a separate `KEO_PGLITE_DIR` such as `.local/preview` for each server that runs at the same time.

### Running against Stellar Testnet (optional)

Not needed for the demo. All variables are described in [.env.example](.env.example).

Stellar Testnet steps in the app (optional): set `FEE_SPONSOR_SECRET`, `KEO_ENVELOPE_KEY` and, for test-USDC grants, `TEST_FUNDS_TREASURY_SECRET` in `apps/web/.env.local` (git-ignored; see [.env.example](.env.example)). Then a signed-in account can set up its passkey wallet on **Profile**, invite a recipient with a private link, have them accept with their passkey and read a six-digit check code to you, and open the collection with your own passkey. Every network step is a separate button and a fresh passkey approval of the exact terms; Keo's sponsor pays the fees. Without these variables network steps say they are not available. `KEO_E2E_TESTNET=1 npm run test:e2e` runs the whole journey on Testnet with a virtual passkey (it spends a little Testnet XLM).

Passkeys: open the app at `http://localhost:3000` (not `127.0.0.1`, which is a different site for passkeys) and choose **Sign in**, then **Create your Keo account**. Your device's own passkey prompt (fingerprint, face or device unlock) creates the account; Keo never receives biometric data. A passkey made here works only for this local app. In this test version a lost passkey cannot be recovered. Signing in never approves a payment, a collection or a payout. Without signing in, the demonstration still works and stores its made-up data only in your browser.

Contributions: on an active collection a member joins from its link (optional display name), presses **Check now** (the server verifies the pot against the accepted terms and reconciles indexed payments with the live balance), enters an amount within the type's rules, reviews the exact test USDC, member address and a labelled estimate, and approves with a passkey. Keo's sponsor pays the fee. A payment counts only once its own transfer event is indexed. The indexer runs inside the server every 5 s when the chain variables are set (`KEO_INDEXER=off` disables it; optional `STELLAR_RPC_URL`). `npm run probe:index` runs a read-only Testnet indexer check without keys.

Use **Check again** to recover an unfinished network operation. Viewing status alone never sends a transaction. If self-collection approval expires before the deadline, accept the original terms again and approve opening separately.

For live browser tests, export the test credentials in the test process. Leave the treasury unset to check disabled grants. With a treasury, set `KEO_E2E_GRANT=refused` for an underfunded account or `KEO_E2E_GRANT=confirmed` to send **5 test USDC** and verify a duplicate returns the same transaction. A network outage fails either test. `KEO_E2E_DATABASE_URL=postgres://…` runs the browser tests with the app on PostgreSQL (a throwaway database is created and dropped).

## AI assistance

Keo is built with AI tools under one maintainer's direction. **Claude Code** and **Codex** produced the code, tests, documents and interface. Codex also prepared the recorded transactions and their checker in `evidence/replay`. Automated tests use a virtual passkey and made-up data; they are not reported as real-device tests.

## Licence

[MIT](LICENSE).
