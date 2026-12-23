# Submission review (23 Dec 2026)

Internal, AI-assisted review by Claude Code of branch `submission-integration`. **It is not a professional security audit.** The contracts and the wallet kit are unaudited, and everything is Testnet only. Next reviewer: Codex. Official rules and checklists: [hackathon.md](hackathon.md). Status per requirement: [requirements.md](requirements.md).

## Integration

| Branch                              | Tip                  | In `submission-integration`                                       |
| ----------------------------------- | -------------------- | ----------------------------------------------------------------- |
| `main`                              | `3800bd2`            | Yes (ancestor). Lacks the redesign, beta, demo and lifecycle work |
| `beta-sponsorship`, `beta-grants`   | `3034b8c`, `f5f87f3` | Yes, through `staging`                                            |
| `staging` (the live beta)           | `7fd354a`            | Yes, merged in `8be36fa`, with all six usability changes          |
| `wallet-affordability` (PR 2)       | `01cc94c`            | Yes, through `submission`. PR 2 needs no separate merge           |
| `submission` (local only)           | `d20d94a`            | Yes, through `collection-lifecycle`                               |
| `collection-lifecycle` (local only) | `47736fd`            | Yes, the base of this branch                                      |

Conflicts were in the wallet card, its setup button, the wallet answer from the server and two documents. The result keeps the fee check and one-action-at-a-time lock from the lifecycle side, and the balance, refresh, progress text and lost-answer recovery from `staging`. No contract, fee cap, limit, permission or hosting setting changed. The main checkout's uncommitted redesign files are all in this history already.

## Problems found and fixed

All are covered by `apps/web/test/interrupted.test.ts` (D69). None could move money to the wrong place or count it twice.

| Severity | Problem                                                                                                                                                                                              | Fix                                                                                               |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| High     | After one failed acceptance (a fee above the cap, a network failure) the recipient could not accept that offer again until it expired: a database rule refused the retry. **The live beta has this** | Migration `0011` allows a retry once the earlier request provably failed                          |
| High     | After one failed revocation, a second one succeeded on Stellar but could not be recorded, so the collection stayed "pending". **The live beta has this**                                             | Same migration                                                                                    |
| Medium   | An approval or wallet setup that stopped before signing (a crash, a busy signer) stayed open with no transaction to wait for                                                                         | It is ended and undone; an approval still running is left alone, and nothing signed is undone     |
| Medium   | Stellar RPC calls had no time limit, so a silent server could hold the sponsor's lease, and every sponsored step, for minutes                                                                        | 15 s limit; a send that times out is settled by its hash. The wallet card waits 5 s for a balance |
| Medium   | Within seven days of the closing date, a recipient who had revoked could not accept again                                                                                                            | The new offer ends one second earlier, so it is a different offer                                 |
| Low      | A pot that kept failing verification added a database row every 5 seconds                                                                                                                            | One row per 10 minutes, and one for every change                                                  |
| Low      | `npm ci` reported a high advisory in `axios`, pinned by the Stellar SDK. Keo never loads it                                                                                                          | Overridden to a patched version; `npm audit` reports none                                         |
| Low      | The CI token had default permissions                                                                                                                                                                 | Read only                                                                                         |

## Security review

Read: authentication, API routes, chain services, indexer, leases, transaction state, grants, both contracts, the demo launcher, CI and hosting files. Only sampled: interface components, the other database modules and `experiments/`.

**Held up.** Single-use sign-in challenges with user verification and exact origins; session rotation and sign-out everywhere; origin, header and JSON checks on every change; "not found" for anything the account may not see. The server builds every transaction, no request carries a destination, and an approval is compared with the prepared call before the sponsor signs. Fees are simulated again and capped before signing. Signed envelopes are encrypted and stored before sending, and an unknown outcome is settled by hash, never signed again. Grants reserve under a row lock with a floor. Events are unique by id, and the cursor only moves by compare-and-set. `release` has no destination.

**Secrets.** secretlint and a pattern scan for Stellar seeds, private keys, tokens and database URLs covered the current files and every text blob in the history (1,268). The only match is the throwaway password of the CI database.

**Remaining risks, not fixed**

- A lost passkey cannot be recovered: the wallet and its test money are gone.
- The content security policy does not restrict scripts (`script-src`). React escapes what it shows and no HTML from users is rendered, but there is no second barrier.
- Beta invitation codes can be reused and forwarded, and the cookie holds the code. The invitation form has no attempt limit; codes have 128 random bits.
- Reads are not rate limited.
- A step whose fee is just under the cap can still be refused after the passkey, before anything is sent (D65).
- One server process and one database, without failover. Circle can freeze its test USDC.
- The wallet kit's public deployer lets anyone create a predicted wallet address first. Keo checks the signer and refuses such a wallet, so that account would need a new passkey.
- `experiments/` and `contracts/testnet` still list the axios advisory. They are evidence scripts, pinned on purpose.

## What works

Verified means an automated test or a public transaction shows it. Phone results are the maintainer's report.

