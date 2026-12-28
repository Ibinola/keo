# Beta feedback: what was done

Maps F01 to F17 of the founder's beta log of 23 December 2026 to code, tests and what remains. The log itself is kept outside the repository. Branch `fix/beta-feedback`, from `staging` at `8a16abf`. Not merged, not deployed. Decision: D71 in [decisions.md](decisions.md).

Commits: **A** = `dc5272f`, **B** = `e72c26e`. Written with AI assistance (Claude Code). "Tested" below means automated tests with made-up data. Nothing here was tried on a phone, with a real passkey or on the live beta.

## Mapping

| ID  | Finding, checked in the code                                                                  | Result                                                                                                                                          | Commit | Tests                                                 |
| --- | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ----------------------------------------------------- |
| F01 | "3 of 2 people contributed". The expected number is a guess, not a limit.                     | Fixed. "3, 1 more than expected" on every screen and in the message. Reworded since: a count no longer stands beside the expected number (D78). | B      | `summary`, `beta-feedback`, browser                   |
| F02 | A finished request and its payout were listed as two things.                                  | Fixed. Each payout appears once, numbered, with its time and receipt.                                                                           | B      | `beta-feedback`, browser                              |
| F03 | Long reason squeezed into a right-aligned column.                                             | Fixed. It sits under its label, left-aligned, at 320, 375 and 1440 px.                                                                          | B      | browser                                               |
| F04 | The preview showed WhatsApp's asterisks.                                                      | Fixed. The preview is bold; the text handed over keeps the asterisks.                                                                           | B      | `progress`, browser                                   |
| F05 | Local amount did not say the rate is made up.                                                 | Fixed. "about ₦15,000 at a demo rate". A single contributor's total is still left out.                                                          | B      | `summary`, `fixture`, browser                         |
| F06 | Shared links had no preview.                                                                  | Fixed. See [link previews](#f06-link-previews).                                                                                                 | B      | `beta`, browser                                       |
| F07 | No payment counts per person.                                                                 | Fixed, for the organizer only.                                                                                                                  | B      | `beta-feedback`, browser                              |
| F08 | Recipient saw no receipt. **The records already existed**, in Activity and in the collection. | Shown better, nothing duplicated: "You received" in Activity, a link from the wallet, and starter funds named as a gift from Keo.               | B      | `ownership`, browser                                  |
| F09 | Invitation gave no local amount.                                                              | Fixed. "About ₦2,000 at the demo rate".                                                                                                         | B      | browser                                               |
| F10 | An invitation could outlast the closing date.                                                 | Fixed. The earlier date applies wherever an invitation is read, so older links follow it too. Accepting or opening after closing is refused.    | B      | `chain`, `beta-feedback`, browser                     |
| F11 | One message for three limits, and a wrong wait.                                               | Fixed. See [limits](#f11-limits).                                                                                                               | A      | `chain-services`, `outcome`                           |
| F12 | The recipient read about themself by name and had no way to contribute.                       | Fixed.                                                                                                                                          | B      | `beta-feedback`, browser                              |
| F13 | A healthy collection was paused for "missing history".                                        | Fixed. See [paused collection](#f13-the-paused-collection).                                                                                     | A      | `contributions`, `cursor`, `outcome`                  |
| F14 | Archive and cancel were confused.                                                             | Explained on the page. Behaviour unchanged.                                                                                                     | B      | `beta-feedback` (isolation)                           |
| F15 | Wish: close early.                                                                            | **Pausing contributions built** (founder's decision, 24 Dec). A real early close is deferred. See [below](#f15-stopping-payments-early).        |        | `pause`, interface browser suite                      |
| F16 | Wish: live rates.                                                                             | **Built as daily rates** (founder's decision, 24 Dec), in review. See [below](#f16-live-rate-estimates).                                        |        |                                                       |
| F17 | Declining moved to the list without a word.                                                   | Fixed. "You declined this invitation" stays on screen and takes focus.                                                                          | B      | `beta-feedback`, account and interface browser suites |

Undoing six rules one at a time in a copy made exactly the test written for each fail: both F13 rules, the F11 recount, both F10 refusals and F02.

## F13: the paused collection

**Cause.** Keo reads events from a public Stellar RPC address with several nodes behind it. A node refuses a position it has already dropped and a position it has **not reached yet** with the same words: `startLedger must be within the ledger range`. Keo took both for lost history. A node a few ledgers behind was enough to pause payments for good, because the flag is never cleared.

**Evidence, from public read-only requests on 23 December.** The recorded limit, ledger 6,279,620, was simply the oldest ledger the network held at about 12:49 WAT. The collection account was created at ledger 6,399,955, some 120,000 ledgers later. It cannot have payments from before it existed, so nothing was lost. Its 2.5 in and 2.5 out were still readable. The live database was not read.

**Fix.**

- A gap is recorded only if the refusing node's own stated range shows that ledgers the stream still needed are gone.
- A recorded gap counts as missing history only if it ends **after** the stream's start ledger, which a database trigger makes unchangeable. An unknown start still counts as missing.
- Balances play no part in either rule. The flag is never cleared or rewritten.
- A check that does not pass now says what is wrong instead of "Check finished".

**Recovery.** Deploy the code. No migration and no manual change to the database. The next check of the collection must still read every ledger from its creation and match the balance on the network; only then do payments open. It writes one `indexer.gap_outside_stream` audit entry with the recorded gap, start ledger and covered ledger.

Before deploying, whoever holds database access can list the flags. Read-only:

```sql
select stream, start_ledger, gap_before_ledger, covered_ledger, last_ledger,
       start_ledger is null or gap_before_ledger > start_ledger as really_missing
  from indexer_cursors where gap_before_ledger is not null;
```

- `really_missing = false`: heals by itself as described.
- `really_missing = true` on a collection: **do not clear it.** It stays paused and needs its own investigation.
- Other collections could carry the same false flag. All known beta accounts start at ledger 6,390,868 or later, so a false flag written before about 29 December ends before their start. Later than that, the old code could write one that looks real, which is a reason to deploy before then.
- The factory stream starts at 6,277,377 and may show a flag that cannot be told apart from a real one. It stays. It does not gate payments.

## F11: limits

| Limit      | Size                   | What it says                                                             |
| ---------- | ---------------------- | ------------------------------------------------------------------------ |
| Short      | per connection, minute | Try again in some seconds. The review stays open.                        |
| Per person | 10 steps in 24 hours   | The clock time the next step opens, and that signing in again is no help |
| Everyone   | 60 steps in 24 hours   | That all are used, and when one opens                                    |

Sizes are unchanged. If two apply, the one that opens later is named. Limits are read before a passkey is asked for and counted again under the signer's lease, so two approvals at once cannot both take the last step. A refusal no longer leaves the payment stuck on its old request.

## F06: link previews

- Every link shows the same title, text and picture, whether it works or not. No collection, person, amount or code is in it, and no page address.
- The recipient's token is after `#`, which browsers and chat apps do not send to a server.
- On the private beta, chat apps have no access code. For `/c/…` and `/invite` they now get the same code prompt as before, with status 200 instead of 403, because they skip pages that fail. Apart from that page, the only file that opens without a code is the preview picture.
- WhatsApp and iMessage keep old previews for a while. Try it with a link not sent before. **Not yet tried in a real chat.**

## F15: stopping payments early

**Built on `feat/pause-contributions` (D72):** the organizer can pause and resume new payments through Keo before the closing date. What it stops, what it does not, and what happens to a payment being submitted are in [lifecycle](lifecycle.md#pausing-contributions). No contract change. Migration `0012_contribution_pauses.sql` adds one table.

A true early close needs a new contract version and terms that say so. It could never apply to collections already open.

## F16: live rate estimates

**Built on `feat/daily-rates` (D73):** the founder chose ExchangeRate-API's daily rates. How it works: [architecture](architecture.md#daily-reference-rates). Migration `0013_fx_snapshots.sql` adds two tables. Still open:

- The provider does not say whether its naira rate is the official or the market rate. Keo calls it a daily reference rate, never a live or market one.
- Its terms ask for a link on pages that use the rates, and forbid passing the rates on. Pages carry the link and no rate leaves the server. The WhatsApp progress message leaves local currency out for now and gives test USDC only, so the question whether a converted total there is passing on does not come up.

The research before that decision, unchanged:

**Recommendation then: keep the labelled demo rate for the submission, then add a reference rate for display.** All providers below were read on 23 December 2026 on their public pages. None was signed up for or called.

| Provider                                                               | Naira                       | Terms, as stated                                                                                           | Open question                                            |
| ---------------------------------------------------------------------- | --------------------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| [Frankfurter](https://frankfurter.dev/)                                | Yes, listed with 21 sources | No key, commercial use and storing allowed, credit appreciated. Reference middle rates. No uptime promise. | Which sources make up the naira rate                     |
| [ExchangeRate-API, open](https://www.exchangerate-api.com/docs/free)   | Yes                         | No key, one update a day with its time, link required, no redistribution                                   | Whether a rate inside a shared message is redistribution |
| [Open Exchange Rates, free](https://openexchangerates.org/signup/free) | Not stated on pages read    | Hourly; the terms speak against business use                                                               | Not suitable without a paid plan                         |

First candidate: Frankfurter. **None of them says whether its naira rate is the official or the market rate, and in Nigeria those can differ. This has to be settled before any figure is called "live".**

Limits for a first version:

- Display only. A collection is agreed and paid in test USDC, and no stored amount ever changes when a rate moves.
- The server fetches at most hourly and stores rate, source and time. `RateSnapshot` in `packages/shared/src/currency.ts` already has those fields.
- Always "about", with source and time. Never "you will receive ₦…". It is a dollar rate, and treating USDC as a dollar must be said.
- Older than 48 hours: leave the local amount out. Never fall back to the demo rate without its label.
- An organizer who types an amount in naira locks the USDC result. The review must show the rate and time used.

To decide: provider, and whether an official rate is acceptable.

## Scenarios the log left open

| Scenario                              | Automated result                                                                             | On the real beta                                                     |
| ------------------------------------- | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Payment below the minimum             | Keo refuses it. A direct transfer can do it; it counts, and Keo then asks for the rest.      | Not tried. The 0.01 payments were top-ups after the minimum was met. |
| First payout by someone else          | Refused for member and recipient before the closing date, also if the recipient contributes. | Not tried                                                            |
| First and later payout                | Pass                                                                                         | **Seen working** by the founder                                      |
| Payout after closing                  | Member and recipient can send; the money goes only to the recipient.                         | Not tried                                                            |
| Archive for recipient and contributor | Each changes only their own list.                                                            | Only the organizer's was tried                                       |
| Replaced invitation                   | The old link stops working and whoever joined with it loses the role.                        | Not confirmed; stopped by the limit in F11                           |
| Lost answer after a payment or payout | Repeating the request does not send again.                                                   | Going offline and recovering was seen. A lost answer was not proven. |
| Progress message in WhatsApp          | Exact text is tested up to the hand-over.                                                    | **Seen working** by the founder, with the older wording              |

## Also worth knowing

- **Privacy choice, unchanged (D59):** the progress message hides the total while one person has paid. The contribution link's page still shows it to anyone with the link. If the founder wants both the same, that is a separate decision.
- One run of `packages/db/test/db.test.ts` ended in a crash of Node 24.7 itself (V8, freeing WebAssembly code) while a build ran beside it. No assertion failed. The file then passed four times, and again on PostgreSQL.

## Before deployment

- No migration, no new setting, no contract change.
- The live beta's exact revision was not confirmed: its health page does not show one.
- `beta.givewithkeo.com` is fixed in the preview's picture address, as the beta gate's host already was.
- After deployment: check the paused collection once in the app, look for its audit entry, then send a fresh link in WhatsApp.
