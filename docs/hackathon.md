# Stellar Hacks: Full Orbit

Rules were last updated 9 Dec 2026 and re-read on 15 Dec 2026. Official rules always take precedence over this page. Re-verify at each gate.

## Official links

- [Details](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail)
- [Rules](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules)
- [Resources](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/resources)
- [Ideas](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/ideas)

## Submission requirements

- Register on DoraHacks and submit a project before the deadline. The DoraHacks countdown is the official clock.
- Public source repository, something that runs on Stellar testnet or mainnet with contract IDs or transaction hashes, and clear run instructions or a live link. A demo video is optional.
- Only work done during the submission period (14 to 29 Dec 2026) is scored. The repository as it stands at the deadline is judged.
- Original work, or third-party code used under its licence. No malware, exposed secrets or private keys, rights infringement.
- Official deadline 29 Dec 2026, 21:00 WAT. Internal target 18:00 WAT.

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

Each claim needs evidence a judge can reproduce. Nothing below exists yet.

- [ ] Factory and pot contract IDs and deployment hashes.
- [ ] Hashes for a payment, a top-up, a direct transfer, a failed early release and a release.
- [ ] Payments matched to members (indexer test and event samples).
- [ ] Recipient-only payout (contract tests, failed-call log, release hash).
- [ ] Passkey sign-up and sponsored fees (fee payer visible on the transaction).
- [ ] Three contribution types (E2E test names, short recording).
- [ ] CI run and test counts.

## Submission checklist

- [ ] DoraHacks registration, one account.
- [ ] Public repository, MIT licence, third-party licences checked.
- [ ] README with a "What is real" table.
- [ ] `.env.example` without values; secret scan clean.
- [ ] One documented demo command that works from a fresh clone on Node 22.12.
- [ ] Hosted testnet link working.
- [ ] Fresh-clone run by a second person.
- [ ] Test results (CI link).
- [ ] Known limitations listed.
- [ ] Market-validation notes, or a statement of how many conversations took place.
- [ ] Optional two-minute demo video.
- [ ] Submitted before 18:00 WAT on 29 Dec, then the page checked.

## Demo requirements

- Judge journey: sign up with a passkey, get test funds, open the seeded wedding collection or create one and accept it as the recipient, contribute under the Minimum rule, see the list update within 30 seconds, copy the summary (no amounts), watch a stranger's early release fail, release as the organizer, open the receipt on the explorer.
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

Every simulated, test-only, unfinished or unsupported feature is labelled in the README and in the app's "About this demo". The Claude-built prototype is simulated. No fabricated hashes, contract IDs, URLs or progress. The fallback test asset is never called USDC. Testnet only.

## Delivery gates (internal)

| Gate    | Date              | Condition                                                                                                         |
| ------- | ----------------- | ----------------------------------------------------------------------------------------------------------------- |
| 1       | 17 Dec            | E1 to E7 done (E6 technical validation only); architecture, payment, auth, fee and funding paths chosen           |
| Funding | by 22 Dec         | Test funds accumulated for the seed and judge wallets (operational part of E6)                                    |
| 2       | 24 Dec            | Judge journey works end to end on testnet; otherwise drop Should and Stretch items. E8 starts only if this passes |
| 3       | 27 Dec            | Feature freeze: fixes, documentation, seed, video only                                                            |
| Submit  | 29 Dec, 18:00 WAT | Clean-clone run, then submit                                                                                      |

## Market validation plan

5 to 8 people who organized a group contribution in the past year, at least 2 with members abroad. Calls 17 to 26 Dec, dated first-name or initials-only notes with consent, quotes only of what was said. The README states the real number of conversations.