| Area                                                                                     | Status                          | Evidence or gap                                                                                                                                                                         |
| ---------------------------------------------------------------------------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Accounts, passkey sign-in, sessions, sign out, sign out everywhere                       | Verified                        | Browser and server tests; an iPhone on the beta                                                                                                                                         |
| Wallet creation, sponsored fees, fee caps, daily limits                                  | Verified                        | Tests; beta transactions paid by the sponsor                                                                                                                                            |
| Test USDC: one grant per account, no duplicates                                          | Verified                        | Tests; three beta accounts reported one grant each                                                                                                                                      |
| Drafts, editing, duplicating, covers                                                     | Verified                        | Browser and server tests                                                                                                                                                                |
| Fixed, Minimum and Flexible rules                                                        | Verified, one gap               | Tests for all three; public payments for Fixed and Minimum. No public Flexible payment                                                                                                  |
| Recipient: yourself, or someone invited; accept, decline, check code, replace, expire    | Verified                        | Tests; both kinds on Testnet. Beta: only "yourself"                                                                                                                                     |
| Opening, contribution link, organizer paying in, joining, repeat payments                | Verified                        | Tests; Testnet                                                                                                                                                                          |
| Payment review, passkey approval, matching, accounting, indexer restart and replay       | Verified                        | Tests on PGlite and PostgreSQL; both beta payments carry their member number                                                                                                            |
| First and later payouts, after closing, late money, unassigned payments                  | Verified                        | Contract and server tests; each payout case on Testnet                                                                                                                                  |
| Completion, archive, cancel before opening                                               | Verified                        | Tests; not yet used on the beta                                                                                                                                                         |
| Receipts, explorer links, activity, currency estimates                                   | Verified                        | Tests. Rates are fixed examples                                                                                                                                                         |
| Mobile layout, empty, loading, failure and recovery states                               | Verified in a browser           | 33 pages at six widths, contrast, keyboard. Real devices: only the maintainer's reports                                                                                                 |
| Retry after a failed acceptance or revocation; interrupted steps                         | Verified by tests, **not live** | Fixed in this branch                                                                                                                                                                    |
| Uploading a photo cover on real phones; two people paying at the same moment on the beta | Needs verification              | Tested only locally                                                                                                                                                                     |
| WhatsApp                                                                                 | Verified by tests, **not live** | Invitations and links can be shared. The progress message (K16, D70) was added after this review, on branch `feat/whatsapp-progress`. Not tried with WhatsApp itself or on a real phone |
| Closing an open collection early; public verification page; live rates; passkey recovery | Not built                       | Deferred ([lifecycle](lifecycle.md#closing-early-not-built), [requirements](requirements.md))                                                                                           |

## Test results

23 December, one Mac, on `4db61ba`. The commit after it adds one test and this text; `npm run check` and both unit test rows were run again with that test. Suites that use PostgreSQL ran on version 16. Nothing was signed or sent on Stellar.

| Check                                                       | Runtime                    | Passed                 | Failed | Skipped                                            |
| ----------------------------------------------------------- | -------------------------- | ---------------------- | ------ | -------------------------------------------------- |
| `npm run check`                                             | Node 24.7                  | all                    | 0      |                                                    |
| `npm run test:pg` (shared, database, web, scripts, replay)  | Node 24.7, PostgreSQL 16   | 396 (137, 221, 32, 6)  | 0      | 1: compares with `Keo.html`, not in the repository |
| `npm test`, clean clone                                     | Node 22.13.0, PGlite       | 390 (134, 219, 31, 6)  | 0      | 7: six need PostgreSQL, one `Keo.html`             |
| `npm run build`                                             | Node 24.7                  | yes                    |        |                                                    |
| `npm run test:e2e`, on PGlite and on PostgreSQL             | Node 24.7, Chrome          | 19 and 19              | 0      | Live Testnet steps are off                         |
| `npm run test:ui`                                           | Node 24.7, Chrome          | 37                     | 0      |                                                    |
| `npm run test:demo`, clean clone                            | Node 22.13.0, Chrome       | 19                     | 0      |                                                    |
| `npm run test:experiments`, `npm run test:deployment`       | Node 24.7                  | 42 and 19              | 0      |                                                    |
| `npm run test:contracts`, format, clippy; `npm run test:e7` | Rust 1.100.1, CLI 30.0.1   | 28 and 21; 17          | 0      |                                                    |
| `npm run verify:replay` (live)                              | Node 22.13.0               | 8 of 8                 | 0      |                                                    |
| `npm run verify:deployment` (live)                          | Node 22.13.0               | 136, 2 allowed changes | 0      |                                                    |
| `npm run db:reset`, `npm run db:seed`, clean clone          | Node 22.13.0, local PGlite | yes                    |        |                                                    |

The judge path was also run from a clean clone with all outside network blocked: ready in 8 seconds, every page served, and Ctrl+C removed only its own database.

The progress message (K16) was tested apart from this table, on its own branch: `test:pg` 409 passed and 1 skipped, `npm test` on Node 22.13.0 403 passed and 7 skipped, `test:ui` 40, `test:e2e` 19, `test:demo` 19, with no failures.

**Not run:** CI on this branch (it starts with the pull request, and adds PostgreSQL 18 and Linux); a real phone; a real passkey; anything new on Testnet; the beta with this code. The browser suites use a virtual passkey.

## Judge access

The local demo is the primary route: `npm ci`, `npm run demo`, then optionally `npm run verify:replay` and `npm run verify:deployment`. It needs no invitation, key or money.

Recommendation for the hosted beta, for the maintainer to approve: keep the invitation gate; create one extra code for judges with `node scripts/beta-invite.mjs`; give it only in a private submission field, if DoraHacks has one, never in the repository; remove it after judging. Say that the beta is optional. The beta treasury was last reported at 25 test USDC with a 20 USDC floor, so it can fund **one** more person until it is topped up. Do not lower the floor or raise limits.

## Competitive assessment

No score is predicted. Each criterion lists what a sceptical judge would see.

| Criterion            | Strengths and evidence                                                                                                                                                                                              | Weak points                                                                                                | Highest-impact improvement                                                                                                                                        |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Working product (30) | A complete collection on the hosted beta, six public transactions; one-command demo that works offline on Node 22.13; evidence checkers                                                                             | The demo a judge runs is simulated; the real flow needs an invitation; `main` is old until the final merge | Merge to `main` (maintainer, 1 h). A two-minute video of the real beta on two phones (maintainer, half a day). A judge code and treasury top-up (maintainer, 1 h) |
| Innovation (25)      | One contract gives each member a personal payment address without a deposit function; payouts nobody can redirect and an absent organizer cannot block; recipient consent on-chain; no seed phrase or network token | Easy to miss behind a simple interface; the pieces exist elsewhere, the combination is the claim           | Show one payment's member number and one payout sent by a contributor in the video and submission text (maintainer with Claude, 1 h)                              |
| Market fit (25)      | A specific, familiar problem and group; plain language; naira first, with other currencies for members abroad; private invitation and recipient acceptance                                                          | **No recorded conversation with an organizer.** No naira in or out.                                        | Two to five real, dated conversations (maintainer, 1 to 2 days).                                                                                                  |
| Code quality (20)    | Tests on two database engines, contract tests, browser tests, replayable evidence, reproducible contract builds, 69 recorded decisions                                                                              | Much documentation, some of it long; some large interface files; no outside audit                          | An independent Codex review of `8be36fa..HEAD` (Codex, 2 to 3 h). No refactoring before the deadline                                                              |

## Remaining work

| Priority | Work                                                                                                                 | Owner               |
| -------- | -------------------------------------------------------------------------------------------------------------------- | ------------------- |
| P0       | Independent review of this branch, above all migration `0011` and the wallet card merge                              | Codex               |
| P0       | Approve the push and pull request into `staging`; CI must pass                                                       | Maintainer          |
| P0       | After the beta deploy: repeat sign-in, wallet, accept, pay and payout; try an external recipient                     | Maintainer, Codex   |
| P0       | Final merge to `main` before the deadline, then a clean clone of `main`                                              | Maintainer, Claude  |
| P0       | DoraHacks registration, eligibility, solo or team, submission text                                                   | Maintainer          |
| P1       | Demo video; a run by a second person; judge code; treasury top-up; dated market conversations                        | Maintainer          |
| P1       | Review and merge `feat/whatsapp-progress` (K16), then send one update from a real phone                              | Codex, Maintainer   |
| P1       | Add the six beta transactions to `npm run verify:replay`                                                             | Codex               |
| P2       | A Flexible payment on Testnet; `script-src` policy; limit attempts on the invitation form                            | Claude, Codex       |
| Deferred | Passkey recovery, naira in and out, live rates, closing early, public verification page, professional audit, mainnet | After the hackathon |

## Release procedure (proposed, nothing done)

Each step needs the maintainer's approval.

1. Codex reviews `submission-integration`. Fixes are new commits on it.
2. Push it and open a pull request into `staging`: `git push origin submission-integration`, then `gh pr create --base staging`. CI runs on the pull request, not on the push. PR 2 can then be closed as included.
3. Merge with a merge commit. Render deploys `staging` once CI passes and applies migrations `0010` and `0011` before traffic moves. Both only add: a table and a replaced rule.
4. Check `/api/health/ready`, an existing account, then one full collection. The full run of 22 December was on the build before `7fd354a`, so neither that build nor this one has had one.
5. Rollback: in Render, stop automatic deploys and roll back to `7fd354a`. It runs on the newer schema. Never reset the database or replace its keys.
6. On 27 Dec, after the freeze, open a pull request from `staging` into `main` and merge with a merge commit when CI passes. Tag the commit. On a clean clone run the commands in the README on Node 22.13.
7. Submit, then check the public page. The repository is judged as it stands at the deadline.
