# Progress

Handoff for a fresh session. Update after each meaningful task. Evidence and detail live in [experiments.md](experiments.md); decisions in [decisions.md](decisions.md).

## Phase 2B beta comparison

The beta table has its own class so the landing page grid cannot separate its column headings from the rows. The browser suite compares cell edges at phone, narrow Safari window and desktop widths.

## Phase 2B navigation and beta entry

Collections and Activity share a text header. The logo returns to Home, with Create and Profile or Sign in alongside. The beta comparison explains practice, public test payments and passkeys. The invitation prompt links to the public practice site while keeping the same access checks. A recipient who initiates a practice payout now “claimed the payout”.

## Phase 2B collections dashboard

Home highlights the next collection needing attention. Collections keeps Active, Drafts and History, with practice examples separate. Practice activity uses saved local milestones, confirmed contributions and payouts. Signed-in activity remains account-scoped with Testnet evidence links.

## Phase 2B practice payouts

Organizers, recipients and contributors review the whole waiting balance and the accepted recipient before a simulated payout. A changed balance or payout count requires a fresh review. The confirmation uses the saved payout amount and time, with later contributions shown separately. Role permissions, signed-in Testnet releases and contracts are unchanged.

## Phase 2B practice sharing

Organizers of open practice collections can preview and copy a group message with the current browser’s contribution link. The preview and copied text explain that the link works only in that browser. Keo sends nothing. A blocked clipboard leaves selectable text. Closing the collection removes the action and disables copying from a saved preview URL. Signed-in sharing and private invitations are unchanged.

## Phase 2B practice setup

Practice creation asks about purpose, contribution terms, recipient and timing, then shows an editable review. New blank drafts use a plain cover until the organizer picks one. The birthday example retains its picture. Date shortcuts use 18:00 in the saved draft time zone. Changes clear the confirmation, and the headcount is checked against any minimum goal before review. Signed-in setup keeps its existing field order and daily rates.

## Phase 2B practice invitations

The practice invitation shows the chosen cover, terms and a named acceptance action. A confirmed acceptance shows the loose thread and a six-digit code until the organizer verifies it. Share the code privately by phone or in person. A confirmed withdrawal requires a new invitation. The open collection and signed-in Testnet flow are unchanged.

## Phase 2B practice contributions

One step each for name, amount and review. The minimum shortcut keeps the exact outstanding amount when switching display currencies. Only confirmed contributions show a thank-you and receipt. Uncertain payments must settle before a retry. Practice receipts keep their demo reference and can be copied or printed. Signed-in Testnet payments are unchanged.

## Phase 2B practice collections

Open practice collections show the woven strips, total and next action together. A split appears when earlier payouts and a waiting balance coexist. The organizer can expand agreed terms and see contributors. Payout history is collapsed. The cloth still uses confirmed contributor counts and stays folded after payout. Public links without a participant and Testnet screens keep their previous views.

## Phase 2B practice entry

Restoring a saved run switches the birthday button’s text and surface together. The demo test checks this with motion enabled. In background Safari testing, an idle view sometimes went white. Switching tabs restored the review with an unsaved checkbox intact. The cause remains unconfirmed.

The birthday at `/start` introduces the three roles and explains that practice links stay in this browser. The signed-out practice bar now sits above each shell. Expand the person button to switch roles or start over. Existing draft, payment and evidence rules still apply (D80, D83).

## Phase 2B landing page

The homepage now shows the still wedding cloth, three roles, payout rules, the name story and the birthday practice entry (D85). Both practice buttons lead to `/start`. The UI suite checks the total inside its label at 200% text, including 1280 and 1440 px. The practice flow, invitation-only beta, payment rules and evidence are unchanged.

## Phase 2B theme

The page and browser theme are white. Quiet surfaces share one soft green, with separate borders for dividers and controls (D84). The browser suite checks the landing page and collection setup. The landing layout and transaction flows are unchanged.

## Collection covers

Only an explicit occasion can suggest a specific cover. Other or missing occasions use Giving. A saved cover or photo still takes priority, including on locked collections.

## Judge demo accessibility and wording

