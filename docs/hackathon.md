# Stellar Hacks: Full Orbit

Rules were last updated 9 Dec 2026. Rules and Details were last read in the browser on 27 Dec 2026, unchanged. Official rules always take precedence over this page. Re-verify at each gate.

## Official links

- [Details](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail)
- [Rules](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules)
- [Resources](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/resources)
- [Ideas](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/ideas)

## Submission requirements (official)

- Register on DoraHacks and submit a project (BUIDL) before the deadline. The DoraHacks countdown is the official clock; late submissions are not accepted.
- Public GitHub, GitLab or Bitbucket repository with full source and a README saying what it does, who it is for and how to run it. Anything unfinished or mocked must be said.
- Something that runs on Stellar testnet or mainnet, with contract IDs or transaction hashes judges can verify.
- A "How to run" section in the README or AGENTS.md: setup steps, environment variables (no secrets) and the one command that starts the demo. A live link also works. A demo video is optional.
- Only work done during the submission period (14 to 29 Dec 2026) is scored. The repository as it stands at the deadline is judged. Neither page forbids changes after submitting or mentions editing the entry, so a change counts only if it is on `main`, the branch a judge clones, by then.
- Original work, or third-party code, assets and services used under their licences. No malware, exposed secrets or private keys, rights infringement. Submissions are public; SDF receives a non-exclusive licence to show them.
- Official deadline 29 Dec 2026, 21:00 WAT (the page shows 20:00 UTC). Fewer than ten eligible submissions means remaining prizes are not awarded.

## Internal decisions (ours, not official)

- Internal submission target 29 Dec, 18:00 WAT, a 3-hour buffer.
- A "How Keo was built" statement, naming the AI coding tools, in the README and submission text. The rules do not require it; we state it because misrepresentation is grounds for disqualification and honesty is a project principle.
- Testnet only; MIT licence; a "What is real" table; one-command fresh-clone demo without maintainer credentials; hosted link in addition.

## Judging

| Criterion       | Points |
| --------------- | ------ |
| Working product | 30     |
| Innovation      | 25     |
| Market fit      | 25     |
| Code quality    | 20     |

Judges clone, build and run submissions and check on-chain references. Claims judges cannot confirm count as not done. Ties go to the higher Working product score. Hidden or misleading content, fake or borrowed on-chain evidence, and multiple accounts are grounds for disqualification.

## Eligibility checklist (Sections 3 and 7)

This is a personal checklist. Every item stays unconfirmed until the participant confirms it. It records no personal information.

Section 3, entering (both at entry and when a prize is paid):

