# Collection lifecycle: cancel, duplicate, archive and closing

How a collection moves, what each action may do and why (D67, D68). The state machine itself is in [architecture.md](architecture.md#collection-lifecycle) and `packages/shared/src/lifecycle.ts`; it did not change.

## Three separate questions

One label cannot say everything, so Keo keeps three facts apart.

| Question                     | Values                                                                                             | Where it comes from                                     |
| ---------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Where is the collection?     | Draft, Awaiting recipient, Not open yet, Accepted, Ready to open, Opening, Open, Closed, Cancelled | Stored state, plus the closing date read at that moment |
| What about the money?        | Paid out, an amount to send, being confirmed, balance being checked                                | Indexed events, the last balance check, unsettled steps |
| Did this person put it away? | Archived                                                                                           | `collection_archives`, one row per person               |

The words follow the steps ([D82](decisions.md)): the recipient **accepts**, the organizer **opens**, and **approve** is kept for confirming with a passkey.

| Badge              | When                                                                                                                        |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| Awaiting recipient | Invited, or the invitation or acceptance ended before opening. An extra badge says which                                    |
| Accepted           | The recipient accepted; the check code is not confirmed yet, or this page cannot tell                                       |
| Ready to open      | Nothing is left but opening it                                                                                              |
| Not open yet       | The organizer is the recipient too and has not finished accepting                                                           |
| Opening            | Sent to the network, not confirmed. Nobody can pay                                                                          |
| Open               | Confirmed on the network, before the closing date. "Contributions paused" is an extra badge and only the organizer's choice |

When Keo stops payments itself, because it cannot check a collection, it says they are **on hold**, never paused.

The first question gives the main badge. The others are extra badges beside it. "Closed" is never stored: it means the closing date has passed. A payout does not close a collection, and closing does not empty one. “Paid out” appears only after a payout with nothing left to send. If more money arrives, the amount to send replaces that badge until the balance returns to zero.

## Tabs

- **Active** (the name of the list, not a state): open collections, those waiting for someone, and anything with money to send, a step being confirmed or a balance being checked, even if it is closed, cancelled or archived.
- **Drafts:** not finished, still editable.
- **History:** closed or cancelled with nothing unfinished. Archived ones have their own heading.

The rule is `shelfOf` in `packages/shared/src/standing.ts`. Late money moves a closed or archived collection back to Active, for everyone in it, **once Keo has found it**. That is not instant.

## Late money and old balances

Money can be sent straight to an opened collection at any time. Keo knows only after the indexer has read the network, or after someone's balance check. Until then the list cannot show it, so Keo says how far its answer can be trusted:

| What Keo knows                                                              | What it shows                                                     |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Records and network agreed in the last ten minutes                          | Nothing extra                                                     |
| Closed, and they agreed longer ago                                          | "Not checked recently", with the time of the last confirmed check |
| The latest check could not finish, or a closed collection was never checked | "Balance not confirmed"                                           |
| A check read a network balance that differs from what is counted            | "Balance being checked", in Active                                |

- Opening a collection checks again when the last check is older than ten minutes (D60). The list itself reads stored facts only.
- **Archiving an opened collection reads the network first.** It is refused if money is found, and also if the balance cannot be confirmed: network unreachable, events behind, or no connection configured. Restoring, and archiving a collection that never opened, need no check.
- For up to ten minutes after a confirmed check, money that has just arrived may not be shown and nothing says so.
- None of this affects who may send the money or to whom. The check signs and sends nothing.

## Actions

| Action                        | Who                      | When                                                                                           | What changes                                                                                            |
| ----------------------------- | ------------------------ | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Cancel invitation             | Organizer                | Invitation not accepted on the network yet                                                     | The link stops working. The collection stays and can invite again.                                      |
| Cancel collection             | Organizer                | Not opened, no live acceptance, no step being confirmed                                        | Permanent (`abandoned`). Links stop working, unsigned approvals are withdrawn. Every record stays.      |
| Pause or resume contributions | Organizer                | Open, before the closing date                                                                  | New payments through Keo stop or start again. Status, terms, closing date and payouts stay as they are. |
| Duplicate and edit            | Organizer                | Any locked collection                                                                          | A new draft with the typed details. Closing date, recipient and the final confirmation are asked again. |
| Archive, restore              | Anyone in the collection | Closed or cancelled, with nothing unfinished; if it opened, a balance confirmed at that moment | Only that person's own list.                                                                            |

The browser picks the new draft's id and repeats it when it retries. That id stands for one copy of one collection: the draft and its audit entry are written together or not at all, a retry returns the same draft with any edits, and the id of any other draft is refused.

Cancelling takes the collection's row lock, the lock every submission takes before it sends. Either the step was recorded first, and cancelling is refused, or the cancellation was, and the step cannot be sent.

**Not possible while the recipient's acceptance is live.** The contract would still let the organizer's own key open the collection with it, whatever Keo's records say. The recipient takes the acceptance back, or it runs out (at most seven days), and then cancelling works. For a collection someone receives themself, "Take back my acceptance" is on the page.

## After the closing date

- Keo takes no new guided payments. There is no reopening and no new date.
- Nobody new can join (D77). The time is read once the collection is locked, and a refusal leaves no member, number or audit entry. Someone who joined earlier stays a member. During a pause before the closing date, joining stays open.
- A page that is open when the date passes reads the collection again and refreshes itself: sharing, pausing, joining and paying go. A review that was open ends unsent. A payment already submitted, or an approval still without an answer, stays listed and can be checked.
- Nothing is sent or returned automatically. Money stays in the collection until someone sends it, and it can only go to the recipient. After the closing date anyone in the collection can do that (D04).
- A direct transfer cannot be refused by Keo or the contract. It is found by the indexer (D51), counted, and can be sent to the recipient in the same way.
- A collection that never opened before its closing date can no longer open. It can be duplicated with a later date.
- A recipient invitation ends at the closing date at the latest, even if its seven days run longer. Accepting or opening after it is refused; the recipient can still take an acceptance back (D71).

## Pausing contributions

The organizer can stop and restart new payments **through Keo** while a collection is open (F15, D72). It is not a lifecycle state: the collection stays Active, also after a payout.

- It stops new reviews, and approval of reviews that were already open. It does not stop payouts, receipts, balance checks or joining.
- It cannot stop test USDC sent straight to the collection's account. That is still found and counted.
- At the closing date "Closed" replaces it, and it can no longer be changed. The time is read once the collection is locked, so a request that waited past the closing date is refused too.
- Everyone who opens the collection sees that it is paused. Who changed it and when is in the audit log, not on the page.
- The organizer can still share the link and a progress message. Both say that payments through Keo are paused, and nobody is named as still to pay (D75).

**A pause while a payment is being submitted.** A payment counts as submitted once Keo has stored its signed transaction, which happens just before the first send. Storing it and pausing lock the same collection row, so one always comes first:

| First to commit    | The payment                                                                                                                                                                                                                |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The pause          | Refused with `CONTRIBUTIONS_PAUSED`. The request is cancelled, no signed transaction is kept and nothing is sent. Paying after a resume needs a new review and approval.                                                   |
| The stored payment | Continues, and counts once. Status checks and recovery look it up by its hash and may send the identical transaction again, also during the pause. If it expires unsent it is over, and a new one is refused while paused. |

The line is drawn at storing, not at sending, because recovery finishes whatever is stored: after a restart Keo cannot tell whether a stored payment had left. On a page opened before the pause, the passkey prompt can still appear; the refusal follows it.

**The closing date draws the same line (D76).** The transaction that stores a signed payment also reads the clock, after it has every lock it waits for. At or after the closing date it refuses with `COLLECTION_CLOSED`: the request is cancelled, no signed transaction or hash is kept and nothing is sent. A payment stored before the closing date is finished and counted once, also when that happens after it. Closed wins over paused.

## Closing early: not built

There is no manual early close. It looks like a small switch and is not:

- The closing date is part of the terms the recipient signed and contributors saw. It cannot change after activation, in Keo or in the contract.
- The contract decides who may send the money from that date. If Keo said "closed" early, the contract would still let only the organizer send the first payout. The screen and the contract would disagree about rights.
- Keo cannot stop transfers. An "early closed" collection would keep receiving money.
- Payments being confirmed at that moment would still arrive and must still count.

**A real early close needs a new contract version.** It would be a function only the organizer can authorize, that moves the closing date earlier and never later, changes nothing about the recipient, and records an event. The accepted terms would have to state that the organizer can do it. It would apply only to collections created by the new version, and needs its own review and deployment.
