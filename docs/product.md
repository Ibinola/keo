# Keo product summary

Repo-side summary of the approved product document (a private planning document kept by the maintainer; its decisions are mirrored here and in [decisions.md](decisions.md)). Simulated UX prototype: <https://claude.ai/artifact/5gETUFDUivKeYrnw9fPp5s>. The prototype uses pretend money and is not an implementation.

## Definition

Keo is a mobile-first web app for collecting, tracking and safely delivering group contributions. Tagline: "Giving together."

Name: Keo (said KEH-oh, a brand choice) is inspired by the words for gift in Hausa (Kyauta), Yorùbá (Ẹ̀bùn) and Igbo (Onyinye). Native-speaker confirmation that "keo" carries no unwanted meaning is a pre-launch action and is still open.

## Problem, audience, value

Groups collect money by bank transfer and memory: the organizer's personal account holds the money, the paid list is kept by hand, chasing is public, and members abroad are left out.

Audience, in order: Nigerian friends and family groups (weddings, birthdays, burials), especially with members abroad; then alumni associations, religious communities, town unions and estate associations. Nigeria is the initial focus; the design does not assume it.

Value: one shareable link, automatic contribution matching, visible progress, flexible contribution rules, participation from home and abroad, funds restricted to the intended recipient, plain language.

Market research is genuine and verifiable only. No interviews, adoption numbers or testimonials exist yet; none may be invented. See the validation plan in [hackathon.md](hackathon.md).

## Roles and primary journey

| Role      | Example                               | Does                                                     |
| --------- | ------------------------------------- | -------------------------------------------------------- |
| Organizer | Dorcas                                | Creates the collection, confirms the recipient, releases |
| Recipient | Nafiu (groom)                         | Accepts the invitation, receives the payout              |
| Member    | Benard (Lagos), Yusuf, Assad (London) | Joins by link, contributes, sees own receipt             |

Journey: Dorcas drafts a collection, invites Nafiu, Nafiu accepts, Dorcas confirms and activates, the link goes to the group, members join and contribute, the list updates itself, a WhatsApp summary is shared, the pot is released to Nafiu, receipts link to the explorer.

## Contribution types

Chosen at creation, locked at activation.

|                 | Fixed                                    | Minimum (default)                                         | Flexible                         |
| --------------- | ---------------------------------------- | --------------------------------------------------------- | -------------------------------- |
| Rule            | Exactly the set amount                   | At least the minimum; more is welcome                     | Any positive amount              |
| Expected figure | Amount x expected members                | Minimum x expected members (baseline)                     | Amount raised                    |
| Statuses        | Awaiting, Partially paid, Paid, Overpaid | Awaiting contribution, Below minimum, Reached the minimum | Not yet contributed, Contributed |
| Shared summary  | May show amounts                         | Names and totals only                                     | Names and totals only            |

Voluntary contributors are never described as owing money.

## Goals

An optional fundraising goal is separate from individual rules. Fixed shows participation and expected total. Minimum shows participation, baseline and optional goal. Flexible shows amount raised, contributor count and goal progress if a goal exists. Goals can be exceeded and never block release.

## Recipient acceptance

The pot is deployed only after the recipient accepts on their own device and the organizer confirms a check code, so no payment address exists earlier. Acceptance and check codes confirm control of an account, not legal identity. The recipient's acceptance is recorded on-chain through the Keo factory where proven (D23); otherwise it is an app-level record and is described as such. Recipient losing access to their account is a disclosed limitation.

## Membership and visibility

Open invitation link plus an expected member count. Keo names only people who joined; it cannot name people it has no record of. Organizers see every amount. Contributors see their own receipt. The recipient sees names and the payout. Anyone opening the contribution link sees the organizer's and recipient's display names, what is asked and the total (D59); never a contributor or an individual amount. Shared Minimum and Flexible summaries leave out individual amounts but keep totals, counts and display names. Underlying Stellar transactions may still be publicly readable; Keo makes no anonymity claim.

## Currency

Settlement is in a Stellar testnet asset (intended: Circle test USDC). NGN, GBP, USD and EUR are display estimates only, set per viewer. Real collections use a daily reference rate and show its date and source; one test USDC is shown as one US dollar (D73). For Fixed and Minimum, the organizer enters a local amount that is converted once to the asset at activation, with the entered amount preserved. For Flexible, the asset amount is set when each contributor confirms. No live fiat settlement, conversion or cash-out, and no guaranteed rate. A member number shows which address paid, never a verified payer identity. Money uses integer base units (see [decisions.md](decisions.md), D08).

## Boundaries (not in the hackathon build)

Real money, mainnet, bank or card payments, naira or pound payments, withdrawals, refunds, recurring contributions, rotating savings, multiple recipients, trustee-managed funds, full multilingual screens.