- [ ] At least 18 and of age of majority where I live.
- [ ] Not a citizen of, located in, or ordinarily resident in Cuba, Iran, North Korea, Syria, Russian-controlled regions of Ukraine (Crimea, so-called Donetsk and Luhansk People's Republics) or another comprehensively sanctioned country or region.
- [ ] Not on, or owned or controlled by anyone on, US Treasury SDN or other US, UN, EU or UK sanctions or restricted-party lists.
- [ ] Not living where receiving or holding cryptocurrency is illegal or needs a licence I lack.
- [ ] Not an employee of SDF, a Stellar Hacks team member, a judge, or an immediate family or household member of any of them.
- [ ] Taking part breaks no agreement with an employer or anyone else.
- [ ] If a team: every member meets all of the above.

Section 7, before any prize is paid:

- [ ] A named payee (the solo entrant, or one team member).
- [ ] Payee can pass Didit identity verification: government photo ID, live selfie matched to it, sanctions, politically-exposed-person and watchlist screening, possibly device and location checks.
- [ ] Payee confirms every team member meets Section 3.
- [ ] Payee controls a Stellar account for payment (an exchange address needs the correct memo) and can supply tax forms (W-9 or W-8BEN).
- [ ] Steps above completed within 14 days of notice, or the prize is forfeited.

Other:

- [ ] Registered on DoraHacks with one account only (not done; registration is not part of repository setup).
- [ ] Solo or team decided.

## Evidence checklist

Each claim needs evidence a judge can reproduce. Experiment evidence (E1 to E7) is not product evidence.

- [x] Factory and pot contract IDs and deployment hashes ([deployment.md](deployment.md); read-only check `npm run verify:deployment`, 16 Dec).
- [x] Hashes for payments, a later payment and payouts ([README](../README.md#evidence-on-stellar-testnet)); direct transfer and refused early release in [deployment.md](deployment.md).
- [x] Payments matched to members (indexer tests; member numbers in the recorded events).
- [x] Recipient-only payout (contract tests, refused early release, release hashes).
- [x] Passkey sign-up and sponsored fees (fee payer visible on each transaction).
- [ ] Three contribution types: tests for all, public payments for Fixed and Minimum only.
- [ ] CI run on the final commit. Local counts: [submission review](submission-review.md#test-results).

## Submission checklist

- [ ] DoraHacks registration, one account.
- [ ] Public repository with this work on `main`; MIT licence; third-party licences checked.
- [x] README with a "What is real" table.
- [x] `.env.example` without values; secret scan clean on 23 Dec (repeat on the final commit).
- [x] README "How to run": setup steps, environment variable names, the one demo command.
- [ ] "How Keo was built" statement in the README (done) and the submission text.
- [x] One documented demo command that works from a fresh clone on Node 22.13.
- [ ] Hosted testnet link: works, but needs an invitation. Judge access is undecided.
- [ ] Fresh-clone run by a second person.
- [ ] Test results (CI link).
- [x] Known limitations listed (README).
- [ ] Market-validation notes, or a statement of how many conversations took place.
- [ ] Optional two-minute demo video.
- [ ] Submitted before 18:00 WAT on 29 Dec, then the page checked.

## Open blockers (23 Dec 2026)

1. **Judged branch.** `main` lacks the redesign, beta, demo and lifecycle work, and the repository is judged as it stands at the deadline. Procedure: [submission review](submission-review.md#release-procedure-proposed-nothing-done).
2. **Maintainer only.** DoraHacks registration, eligibility, solo or team, market conversations, a clean-clone run by a second person, submission text.
3. **Judges cannot run the real flow alone.** `npm run demo` is simulated by design; the beta needs an invitation and its treasury can fund one more person. See [judge access](submission-review.md#judge-access).
4. **Testnet prices can rise again.** Keo then refuses instead of overpaying ([network fees](network-fees.md)).

## Demo requirements

- What `npm run demo` delivers (D66): a simulated run in which one person plays organizer, recipient and contributor, plus the recorded transactions.
- Original target, not met: sign up with a passkey, get test funds, open the seeded wedding collection or create one and accept it as the recipient, contribute under the Minimum rule, see the list update within 30 seconds, copy the summary (no amounts), watch a stranger's early release fail, release as the organizer, open the receipt on the explorer.
- Each judge session is isolated (D10 in [decisions.md](decisions.md)).
- Seed fixtures: the table below.

### Seeded wedding scenario (expected test fixture, not evidence of transactions)

Organizer Dorcas, recipient Nafiu. Type Minimum. 20 expected and registered members. Minimum 2,000 naira equivalent. Illustrative rate 1,600 naira per USDC. Benard is spelled Benard.

| Contributor                                                       | Naira equivalent | Test USDC   | Payments              |
| ----------------------------------------------------------------- | ---------------- | ----------- | --------------------- |
| Benard                                                            | 2,000            | 1.25        | 1                     |
| Assad (London, shown in pounds)                                   | 10,000           | 6.25        | 1                     |
| Yusuf                                                             | 5,000            | 3.125       | 2 (2,000, then 3,000) |
| Segun                                                             | 4,000            | 2.5         | 1                     |
| Dorcas, Kunle, Damilola                                           | 3,000 each       | 1.875 each  | 1 each                |
| Emeka, Tobi                                                       | 2,500 each       | 1.5625 each | 1 each                |
| Chidi, Ngozi, Aisha, Funke, Halima, Ifeoma, Zainab, Uche, Ibrahim | 2,000 each       | 1.25 each   | 1 each                |
| Obinna (direct transfer from another wallet)                      | 1,000            | 0.625       | 1                     |
| Hauwa                                                             | 0                | 0           | 0                     |

Expected results: 20 members, 19 contributors, 18 meeting the minimum, 1 below it (Obinna), 1 yet to contribute (Hauwa), 20 payment transactions, 54,000 naira equivalent, 33.75 test USDC against a 25 USDC baseline. Tests must compute these from the rows.

## Honest disclosure policy

Every simulated, test-only, unfinished or unsupported feature is labelled in the README and in the app's "About this demo". The Claude-built prototype is simulated; it was created on 15 December 2026 at 21:30 WAT, inside the submission period, and is a design reference only. No fabricated hashes, contract IDs, URLs or progress. The fallback test asset is never called USDC. Testnet only.

## Delivery plan (internal, set at gate 1 on 16 Dec)

Gate 1 passed on 16 Dec: architecture confirmed ([architecture.md](architecture.md)), scope frozen ([requirements.md](requirements.md)). Each milestone ends with `npm run check`, tests in CI, and a progress update.

| Milestone       | Dates     | Delivers                                                                                                                     | Accepted when                                                                                            |
| --------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| M1 K07          | 17–18 Dec | `contracts/factory`, `contracts/pot`; `packages/shared` money and terms hash (D24)                                           | Contract acceptance tests 1 to 10 pass in CI; factory and a pot deployed on testnet with hashes recorded |
| Security 1      | 18 Dec    | Review of contracts against D04, D20, D22                                                                                    | No open finding on authorization, redirection or arithmetic                                              |
| M2 K02, K03     | 18–20 Dec | Next.js app shell at 360 px, passkey sign-up, sponsor with the factory allowlist; passkey `factory.accept` proof (D23)       | Sponsored passkey wallet on testnet; proof run recorded, or the D23 fallback is chosen by 20 Dec         |
| M3 K05, K06     | 19–20 Dec | Draft, invite, acceptance, check code, activation, pot verification                                                          | Two-browser E2E creates a registered pot; unaccepted or counterfeit pots are refused                     |
| M4 K08–K11      | 20–21 Dec | Join, member numbers, guided payments for three types, indexer with cursors, accounting                                      | Replay and restart tests pass; a guided payment is matched within 30 s                                   |
| Funding         | by 22 Dec | Treasury funded for the canonical run and grants (maintainer, manual faucet)                                                 | Treasury balance recorded in progress.md                                                                 |
| M5 K12–K18, K04 | 21–23 Dec | Dashboard, display estimates, release, receipts, WhatsApp summary, explorer links, unassigned payments, durable grants (D25) | E2E of the judge journey on testnet; grant timeout test never double-grants                              |
| M6 K19, D26     | 22–23 Dec | `npm run demo`, seeded wedding scenario, PGlite, hosted deployment, judge session pool                                       | Seed results equal the expected figures below; fresh clone runs with no maintainer credentials           |
| Gate 2          | 24 Dec    | Integration checkpoint and Security 2 (sponsor, grants, secrets scan)                                                        | Judge journey works hosted and from a fresh clone; otherwise conditional items are dropped               |
| Conditional     | 24–26 Dec | Only if gate 2 passed: requirements.md conditional list in order                                                             | Each item tested or not started                                                                          |
| Gate 3          | 27 Dec    | Feature freeze; K20 in CI, K21 disclosure, README evidence                                                                   | Only fixes, documentation, seed and video after this                                                     |
| Submit          | 28–29 Dec | Fresh-clone run by a second person, submission text, optional video; submit by 18:00 WAT on 29 Dec                           | DoraHacks page checked after submission                                                                  |

**Scope-cut triggers.** M1 not accepted by 19 Dec: drop every conditional item and K22. Passkey acceptance unproven on 20 Dec: stop and ask the maintainer; no weaker fallback without approval (D23). Matching not working by 22 Dec: freeze UI scope to the Minimum type end to end, then add Fixed and Flexible. Treasury not funded by 22 Dec: hosted grants and the canonical run use the labelled `KEOTEST` asset, disclosed. Hosting not live by 26 Dec: submit the fresh-clone path plus a recorded video, disclosed. Gate 2 failed: only fixes until submission.

## Test funding (operational E6, due 22 Dec)

Historical plan. The beta has its own treasury now; its state is in [progress.md](progress.md).

Treasury on 16 Dec: 18.2975 USDC, below the 20 USDC floor (D19), so grants are refused today. Proposed need with D26: 20 floor + 33.75 for one canonical Circle USDC wedding run (returned to the treasury after release) + about 12 grants of 5 USDC = about 114 USDC, so about 96 more, or roughly five faucet requests (20 USDC each, one per address every 2 hours, behind reCAPTCHA). Only the maintainer can make them. Seeded members are funded separately from grants (Assad pays 6.25 USDC, more than one grant). No faucet request has been made for this plan.

## Judging map

| Criterion            | How the MVP earns it                                                                                                                                                                                             |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Working product (30) | Hosted link and one-command fresh clone; the full wedding journey on testnet with our own contract IDs and hashes                                                                                                |
| Innovation (25)      | Per-member muxed W addresses on one pot with no deposit function (Protocol 30); recipient-only release with public late-fund release; passkey wallets with sponsored fees; factory registry for pot authenticity |
| Market fit (25)      | Nigerian group contributions with members abroad; three contribution types; privacy-aware WhatsApp summaries. Market evidence is limited to the real conversations recorded below                                |
| Code quality (20)    | Contract acceptance tests, integer money in shared logic, replay-safe indexer, CI with pinned toolchain, documented decisions                                                                                    |

## Market validation plan

5 to 8 people who organized a group contribution in the past year, at least 2 with members abroad. Calls 17 to 26 Dec, dated first-name or initials-only notes with consent, quotes only of what was said. The README states the real number of conversations.