Contributor amounts can move below names on phones with enlarged text, and status badges wrap. Practice confirmations say who the contribution is for while the collection holds the money. The [judge setup](../README.md#how-to-run) includes a tested Node.js version and restart instructions.

## Many strips, one cloth

The local practice balance and confirmed contribution show a static cloth. Each contributor adds one equal strip. After 28, earlier strips roll onto the beam. Only the confirmation highlights the viewer’s strip. A positive payout replaces the weave with a fixed gift for everyone, including after late transfers. No public or Testnet screens use the picture.

## Collection badges after payout and closing

Based on staging after #15. Collection badges follow the [lifecycle rules](lifecycle.md) when money arrives after a payout. The practice recipient sees the same closing date and simulated cutoff as the organizer. Regression coverage includes open and archived collections, repeat payouts, and the recipient before and after closing.

## Keyboard, repeat contributions and mobile text

Based on staging after #13. Enter in the Testnet amount field requests review only. Explicit repeat contributions discard a confirmed practice result for the same member, preserving receipts and open attempts. The naira glyph uses a small Inter subset (rebuild from the fonts directory with `python3 -m fontTools.subset inter-latin-ext-wght-normal.woff2 --unicodes=U+20A6 --flavor=woff2 --output-file=inter-naira-wght-normal.woff2`). Browser checks cover keyboard review, the receipt-to-repeat path, font requests and mobile layouts at double text size.

## Practice deadlines and handoffs

PR #12 reached staging at `f898d97`. Follow-up branch `fix/demo-deadlines-and-handoffs` stops ordinary practice joins and payments at closing, including direct links and stale submissions. Receipts, pending checks and simulated late transfers remain available. The birthday walkthrough links each role to the next, clears stale code warnings and uses a compact review cover. Regression coverage includes the deadline boundary and the guided browser journey. No changes to live payment processing or contracts.

## Usability pass, phase 1 · 27 December 2026

Branch `feat/usability-phase-1`, from `staging` at `4da64e1` (then the same commit as `main`), for a pull request into `staging` and Codex's review. Not merged or deployed. It follows an outside design review and the maintainer's brief. Decisions D78 to D83 in [decisions.md](decisions.md); the screens are described in the [design system](design-system.md). No contract, payment, payout, sign-in, database, rate, limit or hosting change.

- Follow-up review (PR #12). Progress labels and accessible values use the same basis. Practice invitations and contributions preview messages and point to role switching. Fully paid Fixed members keep receipt access without a repeat payment prompt. Account sharing and payment rules are unchanged.
- **"20 of 20 contributed" while somebody had not paid:** reproduced on `staging`. Bola joins the example wedding and gives ₦2,500; the count then reads 20 of 20 although Hauwa, who joined, has paid nothing. The accounting was right and is unchanged. The pages compared the people who gave with the number the organizer had guessed. The two are now separate facts on every page and in the WhatsApp message.
- **Landing page:** 927 to 445 words, opening with the problem. **`/start`:** one main button. **Sign-in:** one action and one question. **Words:** one for each step. **Colour:** green is the next step, amber is a warning.
- **Found on the way and fixed:** the landing page's shared link had no picture; the receipt and the organizer's own payment page lost the practice guide; starting the example after 50 saved drafts failed without a word; a collection page still said that sending funds arrives in a later build; Enter did nothing on the practice amount step; a very large amount could break inside its digits at 320 px.
- **Found and left alone:** in the practice run, "Contribute again" on the collection page first shows the last thank-you screen and has to be pressed once more (older). In the live payment panel, Enter still does nothing in the amount box, because this work does not touch payment code. With doubled text on a phone, `/demo` still scrolls sideways a little and the bottom bar's labels touch.
- Results on 27 Dec, one Mac, on Node 24.7: `npm run check` and build; unit, script and replay tests on PGlite 509 passed, 14 skipped; the package, web and script tests on a local PostgreSQL 16, 516 passed, none skipped; account suite 20 on PGlite and on PostgreSQL; interface 55; judge journey 20; experiments 42; deployment 19. In one run Node itself crashed while freeing WebAssembly memory in a database test this branch does not touch; the repeat passed. Undoing eight of the fixes one at a time in a copy, and the old styles for split amounts, made a test fail each time.
- Not run: contract tests locally (contracts unchanged), a real phone or passkey, a screen reader, the hosted beta, anything on Testnet.
- **Next:** Codex's review, then the maintainer decides on the merge. Merging into `staging` deploys the beta. A phase 2 design proposal is kept outside the repository until the maintainer approves it.

## Submitted · 25 December 2026

- Keo is submitted to Stellar Hacks: Full Orbit: [Build 56449](https://dorahacks.io/build/56449), under review. Source: the DoraHacks confirmation the maintainer shared, which says the Build can still be edited before judging.
- The Build page was not publicly visible when checked on 25 December; it was on 27 December. It sends judges to `/start` without naming a button, so phase 1 needs no edit there.
- Its text was written from the README as of [PR 10](https://github.com/Ibinola/keo/pull/10). A later change to a public claim there may need the same edit on the Build page.
- [PR 9](https://github.com/Ibinola/keo/pull/9), the release described below, and PR 10, the "How Keo was built" wording, are merged to `main`. `staging` has PR 9, not PR 10.

## Submission release · 24 December 2026

Branch `release/full-orbit`, from `staging` at `a95bb17`, for a pull request to `main`. Wording, the heading typeface, what an organizer shares during a pause, and stricter handling of the closing date: no contract, payout, database schema, rate, limit or hosting change.

- The pitch, homepage and `/start` headlines now lead with the fixed recipient, and say "the recipient who accepted" instead of "the person you agreed on": contributors do not approve the receiving wallet.
- The README and the recorded evidence name Protocol 30 (muxed contract addresses, CAP-84). The README also states that there is no refund function, and adds a prior-work line.
- Headings use Manrope and the homepage headline is one colour (D74). The link-preview image was redrawn to match.
- The prototype's date is settled: created 15 December 2026, 21:30:08 WAT, updated 22:24:07 WAT. Codex read this from the artifact's own metadata. The README says so.
- After Codex's review of `5faf726`: while contributions are paused, the invitation asks people to join and says that payments through Keo are paused, and the WhatsApp progress message says the same and names nobody as still to pay. Resuming restores both; after closing, the pause is not mentioned (F15, K16, D75).
- After Codex's review of `00a8fea`: the organizer's and recipient's network card says only that the collection was opened on the network with its locked terms and recipient. It no longer says that members can pay, which was wrong while paused and after closing.
- After Codex's extended review of `2e4027a`: a guided payment is refused at the closing date where it is stored (D76); joining ends then too, and the wording for closed, paused, paid-in-full and below-minimum states follows the facts (D77). A page left open across the closing date refreshes itself.
- The README says where payments are matched: in Keo's indexer, from the token contract's event. The collection contract keeps no member list.
- Results on 24 Dec for this last change, one Mac, on Node 24.7: `npm run check` and build; unit, script and replay tests on PGlite 472 passed, 14 skipped; the package, web and script tests again on a local PostgreSQL 16, 479 passed, none skipped; interface 55, account suite 20, judge journey 19; experiments 42, deployment 19. Reading the clock before the locks instead of after them made the new PostgreSQL tests fail. Not run locally: contract tests (contracts unchanged).
- **Open:** a judge invitation code and a treasury top-up for the beta.

## Current state · 23 December 2026

- **Branch:** `submission-integration`, local, not pushed. It holds all work: `staging`, `wallet-affordability`, `submission` and `collection-lifecycle`. `staging` is the live beta (`7fd354a`); `main` is older than both.
- **Next task:** Codex reviews this branch. Findings, tests, what works, judge access, remaining work and the release steps are in the [submission review](submission-review.md).
- **Branch `feat/whatsapp-progress`:** local, from `b52526c`. Adds the organizer's progress message (K16, D70). Not reviewed, merged or tried with WhatsApp itself.
- **Beta:** sponsorship and grants are on. A whole collection ran there on 22 December ([test D](payout-tests.md#d--whole-collection-on-the-hosted-beta)). The treasury was last reported at 25 test USDC with a 20 USDC floor: one more grant.
- **Known on the live beta until this branch is deployed:** a recipient whose acceptance or revocation failed once cannot repeat it (D69).
- **Dates (WAT):** freeze 27 December; proposed submission 29 December 12:00; internal limit 18:00; official deadline 21:00.

The sections below are a log. Each describes its own day.

## Daily rates · 24 December 2026

Branch `feat/daily-rates`, from `staging` at `6c56a51`, for Codex to review. Local, not pushed, merged or deployed. F16, D73; how it works: [architecture](architecture.md#daily-reference-rates); open points: [beta feedback](beta-feedback.md#f16-live-rate-estimates).

- Migration `0013_fx_snapshots.sql` adds two tables and changes no existing row. No key or new setting is needed; `KEO_RATES=off` is an optional switch. The server needs outgoing HTTPS to `open.er-api.com`. No contract, terms format, limit, payment or payout rule change.
- Tests use a local stand-in with made-up numbers. The real provider was read once, on 24 Dec, to confirm the shape of its answer. The app itself has not yet asked it.
- Undoing seven rules one at a time in copies made the tests fail each time.
- Results on 24 Dec, one Mac, on Node 24.7: `npm run check` and build; unit, script and replay tests 457 passed, 11 skipped; PostgreSQL 16 467 passed, 1 skipped; account suite 20 on PGlite and on PostgreSQL, interface 47, judge journey 19, experiments 42, deployment 19. On Node 22.13.0: the same 457 and 11.
- After Codex's review of `42dcbef`: a converted amount above the maximum is refused with its reason and nothing typed is lost; a payment estimate kept in the browser ends with the rate's 48 hours, also when the review is opened; the WhatsApp progress message has test USDC only. The 48-hour limit is confirmed. Undoing each fix in a copy made the new tests fail. On 24 Dec: `npm run check` and build; unit, script and replay tests 459 passed, 11 skipped on Node 24.7 and on 22.13.0; PostgreSQL 16 469 passed, 1 skipped; account suite 20 on PGlite and on PostgreSQL, interface 48, judge journey 19, experiments 42, deployment 19. One interrupt test of the browser suites (`ui: SIGTERM`) failed once under heavy load and passed in every later run.
- Known: an estimate the server wrote into a page keeps its date but does not end by itself in a tab left open for days; the payment amounts and the review do.
- Not run: contract tests (contracts unchanged), CI, a real phone or passkey, the hosted beta, anything on Testnet.

## Pause contributions · 24 December 2026

Branch `feat/pause-contributions`, from `staging` at `476a7ea`, for Codex to review. Local, not pushed, merged or deployed. F15, D72; how it works and what happens to a payment being submitted: [lifecycle](lifecycle.md#pausing-contributions).

- Migration `0012_contribution_pauses.sql` adds one table and changes no existing row. It ran only on disposable test databases. No contract, limit, recipient, closing date or payout rule change.
- Both orders of a pause and a payment are tested with two PostgreSQL connections, and eight times with approvals and pauses overlapping. Undoing six rules one at a time in a copy made the tests fail each time.
- Results on 24 Dec, one Mac, on Node 24.7: `npm run check` and build; unit, script and replay tests 437 passed, 10 skipped; PostgreSQL 16 446 passed, 1 skipped; account suite 19 on PGlite and on PostgreSQL, interface 46, judge journey 19, experiments 42, deployment 19. On Node 22.13.0: build, the unit, script and replay tests, interface 46.
- After Codex's review of `2e43d34`: the closing date is checked with the time read after the collection is locked, and members who paid in full see the pause too. Each has a regression test that fails without the fix. On Node 24.7: `npm run check` and build; unit, script and replay tests 438 passed, 11 skipped; PostgreSQL 16 448 passed, 1 skipped; account suite 19 on PGlite, interface 46. The other suites were not repeated.
- Not run: contract tests (contracts unchanged), CI, a real phone or passkey, a pause against a real Testnet payment. The chain in these tests is an in-memory stand-in.

## Beta feedback · 23 December 2026

Branch `fix/beta-feedback`, from `staging` at `8a16abf`, for Codex to review. Not pushed, merged or deployed. What each item became, the recovery of the paused collection and the open decisions are in [beta feedback](beta-feedback.md) (D71).

- Fixed: F01 to F14 and F17. Not built, waiting for the founder: F15 (pause payments early; built since, see above) and F16 (live rates; daily rates built since, see above).
- No migration, contract, limit size or release rule change. No live data was read or changed.
- Results on 23 Dec, one Mac, on Node 24.7: `npm run check` and build; unit, script and replay tests 427 passed, 7 skipped; PostgreSQL 16 433 passed, 1 skipped; account suite 19 on PGlite and on PostgreSQL, interface 44, judge journey 19, experiments 42, deployment 19. On Node 22.13.0: build, the same 427 and 7, interface 44.
- Not run: contract tests (contracts unchanged), CI, a real phone, a real passkey, a real chat app, anything on Testnet beyond public reads.

## Beta usability · 22 December 2026

Organizer contribution shortcut, payout guidance, wallet progress and balance, per-tab collection currency and approval recovery. Payment rules and contracts unchanged.

## After Codex's audit of the lifecycle work · 22 December 2026

Same branch, on top of `2a7bb0e`. Not pushed. See D68 and [late money and old balances](lifecycle.md#late-money-and-old-balances).

- Tests on Node 22.13: Codex's fixture patch applied unchanged. The suite failed there before it and passes with it.
- Duplicate: a copy and its audit entry are written together; retries, races, edited copies, unrelated ids and a failed audit write are tested on PGlite and PostgreSQL.
- Late money: archiving an opened collection reads the network first and is refused without a confirmed balance. Old and failed checks are labelled. Nothing promises instant resurfacing.
- No migration, contract, policy, sponsorship, release or indexer change.
- Results on 22 Dec, one Mac: `npm run check` and build. On Node 24.7 and on 22.13.0: unit, script and replay tests 380 passed, 7 skipped (they need PostgreSQL or the absent `Keo.html`); PostgreSQL 15 386 passed, one replay test skipped. Account suite 19 on PGlite (22.13) and 19 on PostgreSQL (24.7), interface 36 (24.7), judge journey 19 (22.13), experiments 42 and deployment 19 (24.7).
- Not run: contract tests (contracts unchanged), CI, a real phone, a real passkey, anything on Testnet.

## Collection lifecycle · 22 December 2026

Local branch `collection-lifecycle`, based on `d20d94a`. Not pushed. See D67 and [lifecycle](lifecycle.md).

- Collections has three tabs (Active, Drafts, History). Lifecycle, money and the personal archive are separate badges. Anything with money to send or a step being confirmed stays in Active.
- New: cancel a collection before it opens, duplicate any locked one into a new draft, archive and restore. The same screens serve signed-in accounts and the simulated practice run.
- After a cancelled, declined or expired invitation Keo explains what happened and offers Invite again, Duplicate and edit, and Cancel collection.
- Found and fixed on the way: cancelling after the recipient had joined still said they had joined; an old tab did not catch up after a refusal; answering an invitation took its locks in the opposite order to cancelling.
- Migration `0010_archives.sql` adds one table. It ran only on disposable test databases.
- Results on 22 Dec, one Mac (Node 24.7): `npm run check`, build, unit tests, PostgreSQL 15 (379 passed, one replay test skipped), account suite 19 on PGlite and on PostgreSQL, interface 35, judge journey 19, experiments 42, deployment 19.
- Not run: contract tests (contracts unchanged), CI, a real phone, a real passkey, anything on Testnet.
- Not built: cancelling while a recipient's acceptance is live, and closing an open collection early. Reasons and a suggested approach are in [lifecycle](lifecycle.md#closing-early-not-built).
- Known limit: an account can hold 50 drafts, and locked ones count, so copies use up the same allowance.

## Hackathon submission preparation · 22 December 2026

Local branch `submission`, based on `wallet-affordability`. Not pushed. See D66.

- `npm run demo`: isolated, keyless and offline after installation. Judges start at `/start`.
- Practice run: create, customise, accept, open, pay in, pay out and late funds, with a person switcher and reset. Simulated, browser only.
- `/evidence` shows Codex's eight recorded transactions; `npm run verify:replay` checks them live or offline. `/about-demo` and the README share one "What is real" list.
- Example closing dates are counted from today, so no open example has a past date.
- Results for `7359628` on 22 Dec, one Mac (Node 24.7): `npm run check`, build, unit tests, PostgreSQL 15.14 (336 passed, none skipped), experiments 42, deployment 19, interface 32, account 18, judge journey 16. `verify:replay` 8 of 8 live; `verify:deployment` 136 verified, 0 failed.
- Clean clone: `npm ci`, then the judge journey passed. A second copy started and served its pages with outbound network blocked and fake credentials planted, and deleted its database on exit. Not run: contract tests (contracts unchanged), CI, a real phone, Node 22.13.
- After Codex's review of `b3d6a31`: each demo run creates its own database folder and removes only that one; the browser test stops the demo on every way out; the absent `Keo.html` comparison is reported as skipped; statements that wallets cannot be created were corrected.
- Browser suites (branch `collection-lifecycle`): the account and interface suites now stop their own server, browser and database on every way out (`apps/web/e2e/suite-process.mjs`), never delete a name they did not create, and refuse a port in use. Not covered: `kill -9` of the suite itself; a PostgreSQL throwaway database also stays if the process is ended by `process.exit` or that server is unreachable.
- Remaining: this work must reach `main` before the deadline (maintainer's decision), a run by a second person, a real-phone check, and the maintainer-only items in [hackathon.md](hackathon.md).

## Private beta preparation · 22 December 2026

The registry confirms givewithkeo.com is registered with Spaceship. [Beta setup](beta.md) targets a separate Render service. Local hosted checks covered invitation gating and PostgreSQL readiness.

- Live since 22 Dec at `https://beta.givewithkeo.com` (Render `keo-beta-web` and `keo-beta-db`, Frankfurt, branch `staging`, first deploy `e05a262` after CI passed; DNS is one `beta` CNAME). It started with grants and sponsorship off and no signing keys.
- Sponsorship on since the evening of 22 Dec ([PR 1](https://github.com/Ibinola/keo/pull/1) merged into `staging`); grants on later that evening ([PR 3](https://github.com/Ibinola/keo/pull/3)).
- First wallet on the beta, 22 Dec 20:49 WAT, from a real iPhone (maintainer's report). Checked on Testnet: [d3626ee3](https://stellar.expert/explorer/testnet/tx/d3626ee3b51a32f0ffdfa825da5c720e312d5694e7cef1d1daa0ab2cc22c815c) succeeded in ledger 6,389,068, was paid by the beta sponsor, cost 463,446 stroops (0.046 XLM) and created a contract running the approved account code. The network cannot show which device was used. Accept, open, pay and payout followed that night.
- Checked over HTTPS: readiness, certificate, HSTS, redirect from the Render host, invitation accepted, wrong code and uninvited requests refused.
- Physical iPhone (maintainer's report, 22 Dec): invitation code, new account with a Face ID passkey, draft saved, sign out, sign in, draft still there. Not reported: a cancelled passkey prompt, the paused wallet and test-funds messages, other devices.
- Found: client rate keys rotated because the wrong proxy hop was read (see [hosting](hosting.md#risks-and-limits)); fixed by `KEO_PROXY_HOPS=2`. Confirmed on the live beta (`9cf8b60`): 12 of 12 requests, with and without forged address headers, gave one key.
- The same iPhone account and draft were still there after that redeploy (maintainer's report).

## Wallet affordability check · 22 December 2026

Branch `wallet-affordability`, draft [PR 2](https://github.com/Ibinola/keo/pull/2) into `staging`, not merged or deployed. See D64 and D65.

- The wallet card checks the fee before offering setup and explains a high fee, an unreachable network or a pause. Read-only readings on 22 Dec: 34.48 test XLM in the afternoon (setup not offered), 0.054 at 21:13 WAT (inside the 0.11 cap). In between, Testnet's storage target went from 7 GB to 9 GB, which put stored data at 81% of target.
- Works without a wallet: account, drafts, locking terms, inviting, joining as recipient or member, browsing. Needs one: accept, open, pay, send the payout, test USDC. Those screens now say so in place of a button that would fail, including when it is the organizer's wallet that is missing.
- Accept, open, pay and payout now refuse before the passkey when the fee is certain to exceed the cap (D65). Read-only readings on the afternoon of 22 Dec for a payout call: 0.009 test XLM from a recently used wallet (goes on) and 20.23 from wallets whose entries are due for renewal (refused; cap 0.2). So at that price existing wallets were blocked too, once their entries had under 29 days left, about a day after their last approval. Payout calls have not been read again since the price fell.
- Remaining gap: the check is a lower limit. A step just under it can still be refused after the passkey, before anything is sent.
- Browser coverage: invitation, acceptance and payout messages on seeded rows, and fee refusals (scripted answers) with no passkey prompt.
- Local results: PostgreSQL 16 315 of 315; interface checks 32 of 32; account tests 18 of 18; production build passes. No wallet was deployed and no real iPhone was used.
- PR 1 was merged first, so the live beta does not have these messages yet.

## Approved redesign integrated locally · 22 December 2026

Applied the approved redesign and covers to the main checkout. The isolated Test B build on port 3100 used the original interface with the D61 sponsorship fix. Stellar RPC confirmed the recipient’s first payout after closing. A, B1, B2 and C all passed. See [payout tests](payout-tests.md).

## Collection covers · 22 December 2026

Step 1 originally suggested a cover using the occasion then title. See [Collection covers](#collection-covers) for the current rule. A manual choice persists until reset. Photos are center-cropped on device into a bounded JPEG for the existing draft size limit. The locked draft supplies only its cover to the account and contribution link headers. The cover is visible to link holders and stays outside the Stellar terms. Local preview uses browser drafts. Test B remains separate.

## Isolated design preview · 22 December 2026

Claude Code contributed the shared styles, gathering artwork, home, navigation and supporting screens. Collection pages use responsive summaries and native review dialogs. See D60 for automatic verification. The local role previews use sample data and simulated check responses. No live testnet approval was exercised in this redesign. Keep Test B on its existing server until the new build has been tested separately.

## Payout tests · 22 December 2026

[Tests A, B1 and C](payout-tests.md) passed on the isolated testnet build. B2 awaits the deadline. The latest UI groups names with wallet links, adds a shortcut to payment and payout controls, and limits approval prompts to the open review.

## Phase

Gate 1 approved 16 Dec 2026. M1 contracts (K07, contract part of K14, on-chain part of K25) are implemented, tested and **deployed on Stellar Testnet** (Prompt 09B, [deployment.md](deployment.md)); Prompt 10 assurance review passed (K07 Verified, [assurance.md](assurance.md)). **Prompt 11 (16 Dec): real-passkey `factory.accept` and `factory.create` passed on Testnet** through the restricted sponsor (D35), so the K25 passkey authorization is technically proven. **Prompt 12 (16 Dec): application foundation built** (`packages/shared`, `packages/db`, `apps/web` shell; [foundation.md](foundation.md)). **Prompt 12A (16 Dec): foundation corrections and Terms V2** (D39, D40). **Prompt 13A (16 Dec): brand identity, design system and navigation shells** (D42, [design-system.md](design-system.md)); awaiting visual approval. **Prompt 14 (17 Dec): passkey accounts, sessions, account-owned drafts and server-side authorization at localhost** (D46, D47); no smart wallet, sponsor endpoint or indexer yet, so nothing on-chain happens from the app. Repository: <https://github.com/Ibinola/keo> (public, `main`).

## Experiment verdicts (all Stellar testnet, 15 and 16 Dec 2026)

| ID     | Verdict | One line                                                                                                                                                                                                                                        |
| ------ | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E1     | Passed  | Bare pot holds Circle testnet USDC; asset has 7 decimals                                                                                                                                                                                        |
| E2     | Passed  | Transfers to member W addresses credit the unchanged pot; no deposit function                                                                                                                                                                   |
| E3     | Passed  | Per-member totals rebuilt from RPC events alone; replay-safe; direct transfers are Unassigned. Parser corrected after review (foreign assets excluded; full replay comparison; 6 tests)                                                         |
| E4     | Passed  | Passkey smart account paid a W address, with a virtual authenticator and with real Touch ID                                                                                                                                                     |
| E5     | Passed  | Keo-controlled, policy-restricted sponsor paid all fees; contributor wallet holds 0 XLM (13 policy tests)                                                                                                                                       |
| E6     | Passed  | Technical pass; hosted operational readiness pending. Hosted treasury grant of Circle USDC (0.01, duplicate refused); fresh-clone `KEOTEST` asset, two isolated sessions, same pot and E3 accounting; 11 tests (session-count bug fixed 16 Dec) |
| E7     | Passed  | Recipient-only release (D04) proven by 17 contract tests and testnet pots with KEOTEST and Circle USDC. K25 co-signing passed with ed25519 accounts only; passkey co-signing not shown                                                          |
| E8, E9 | Not run | Conditional                                                                                                                                                                                                                                     |

E6 findings so far: Circle faucet lists Stellar Testnet, delivered 20 USDC about 9 minutes late, 2-hour limit per address, reCAPTCHA (no scripted grants).

## Gate 1 outcome (16 Dec 2026)

- Rules and Details re-read 16 Dec: unchanged; deadline 29 Dec 21:00 WAT. New detail recorded: README "How to run" with the one demo command ([hackathon.md](hackathon.md)).
- Architecture confirmed in [architecture.md](architecture.md): factory with pinned wasm hash, token allowlist and pot registry (D22); two-step on-chain recipient acceptance with a disclosed app-level fallback (D23); canonical salted terms hash (D24); durable indexer cursors and grant reservations (D25). D15 to D21 and D04 remain in force.
- Scope frozen per requirement in [requirements.md](requirements.md): committed K01 to K22 and K25; conditional K23, K24, K27 to K31; deferred K26, K32, K33. No Must reduced.
- E7 comment in `experiments/e7/pot/src/lib.rs` corrected (comment only); the E1 row in the experiments table, still "Not run", now reads Passed.

### Approved by the maintainer (16 Dec)

D22, D23 (primary two-step on-chain acceptance only), D24, D25, D26, D27, and the K04 and K25 refinements. No factory mode without recipient acceptance; any weaker D23 fallback needs separate approval. D21's signing mechanism is superseded by D23.

## M1 contracts, local (Prompt 09A, 16 Dec)

- Cargo workspace `contracts/` with `keo-factory` and `keo-pot` (SDK 30.0.0); interfaces, auth model, storage, verification rules and test map in [contracts/factory/README.md](../contracts/factory/README.md) and [contracts/pot/README.md](../contracts/pot/README.md). Implementation choices: D28.
- 47 tests pass (factory 26, pot 21) against the built wasm, covering architecture acceptance tests 1 to 10 plus security tests; `cargo fmt --check` and `clippy -D warnings` clean. Signed tests use ed25519 test smart accounts, not passkeys or classic accounts.
- Verified SDK behaviour: a deploying contract is not implicitly authorized for `require_auth` in the new contract's constructor; the factory authorizes the exact constructor call. Constructor failures surface as `Error(Context, InvalidAction)`. `events().all()` covers only the latest invocation.
- Security fix during review: deployment salt is bound to the organizer, so an observer of an `accept` cannot occupy that pot address.
- The 09A local hashes (pot `63c730a2…`, factory `c68399df…`) came from a stale Rust 1.97.1 and are superseded by the D29 release hashes.
- Not done at 09A: passkey `accept`/`create` (done in Prompt 11), `packages/shared` terms hash (D24 v1 spec in [architecture.md](architecture.md)), app verification and sponsor allowlist.

### Unresolved risks

- Passkey `factory.accept` and `create`: proven on Testnet 16 Dec (Prompt 11); app integration remains.
- Treasury below floor; about 96 USDC more needed by 22 Dec, manual faucet only.
- Hosting chosen 21 Dec (Render and Render PostgreSQL, D55); not yet provisioned (see Prompt 18 below).
- PGlite is a new dependency, added only at K19; if it fails, fresh clones need another no-Docker Postgres option.
- Kit and contracts unaudited; testnet only. Schedule is tight: 13 days, solo-paced.
- Eligibility, solo or team, and DoraHacks registration unconfirmed.

## M1 Testnet deployment (Prompt 09B, 16 Dec)

- Reproducible build (D29): Rust pinned to 1.100.1; macOS, fresh-clone and CI Linux builds byte-identical; CI fails on any hash difference from `contracts/release.sha256`. Factory `e8188266…d5a5`, pot `3d54961e…8200`.
- Factory `CBQJTPETDOARXJJMPGR6WLHH4FYO5ASCUCUZ3QKH23CTW4U4JOWWMTZ4`, Circle testnet USDC only (D30), read back independently. Pots A `CDLEQ3X5…E26B` and B `CB3TXI2V…XFH`.
- 20 complete-run transactions (plus 3 trustlines from an interrupted first run) and 44 checks (22 simulated rejections, 22 RPC read-backs), all passed: tests 1, 2, 5, 7, 9 plus revocation, offer and signature expiry, registry and executable verification, release rules, E3 reconciliation. Evidence, fees and reproduction: [deployment.md](deployment.md); scripts in `contracts/testnet/`.
- Costs: factory deploy 79.76 XLM, `create` 1.15 XLM, but 50.24 XLM when it also extends the shared pot code entry to 180 days (first pot, then whenever that entry falls below 30 days). Sponsor fee caps (D18) must allow for this or extend the code TTL separately.
- Not shown: passkey `accept`/`create` (due 20 Dec), sponsored factory calls, exact live deadline boundary, frozen recipient on testnet, app verifier.

## Prompt 10 assurance review (16 Dec)

- Internal, AI-assisted review; not a professional audit. No contract change, deployment, transaction or faucet request. Rules not re-fetched: last verified the same day (Gate 1).
- Contracts conform to D04, D20 to D30 and K06, K07, K14, K25. Findings F1 to F10 with disposition in [assurance.md](assurance.md): evidence overwrite and inheritance (F1) and the mixed fee figure (F2) fixed; lumpy TTL rent on ordinary calls (F3) and idle-entry archival (F4) accepted with sponsor and operations mitigations; organizer-as-recipient (F5) awaits a maintainer decision.
- Clean rebuild reproduces both release hashes. New test `consumed_acceptance_cannot_be_revoked_and_configuration_never_changes`: 48 contract tests pass (factory 27, pot 21).
- `npm run verify:deployment` (read-only, RPC and Horizon, no keys): 50 verified, 0 failed, 0 unavailable at ledger 6,277,730. `npm run test:deployment`: 13 offline tests. Evidence provenance in `contracts/testnet/deployments.json`; future runs write per-run files (D31). The changed `deploy.mjs` and `acceptance.mjs` are syntax-checked and unit-tested but not run against the network.
- Fees by run: deployment 84.9619285, interrupted acceptance 0.0000300, complete acceptance 51.6328067, combined 136.5947652 XLM (26 transactions).

## Prompt 11 passkey proof (16 Dec)

- Dorcas (organizer) `CDGAEZA2…4W7F` and Nafiu (recipient) `CBNUCIJQ…CEX7`: two new Touch ID passkeys (RP ID `localhost`, built-in browser, one Mac) controlling OZ smart accounts, deployed by the sponsor. Nafiu accepted and Dorcas created "Nafiu's Wedding" (Minimum, 12,500,000 base units = ₦2,000 at ₦1,600): pot `CDSAT4QDYWTDWHZNWDIT5WCKVXWY7SNZ2MQMDLW5VALFXOFORYXWDTOV`, registered, pinned wasm, record and config match the offer, D24 terms hash recomputes. A second offer was accepted and revoked (D34). Sponsor paid 1.4111595 XLM for the four factory transactions; the users hold 0 XLM. Detail, hashes and limitations: [deployment.md](deployment.md).
- Harness bug: the sponsor stored `Uint8Array.toString('hex')` (decimal list) as the hash, so all four successful transactions were reported uncertain. Confirmed read-only (39/39 checks); nothing resubmitted. Fixed in `experiments/e4/submission.mjs` with regression tests.
- Decisions recorded: F5 self-collection allowed (D32, regression test), F6 recipient receiving capability (D33), F7 revocation confirmation (D34), sponsored factory operations (D35); D26 status reconciled (architecture approved; `KEOTEST` factory separate).
- Prompt 10 corrections: atomic, collision-resistant evidence files; verifier resolves each pot's own recipient, organizer and asset and checks passkey authorizations; checksum wording fixed.
- Checks: contracts 49 (factory 28, pot 21), E4/E5 24, deployment 17 offline; `verify:deployment` 74 verified, 0 failed, 0 unavailable.

## Application foundation (Prompt 12, 16 Dec)

- Rules and Details re-read 16 Dec: unchanged. E4 fix: a confirmed request has no active error and keeps earlier errors in history (regression tests; the in-memory request store is documented as experiment-only).
- `packages/shared`: integer money, display currencies and demo rates, accounting for Fixed, Minimum and Flexible (E3 classification extracted, parity-tested), D24 terms v1 with golden vectors from the Prompt 11 Testnet offers, lifecycle (D32, D34), D04 release, D33 receiving decision, transaction and grant rules, access projections, WhatsApp summary, synthetic wedding fixture (33.75 units, 54,000 naira, 18 of 20 meeting, 19 contributors, 20 payments, all computed from rows).
- `packages/db`: two SQL migrations, PGlite client, repositories, local CLI. `apps/web`: shell and `/api/health`. CI extended (lint, typecheck, tests, db reset and seed, build).
- Tests: `npm test` 61 (shared 47, database 14); E3, E4/E5, E6 experiments 25 in E4 plus the rest; deployment verifier 17. See [foundation.md](foundation.md) for what is pending.
- New decisions D36 (terms v1 cannot commit GBP or EUR entry; v2 needs approval), D37 (single event table, RLS default deny, PGlite only), D38 (tooling).

## Prompt 12A foundation corrections and Terms V2 (16 Dec)

- Fixed the defects an independent review reproduced: terms integrity (terms are derived from stored data and re-derived by the database; the reported ₦2,000 versus USD 10,000 case is a regression test), money parsing (`1,50` now refused), same-ledger checkpoint regression, duplicate non-demo treasuries, idempotency keys reusable across operations and collections, early `expired` classification, and unsafe local reset. Detail: D39, D40, [foundation.md](foundation.md).
- Terms V2 (D39) replaces D36: exact minor-unit entry in NGN, USD, GBP and EUR, integer rates with stated precision and direction, same 32-byte SHA-256 commitment (no contract change or deployment). V1 verification is byte-compatible and unchanged; the seed and every new collection use V2. Independent Python-generated vectors for all four currencies and rounding boundaries.
- Migrations `0003` and `0004` are forward-only; `0001` and `0002` untouched. Upgrade tested from the Prompt 12 schema, including a copy of the maintainer's real local database (their `.local/pglite` was not modified).
- Hygiene: `apps/web/AGENTS.md` (Next.js agent notes written by `next dev`) is now tracked; `@eslint/js` 10.0.1 replaces the deprecated 10.0.0; Node floor 22.13 (ESLint 10 requires it; `.nvmrc` previously said 22.12).
- Tests: `npm test` 97 (shared 66, database 31; previously 61). `npm run verify` passes in a clean copy after `npm ci`; `verify:deployment` 74 verified, 0 failed, 0 unavailable; production build and `/`, `/api/health` smoke test pass. Contract suites not rerun locally (no contract change; CI covers them).

## Prompt 12B four corrections (16 Dec)

- Event checkpoints no longer advance on unseen older events (`requestedCursor` continuation evidence, `backfillEvents`); grants are confirmed only by their own confirmed transaction (migration `0005`); canonical JSON rejects NFC key collisions and strict intent parsing refuses duplicate keys; local markers use exclusive no-follow creation. D41. Tests: `npm test` 107 (from 97); `npm run verify` and `verify:deployment` (74 verified) pass.
- Limitation: opaque RPC cursor order is trusted to the future adapter (D41).

## Prompt 13A design system (16 Dec)

- Original "meeting point" symbol and wordmark (SVG sources, favicon, light, dark and mono variants), semantic tokens, Manrope and Inter vendored under OFL, Lucide icons (`lucide-react` 1.93.0, ISC; the only new dependency). Component set, typed navigation, public, app and contribution-link shells, and the internal `/design` preview with a role-switchable collection overview (mobile and desktop) built from the synthetic fixture through `@keo/shared`. Detail: [design-system.md](design-system.md), D42.
- Checks: `npm run check` passes; `npm test` 107 plus 21 new web tests (`npm run test:web`); production build passes; `/design` returns 404 in production and 200 with `KEO_DESIGN_PREVIEW=1`; `/api/health` unchanged. Browser QA (built-in browser and headless Chrome): no horizontal overflow on any route at 320 to 1440 px, contrast sweep clean on product routes, keyboard checks of dialog, tabs, menu and amount validation.
- Limitations: no screen-reader session run; app destinations are labelled placeholders; release in the composition is simulated and says so; share uses the device share sheet or copies; no dark theme; no customer journey, authentication or chain calls. Tagline choice open (product.md versus the 13A brief).

## Prompt 13B brand, homepage and product explanation (17 Dec)

- Approved logo B1 implemented everywhere (public header and footer, app sidebar and mobile bar, symbol, app icon, favicon, design preview), generated SVG sources, retired concepts removed; tagline "Giving together, made simple." D43, [design-system.md](design-system.md).
- 13A corrections: estimate format with "What does this mean?" disclosure and the settlement asset on confirmation; terminology (Minimum contribution, Reached the minimum, People who contributed, Expected if everyone gives the minimum, Contribution status, Send funds to Nafiu, Below minimum, Awaiting contribution; payments attributed to the receiving member address); invitation copy "Contribute ₦2,000 or more"; share links from the configured or current origin with localhost, clipboard and share-cancel handling; role-aware viewer labels; control-border swatch contrast.
- New public pages: homepage, How it works, FAQ, customer demo `/demo` (organizer, contributor, recipient, visitor). Synthetic data, simulated actions, no chain calls, no authentication.
- Checks: see the Prompt 13B commit message and CI run for final results.
- Limitations: no screen-reader session; demo and app destinations remain simulated; no real sign-in; share links on localhost work only on this device; no hosting.

## Tooling

- Project-local Stellar CLI 30.0.1 at `.tools/bin/stellar` (git-ignored). Global CLI is 27.1.0 and is not used. Soroban Rust SDK 30.0.0 refuses plain `cargo build`; use `stellar contract build`.
- Node 24.7.0 installed (project needs 22.13 or later; `.nvmrc` pins 22.13). Rust 1.100.1 pinned by `rust-toolchain.toml` (global default `stable` left at 1.97.1; `rustup` self-updated to 1.29.3 while installing 1.100.1). JS SDK 17.4.0. Google Chrome installed (used by E4 automation).
- Checks: `npm run check` (format, lint, typecheck, docs links and IDs), `npm test` (shared and database), `npm run verify` (all offline checks and the build), `npm run test:experiments` (E3, E4/E5 including the Prompt 11 sponsor, E6 tests; run `npm ci` in `experiments/e4` and `experiments/e6` first) `npm run test:contracts` (`contracts/`: locked wasm build, hash check against `contracts/release.sha256`, then 49 Rust tests) and `npm run test:e7` (E7 historical: 17 tests), `npm run test:deployment` (17 offline verifier and evidence tests) and `npm run verify:deployment` (read-only Testnet check; needs network). CI runs all of them plus contract fmt and clippy; the `contracts` job downloads Stellar CLI 30.0.1, checks its SHA-256 and verifies the wasm hashes against `contracts/release.sha256`.
- Local state, git-ignored: `.tools/`, `experiments/e4/.local/` (sponsor key, logs), `.claude/settings.local.json` (commit and PR attribution disabled locally). Stellar identities `keo-e1` and `keo09b-{organizer,recipient,stranger,member1,member2}` are in `~/.config/stellar` (testnet only).

## Testnet accounts and balances (16 Dec 2026, end of Prompt 09B)

| Item                                                               | Identifier                                                 | Balance                                  |
| ------------------------------------------------------------------ | ---------------------------------------------------------- | ---------------------------------------- |
| Experiment account `keo-e1` (E6 treasury)                          | `GC724N5VIFPS6R5AGQH45SQACR2QTRGJFVML5LCCBNY353TAOZHESSD2` | 18.2975 USDC, 9914.2577 XLM              |
| E1 pot (cannot release)                                            | `CBDZN4JTFPKX6TA5PDNLS3TVFXBJGCTS55V5OKMETVT3LLVF2PFU5AXM` | 1.6425 USDC, unrecoverable               |
| Wallet from Touch ID run (E6 grant recipient)                      | `CDDUJ6Y6K5REUWXRJUYHDJUY34B4XRBLQ62V3RETROM3YJAI2GORDFQH` | 0.025 USDC, 0 XLM                        |
| Wallet from first automated run                                    | `CADKUSUTIXEHR4TA4DTDYMMDDLLYPMQNYKZJKCXW6SK2L53PP5RJU24M` | 0.015 USDC (virtual passkey gone)        |
| Wallet from failed first run                                       | `CDPL7KKPEFRDT7UHL6GJKORGGANZLVKTMULJ4DA2RK5I4Z26GWEYIRXM` | 0.02 USDC, stranded                      |
| Sponsor `GC7ZLFZRPVDTCYBIR6KCZFWA4MGHE2DJZXU4O3SBYGEL2ZTDYM6IX736` | key in `experiments/e4/.local/`                            | 9,998.0656949 test XLM (after Prompt 11) |
| Dorcas, Nafiu passkey wallets (Prompt 11)                          | `CDGAEZA2…4W7F`, `CBNUCIJQ…CEX7`                           | 0 XLM, 0 USDC                            |
| Prompt 11 pot "Nafiu's Wedding"                                    | `CDSAT4QDYWTDWHZNWDIT5WCKVXWY7SNZ2MQMDLW5VALFXOFORYXWDTOV` | 0                                        |

E7 pots A, B, C (`CC7WSKPS…4IUK`, `CBGHPYJT…4FXC`, `CDZRPBBT…2D4W`) hold 0; the E7 test recipient `GCBZ3BW3…UNOS` holds 11.1095678 KEOTEST and 0 USDC (the 0.05 USDC was returned to the treasury). Generated E7 keys were not saved.

USDC contract `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` (issuer `GBBD47IF…LA5`). Budget rule: no more faucet requests without need; the faucet allows one request per address every 2 hours.

## Blockers and open items

- No technical blockers. Passkey `accept`/`create` proven (D23 milestone met 16 Dec, ahead of 20 Dec).
- Built in Prompt 18: hosted PostgreSQL, durable leases and rate limits, canonical origin (`givewithkeo.com`). Not deployed: the domain and paid Render resources are planned for about 25 Dec.
- Treasury `keo-e1` holds 23.2975 USDC (20 Dec, after three live grants); a 5 USDC grant needs at least 25, so grants are refused until a faucet top-up.
- Prerequisites before M6: Render account and domain (about 25 Dec, [hosting.md](hosting.md)), funded hosted treasury (about 96 USDC more by 22 Dec, manual faucet). D26 architecture approved; `KEOTEST` factory not deployed.
- Optional: OpenZeppelin Relayer API key if Channels should replace the Keo sponsor (D18).

## Manual steps still required

- Confirm eligibility, solo or team, and register on DoraHacks ([hackathon.md](hackathon.md)).
- Faucet requests by 22 Dec (reCAPTCHA; only the maintainer can do them).
- Start the market-validation calls (17 to 26 Dec).

## Engineering follow-ups (independent findings, not yet implemented)

- Done in Prompt 16: continuation cursors stored apart from event ids and checked against real Testnet pagination.
- Open: the indexer worker credits every member's indexed payments, but an uncertain request's own status settles only when its member refreshes (totals are unaffected).

## Prompt 13C organizer experience and collection creation (17 Dec)

- Organizer screens for the labelled demo user Dorcas: `/home` (greeting, create action, needs-attention, recent, first-time empty state via `?demo=empty`), `/collections` (All, Organizing, Contributing, Receiving, Drafts), `/create` (four steps: Details, Contributions, Recipient, Review; save, resume at the furthest step, back, edit from review, discard), `/collections/[id]` (invitation, simulated acceptance, check code, activation, share), `/c/new-<id>` (collection-specific public preview, zero progress), `/invite/demo-...` (placeholder target of the demonstration invitation link).
- Money and terms: all arithmetic is `@keo/shared` (strict parsing, integer D08 rounding, demo rate snapshot from the 13A fixture). Locking calls a server action (`create/actions.ts`) that re-validates the raw inputs, re-derives the settlement amounts and builds a Terms V2 document with `deriveTermsV2` (factory field is the deployed Testnet factory; no chain call). Entry-currency changes ask the organizer to convert at the demo rate or re-enter; the symbol is never swapped silently. Lifecycle moves only through `transition()` (D32 to D34).
- Persistence boundary: drafts and simulated collections live in this browser's `localStorage` (`keo.demo.drafts.v1`, `lib/draft-store.ts`), versioned, shape-checked on read, revision-checked on write, terms read-only once the draft leaves `draft`. No server writes, no database migration, no secrets stored. The Terms V2 fingerprint shown is a demonstration: the private blinding is generated and discarded by the server action because nothing is persisted server-side. Replace the store with `@keo/db` calls when authentication lands; `Draft` in `lib/draft.ts` is the integration boundary.
- Simulated, not live: recipient acceptance, check code (derived from non-secret draft facts), network confirmation and activation are buttons labelled "Demonstration controls". No transaction, contract ID, hash or explorer link is created. Public and private links work only in the browser that created them; WhatsApp and share buttons open the device's own sharing and send nothing. K06 (invitation, acceptance, activation) and K05 (create) are NOT complete: they still need authentication, sponsor, chain and the real recipient screens.
- 13B corrections: demo perspective selector is a two-column grid on narrow screens, simpler demo intro, FAQ and homepage release rule restated per D04 without absolute guarantees, simulated-organizer label on the homepage group-chat view, "Minimum contribution" wording, redundant homepage disclosures trimmed, smaller mobile hero spacing, this handoff corrected.
- Limitations: no screen-reader session; the check-code and acceptance bridge is not the recipient's own interface (13D); seeded examples other than Nafiu's wedding have made-up counts and no detail beyond a summary; draft autosave is per browser; a stale second tab is refused rather than merged.

## Prompt 13D recipient and contributor journeys (17 Dec)

- 13C corrections: expected contributors keep the typed text and refuse 2.5 (never 25) with help; wording "Exact amount per person / Exact minimum per person"; "Recipient not selected"; invitation grammar without a name; roles are a set (organizing, contributing, receiving), listed once under All and under every applicable filter.
- Recipient: `/invite/demo-<id>-<round>` is the private invitation (organizer, purpose, recipient, rules, deadline, goal, what is agreed, who controls release per D04, what is checked where), accept, decline, take back unused approval, check code, and states pending, confirming, accepted (already used), revoking, revoked, declined, expired, replaced, cancelled, invalid, then the recipient overview (totals only, payout status, acceptance receipt). The 13C organizer "simulate acceptance" bridge is gone.
- Contributor: `/c/<code>` (totals only until joined), `/c/<code>/pay` (join with a name only, amount, review, result), `/c/<code>/receipt/<id>`. Fixed, Minimum, Flexible via `lib/participation.ts` over `@keo/shared` (guided bounds, classification, status); display currency never changes the USDC owed; exact settlement shown before confirmation; test USDC is distinguished from KEOTEST; duplicate submission, cancel, failure, pending and uncertain handled; returning contributors recognised in this browser.
- Organizer contributing: "Make my contribution" on an active collection and on the example wedding (`/collections/demo-wedding`, Dorcas is member 1 with her earlier ₦3,000; counted once, headcount unchanged). Fixture totals unchanged: 33.75 test USDC, ₦54,000, 20 payments, 19 contributors.
- Simulated, not live: the recipient's identity, the network outcome (chosen on screen), every payment and receipt (no transaction hash or explorer link exists), same-browser storage. Still needed live: authentication, sponsor, indexer and chain calls, real member addresses, release.
- Checks: see the Prompt 13D commit message and CI run. Limitations: no screen-reader session; the dev server on port 3000 serves a stale chunk for `(app)` routes until restarted; a production build runs on port 3100.

## Prompt 13D.1 targeted corrections (17 Dec)

- Root causes. (1) Organizer routes read a stored per-device mapping (`device.organizer`), which was empty for the example wedding, so the generic join form and the "Continue as Yusuf" control appeared and could write member 4 as the organizer. (2) The collections list and home used static fixture totals for the wedding and zeros for local collections; only the detail and landing pages used shared accounting.
- Fixes. `resolveIdentity` derives each perspective from the collection (the organizer is the fixture's member 1 or the collection's single organizer-kind member; the contributor can never resolve to the organizer's number); stored mappings are ignored and no historical payment is rewritten or reassigned; `continueAs` refuses the organizer perspective and the organizer's number; identities are never matched by display name. `liveProgress` and `withLiveProgress` feed list, home, detail and landing from the same `accountingFor` (fixture plus confirmed local payments once; baseline never mutated). Receipt attribution and the way back come from the payment's member, not the URL. The static `/demo` walkthrough now says it shows fixed figures and links to the interactive example.
- Payout wording (D04): `releaseRule` and `RELEASE_UNLOCK_NOTE` in `lib/present.ts` are used on the recipient, contributor, homepage and FAQ screens; only a successful positive payout unlocks later release.
- Wedding before and after Dorcas gives ₦5,000: ₦54,000 to ₦59,000, 33.75 to 36.875 test USDC, 20 to 21 payments, 19 contributors and 20 expected unchanged, Dorcas ₦3,000 to ₦8,000, Yusuf unchanged. List, home, detail and landing agree.
- Limitations: identities are simulated browser perspectives; an organizer who also opens the contributor link in a local collection becomes a second, separate member (not merged by name). Payments made under the old bug stay credited to member 4. No screen-reader session.
- Prompt 14 requirement: authenticated ownership and server-side authorization are mandatory. Bind the organizer and recipient to the signed-in account and the collection's on-chain organizer, derive the member from the account (never from a URL, form field or stored client mapping), authorize every receipt, history and payment read server-side, and replace the local draft and participation stores with `@keo/db`.

## Prompt 14 passkey accounts, ownership and persistence (17 Dec)

- Built: passkey sign-up and sign-in (`/sign-in`, discoverable, ES256, user verification required), sessions (HttpOnly cookie, hashed at rest, 7 days absolute and 3 idle, rotation, sign out and sign out everywhere), profile (`/profile`: name, passkeys, wallet "not set up yet", sign out), safe return after sign-in, CSRF and origin guard, rate limits, generic errors. Migration `0006_accounts` (D47). Signed-in `/home`, `/collections` and `/create` use account drafts on the server; locking terms creates an off-chain collection record (`/collections/<uuid>`, state invitation pending, nothing sent). `/c/<code>` with a real code shows only what the caller's roles allow; joining is account-based and only on an active collection. Signed out, the demonstration works as before and is never imported into an account.
- Ownership guarantees (tests: `packages/db/test/ownership.test.ts`, `apps/web/test/auth.test.ts`, `apps/web/test/account.test.ts`): roles come from the session and the collection rows only; another account, a same-name account, a tampered id or a guessed code sees 404; the organizer who joins her own active collection gets one member number, repeated and concurrent joins return it, nothing is double-counted; the organizer is never added or charged automatically; an invitation link does not make anyone the recipient.
- Bug found by the browser tests and fixed: Next.js bundles routes and pages separately, so each opened its own PGlite on the same directory (pages read stale data; a restart then failed). The handle and the rate limiters now live on `globalThis`. Also fixed: a refused sign-out request no longer clears the cookie; the account save label no longer says "on this device".
- Evidence. Automated: `npm run verify` (114 package and 97 web tests, experiments, deployment, build). Virtual authenticator (Chrome DevTools, not a real device): `npm run test:e2e`, 17 steps against the production build including restart survival, isolation, same-name accounts, account switching, cancel, safe return and 320 to 1440 px, also in CI. The maintainer reported Mac Touch ID registration and sign-in on localhost. Mobile biometrics remain untested. Hosted: not started (needs a domain decision).
- Limitations and risks: localhost only; a passkey made on localhost will not work on the hosted domain; no account recovery (losing every passkey loses the account in this test version); rate limits are per process and in memory; PGlite allows one server process per directory; self-collections cannot be locked yet; participation (payments) in account mode waits for the sponsor and indexer, so account collections show zero progress; no screen-reader session.
- Prompt 15 handoff: bind the pending `wallets` row to a smart account deployed with the account's ES256 credential (`passkey_credentials.public_key`, `cose_alg = -7`), keep sign-in separate from per-transaction signing, and build the sponsor and grant endpoints behind `requireSession` and `guardMutation`.

## Prompt 14A, Stage 2 (17 Dec)

D48 applies D3b with the original B icon to the app, favicon and [design system](design-system.md). The homepage and FAQ explain the three-language name. The collection stepper uses dedicated styles. Database startup prepares the validated local parent directory on a fresh install. Use a separate PGlite directory per server. Rules and Details reviewed on 17 Dec. Hosted integration, mobile biometrics and submission remain separate tasks.

## Prompt 15 passkey wallets, sponsor, grants and activation (17 Dec)

- Built (D49): migration `0007_chain` (wallet deployment evidence, `collection_offers`, acceptance and revocation evidence, check codes, recipient decline, activation only with a confirmed `factory.create`; treasury grant guard on INSERT and UPDATE with D19 limits). Server chain layer `apps/web/src/server/chain` (policy, RPC adapter, sealed envelopes, submission engine with recovery by hash, wallet, activation, grants) and routes `/api/wallet`, `/api/collections/<id>/chain`, `/api/approvals/<id>`, `/api/recipient-invitations`. UI: wallet and grant on Profile; invitation, acceptance, check code, withdrawal and opening on the collection page; real invitations at `/invite#<token>` (the demo route stays). Self-collections can be locked. Contributions stay disabled.
- Evidence. Automated offline: `npm test` (122 package, 110 web tests including the P11 byte-exact vectors and an in-memory chain: roles, wrong passkey, wrong origin, no user verification, replay, cancel, expiry, concurrent approvals, fee caps, rate limit, send outage and restart recovery, D34, self-collection, grants and floor). `npm run test:e2e` offline, 18 steps: invitation bind, single use, replacement and decline in separate browser contexts; network steps fail closed without configuration. Virtual authenticator on Testnet: `KEO_E2E_TESTNET=1 npm run test:e2e`, 22 steps, transactions in [deployment.md](deployment.md#app-journey-on-testnet-prompt-15-17-dec-2026), with screenshots at 375 and 1440 px and overflow checks. Real Touch ID in the app: not yet run (checklist below). Mobile biometrics: untested. Hosted: not started.
- Blocker: the treasury `keo-e1` holds 18.2975 USDC, below the D19 20 USDC floor, so every grant is refused (`GRANT_REFUSED`) until the maintainer funds it from the Circle faucet. Grants never gate acceptance or activation.
- Prompt 15A (D50) makes status reads passive. Use **Check again** for explicit recovery. An expired self-collection can accept its locked terms again before the deadline. The verifier includes both wallets, both pots and all eight app transactions.
- Limitations include localhost RP ID, per-process queues and rate buckets, and one PGlite directory per server. Live funded grant and hardware checks remain outstanding.
- Real Touch ID checklist (maintainer): put the three variables in `apps/web/.env.local` (see `.env.example`), `npm run build && npx next start -p 3000` in `apps/web`, open `http://localhost:3000` in Safari or Chrome, create two accounts (two browsers or profiles), set up both wallets on Profile, lock a collection as one, invite the other, accept with Touch ID, read the check code, confirm it, open with Touch ID, then record the collection page's transaction links.

## Prompt 16 live contributions, indexing and verification (19 Dec)

- Built (D51): migration `0008_contributions`; server `verify.ts`, `indexer.ts`, `reconcile.ts`, `contribute.ts`, `worker.ts` and `instrumentation.ts`; route `/api/collections/<id>/contributions` (GET passive; POST check, refresh, prepare, approve, cancel); join with an optional display name; `LivePayments` panel on the contribution link and the collection page (check status and proof, bounds by type, review with exact USDC and labelled estimate, passkey approval, payment states, receipts with explorer links, organizer-only exceptions).
- Evidence, offline: `npm run verify` passed (126 package and 127 web tests, experiments, deployment tests, build); `npm run test:e2e` 18/18 (offline mode); 13 contribution tests (tampering, wrong network, outages, D16 buckets, replay and restart, same-ledger pages, bounded scan windows, stalled and head cursors, gaps, lag and mismatch, Fixed/Minimum/Flexible bounds, roles and isolation, one open attempt, uncertain recovery credited once, unmatched, DB credit trigger, worker) and 3 DB cursor tests.
- Evidence, live read-only (19 Dec): `npm run verify:deployment` 106 verified, 0 failed. `npm run probe:index` indexed the factory from ledger 6,277,377 to the head (13 pots created, no gap, cursor differs from the last event id) and both Prompt 15 pots from their creation ledgers 6,296,078 and 6,296,082 (creation hashes match [deployment.md](deployment.md#app-journey-on-testnet-prompt-15-17-dec-2026)); indexed USDC 0 equals the live balance 0. The first probe found the 10,000-ledger scan window, which the fake RPC now models.
- Live funded journey (20 Dec): passed on Testnet with real Touch ID in Chrome; evidence in [deployment.md](deployment.md#live-funded-contribution-on-testnet-prompt-16-20-dec-2026). Fixed collection, 1.00 test USDC, wallet deploys, grant, accept, create, one guided payment (`8e9aaf23…959a466`), credited to member 1 in 5 s from signing, reconciled against the live balance, one send per request. An earlier built-in-browser attempt was abandoned (its pot was never created).
- Not done: live Flexible payments, a live release, hosting. (A second live member and a live Minimum payment were done 20 Dec.)
- Panel findings from that view fixed 20 Dec (stale "opens once checked" notice after full payment; doubled bracket in estimates).
- Payments panel viewed with the live paid state at 375 px (a 375 px frame in Chrome, no horizontal overflow) and 1440 px; screenshots are local only (`.local/`, git-ignored), not committed.
- Product gaps found live: fixed on 20 Dec: the organizer view now shows a copyable contribution link `/c/<code>` for an open collection (the live run had to read the code from a database copy), and the opened-collection card no longer says paying in is unavailable. The draft review step now names the signed-in account instead of the demo "Dorcas" and no longer says acceptance is unavailable. Still open: the built-in browser can lose passkey support for localhost (use Chrome).

## Release (payout) flow (20 Dec, D53)

- Built: `apps/web/src/server/chain/release.ts` (prepare, approve, settle, refresh, cancel, passive view), actions `release-prepare`, `release-approve`, `release-cancel`, `release-refresh` on `/api/collections/<id>/contributions`, a "Send to the recipient" panel (`ReleasePanel`) inside the payments panel with the D04 reason, the exact amount and recipient, passkey approval and payout receipts with explorer links. Error codes `RELEASE_NOT_ALLOWED` and `NOTHING_TO_RELEASE`.
- Evidence, offline only: 5 release tests against the fake chain (call policy; organizer before the deadline, member and recipient refused; whole balance to the recipient, indexed once and reconciled; zero balance refused; late funds by a member after the first payout; anyone after the deadline; balance change withdraws unsigned; fee over the cap refused before sending; an in-flight release blocks another). `npm run check`, `npm test` (126 package, 134 web), the web build and `npm run test:e2e` 18/18 passed.
- Live (20 Dec): the organizer released 2.50 test USDC from "Live minimum pot" to its recipient with real Touch ID, tx `6204d41c…4cf6548e`, fee 14,675 stroops, pot balance 0, indexed once and reconciled ([evidence](deployment.md#live-release-payout-on-testnet-d53-20-dec-2026)). Found live and fixed: the release card showed a stale balance before "Check now".
- Not done: a live release by a non-organizer (after the deadline or for late funds); the release panel has a Testnet-mode e2e step for the empty pot only (panel copy, no Review button, `NOTHING_TO_RELEASE` 409, outsider 404, forged approval 404); a funded, passkey-approved release in the browser has a step too (`KEO_E2E_GRANT=confirmed`: grant, join, pay 2.00, release, check payout and zero balance) that is NOT yet verified end to end: three confirmed-grant runs on 20 Dec reached the payment screen but the first two never opened the approval (the panel ignores a click while a check is still running; the step now waits for the check), and a fourth run was refused by the daily grant limit (3 per connection, D19, not lowered). Re-run it after the limit resets; until it passes, the live run is the only evidence for a funded release in the browser.

## Prompt 17 payout reliability and verification (20 Dec)

- Rules and Details re-read 20 Dec in the browser (direct fetch refused with 405): unchanged; deadline 29 Dec 21:00 WAT.
- Fixed (D54): the payments and release panels share one action lock; a click during a check is no longer ignored (conflicting buttons are disabled, a status line names what is running, a wallet's first payment says it can take up to a minute). Two concurrent approved releases could both send (shown by a test before the fix); release prepare and approve now run one at a time per collection. "Check now" settles any participant's unfinished release by its hash; others see when a release is in flight. The release card shows who receives the money, received in total, already sent, in the collection now, and what happens to late funds. The e2e uses a held-back check request instead of fixed waits; `KEO_E2E_PORT` overrides port 3200.
- Probe: `npm run probe:index` reports received, released and remaining per pot with the production accounting (it used to add payouts to the indexed total); covers the two Prompt 16 pots. Deployment verification covers the Prompt 16 pots and transactions (`app16` evidence).
- Evidence: `npm run check`; `npm test` 126 package and 142 web tests; `npm run test:deployment` 19; `npm run verify:deployment` 138 verified, 0 failed; e2e offline 18/18; Testnet e2e with a virtual authenticator 22/22 (grant refused live). Live results and transactions: [deployment.md](deployment.md#prompt-17-verification-and-testnet-e2e-20-dec-2026). No new live payment or release: blocked (below).
- Blocked: the treasury holds 23.2975 USDC, so a 5 USDC grant would breach the 20 USDC floor and is refused; the funded `KEO_E2E_GRANT=confirmed` step stays unverified. The remaining funded wallets are the maintainer's Touch ID wallets (organizer `CAIVAH…VIDRUC` 5.00, member 2 `CCSOZT…5HB7AB` 4.00 test USDC), so scenarios A to C need physical approval.
- Manual checklist (maintainer; Chrome with Touch ID; `npm run build`, then `cd apps/web && KEO_PGLITE_DIR=.local/live16 npx next start -p 3100`; open `http://localhost:3100`):
  - C, any time: sign in as "Tunde Chrome", open "Live minimum pot", pay 1.00, then (still Tunde) Check now, Review sending (reason: sent once already), Approve. Expect: the organizer's wallet (the recipient) +1.00, pot 0, payouts 2.
  - A, before 22 Dec 12:00 WAT: as "Dorcas Chrome" create a Fixed 1.00 collection with the recipient account used for "Live test pot 2" as recipient; that account accepts; "Tunde Chrome" joins and pays 1.00; Dorcas releases. Expect: only the recipient wallet `CCHSEC…ELHQYX` gains 1.00.
  - B, after 22 Dec 12:00 WAT: on "Live test pot 2" (holds 1.00, no payout yet), the recipient account (not the organizer) presses Check now, Review sending (reason: closing date passed), Approve. Expect: recipient +1.00, pot 0.
  - After each: copy the hashes from the payout receipts; then ask a session to add them to a new evidence file and rerun `npm run verify:deployment`. After a faucet top-up to 25 USDC or more: `KEO_E2E_TESTNET=1 KEO_E2E_GRANT=confirmed npm run test:e2e`.
- Found: an orphaned `next-server` from an earlier run held port 3200 (left running; stop it by hand if not needed).

## Prompt 18 hosting readiness (21 Dec)

- Rules and Details re-read 21 Dec in the browser: rules last updated 9 Dec, unchanged; deadline 29 Dec 21:00 WAT; "a live link works too". Paid hosting does not conflict with them.
- Built (D55 to D58, [hosting.md](hosting.md)): `pg` adapter behind `SqlClient` (fails closed, explicit TLS, bounded pool and timeouts, exact `int8`); advisory-locked migrations and `npm run db:migrate:hosted`; migration `0009_coordination` (leases with fencing tokens, durable rate windows); leases replace every per-process queue (signer, recover, wallet, collection, request, contribution, release, grant, indexer); proxy-aware client key; `KEO_SPONSORSHIP` and `KEO_GRANTS` switches (`PAUSED`); Next 16 `proxy.ts` host canonicalisation; security headers; `/api/health/ready` and `/api/health/client`; SIGTERM drain; [render.yaml](../render.yaml); CI PostgreSQL 18 service. Release review explains the whole-balance release; receipts show the confirmed amount and, when different, the reviewed amount.
- Evidence, local (21 Dec, PostgreSQL 16 on this machine): `npm run verify` passed (132 package and 147 web tests on PGlite, where 5 PostgreSQL-only cases skip; experiments; deployment tests; build) and `npm run test:pg` passed all 135 package and 149 web tests on PostgreSQL, including two independent pools (no lease overlap, migrations once, shared limits), a child process killed with SIGKILL while holding a lease (taken over after expiry), restart persistence, two "processes" deploying wallets with one sponsor (no reused sequence) and approving releases at once (one sends). Control: with the database lease disabled those two cross-process tests fail (sequence reuse, two releases sent). Browser e2e 18/18 offline on PGlite and 18/18 with the app on PostgreSQL (`KEO_E2E_DATABASE_URL`). Hosted-mode production build against PostgreSQL: health and readiness OK; `www` and `*.onrender.com` 308 to `https://givewithkeo.com`; writes on other hosts 421; foreign Origin 403; forged `X-Forwarded-For` does not change the key; per-client limit 429 while another client passes; headers including HSTS present; SIGTERM drained and closed the pool in about 1 s; restart kept data and migrations were a no-op; indexer read live Testnet under its lease (31 factory pots). `npm run verify:deployment`: 138 verified, 0 failed. Memory about 190 MB idle, 245 MB peak under 64 concurrent page loads: 512 MB is adequate.
- Not deployed. The domain was unregistered on 21 Dec ("No match" at the .com registry); purchase and paid Render activation are planned for about 25 Dec (maintainer). Nothing hosted is verified until the [activation checklist](hosting.md#activation-checklist-25-dec) passes.
- Still open from Prompt 17 (physical, maintainer): scenarios A (distinct organizer, contributor and recipient; before 22 Dec 12:00 WAT), B (non-organizer release after the deadline) and C (late contribution then non-organizer release), checklist in the Prompt 17 section above, run locally with Touch ID. Treasury `keo-e1` holds 23.2975 USDC (checked 21 Dec 22:19 WAT), below the 25 needed for a grant, so the funded `KEO_E2E_GRANT=confirmed` run stays blocked.
- Found: port 3200 is still held by the orphaned `next-server` from Prompt 17 (left running; e2e used `KEO_E2E_PORT=3210`).

## Prompt 19 product refinement, UX and accessibility (21 Dec)

- Rules and Details re-read 21 Dec in the browser: unchanged.
- Payment safety (interface only; no contract, financial rule, authorization or idempotency change): a connection lost after a passkey approval used to read as a plain error with the payment form still offered; it is now an unknown outcome that blocks a new payment until the same request is checked (contributions and releases). Load failures can be retried, a refused wallet approval keeps its reason on screen, closed collections say so.
- Link page: a contributor now sees who organizes, who receives, what is asked, the total and the closing date before signing in (D59).
- Also: Activity lists the account's own payments and its collections' payouts with network links (it was a placeholder); collection page shows contributors, progress and a two-column desktop layout; amounts have thousands separators; filter labels no longer break inside words; homepage chip no longer covers the last row; copy that said accounts and payments were "still being built" and unsupported "Most popular" badges removed.
- Evidence, local: `npm run check`; 134 package and 151 web tests on PGlite (5 PostgreSQL-only skips), 137 and 153 with none skipped on a throwaway PostgreSQL 15; experiments 42; deployment tests 19; build; `npm run test:e2e` 18/18 (virtual authenticator, offline); new `npm run test:ui` 10/10 (seeded data, scripted payment answers, also in CI). `integrity.test.ts` crashed once while three suites ran at the same time and passed in every later run.
- Not verified: Touch ID, a physical phone, a screen reader, signed-in screens in Safari, live Testnet payments or releases with the new panels, anything hosted. Nothing was sent to Testnet.
- Still open (maintainer): Prompt 17 scenarios A (before 22 Dec 12:00 WAT), B and C, and the funded `KEO_E2E_GRANT=confirmed` run (treasury 23.2975 USDC when last checked, 25 needed). Its link step was updated for the new link field but has not been run.

## Next task

Independent review of Prompt 19, then Prompt 20, to be decided by the maintainer. External, about 25 Dec: buy the domain, activate Render and run the [activation checklist](hosting.md#activation-checklist-25-dec), then record the hosted evidence. Before that: the Prompt 17 physical scenarios A to C and a treasury top-up for the funded e2e. Do not start the `KEOTEST` factory, E8 or E9 before approval.
