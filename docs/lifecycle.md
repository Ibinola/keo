# Collection lifecycle: cancel, duplicate, archive and closing

How a collection moves, what each action may do and why (D67). The state machine itself is in [architecture.md](architecture.md#collection-lifecycle) and `packages/shared/src/lifecycle.ts`; it did not change.

## Three separate questions

One label cannot say everything, so Keo keeps three facts apart.

| Question                     | Values                                                                    | Where it comes from                                     |
| ---------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------- |
| Where is the collection?     | Draft, Awaiting recipient, Awaiting activation, Active, Closed, Cancelled | Stored state, plus the closing date read at that moment |
| What about the money?        | Paid out, an amount to send, being confirmed, balance being checked       | Indexed events, the last balance check, unsettled steps |
| Did this person put it away? | Archived                                                                  | `collection_archives`, one row per person               |

The first is the main badge. The others are extra badges beside it. "Closed" is never stored: it means the closing date has passed. A payout does not close a collection, and closing does not empty one.

## Tabs

- **Active:** open collections, those waiting for someone, and anything with money to send, a step being confirmed or a balance being checked, even if it is closed, cancelled or archived.
- **Drafts:** not finished, still editable.
- **History:** closed or cancelled with nothing unfinished. Archived ones have their own heading.

Late money therefore brings a closed or archived collection back to Active by itself, for everyone in it. The rule is `shelfOf` in `packages/shared/src/standing.ts`.

## Actions

| Action             | Who                      | When                                                    | What changes                                                                                            |
| ------------------ | ------------------------ | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Cancel invitation  | Organizer                | Invitation not accepted on the network yet              | The link stops working. The collection stays and can invite again.                                      |
| Cancel collection  | Organizer                | Not opened, no live acceptance, no step being confirmed | Permanent (`abandoned`). Links stop working, unsigned approvals are withdrawn. Every record stays.      |
| Duplicate and edit | Organizer                | Any locked collection                                   | A new draft with the typed details. Closing date, recipient and the final confirmation are asked again. |
| Archive, restore   | Anyone in the collection | Closed or cancelled, with nothing unfinished            | Only that person's own list.                                                                            |

Cancelling takes the collection's row lock, the lock every submission takes before it sends. Either the step was recorded first, and cancelling is refused, or the cancellation was, and the step cannot be sent.

**Not possible while the recipient's acceptance is live.** The contract would still let the organizer's own key open the collection with it, whatever Keo's records say. The recipient takes the acceptance back, or it runs out (at most seven days), and then cancelling works. For a collection someone receives themself, "Take back my approval" is on the page.

## After the closing date

- Keo takes no new guided payments. There is no reopening and no new date.
- Nothing is sent or returned automatically. Money stays in the collection until someone sends it, and it can only go to the recipient. After the closing date anyone in the collection can do that (D04).
- A direct transfer cannot be refused by Keo or the contract. It is found by the indexer (D51), counted, and can be sent to the recipient in the same way.
- A collection that never opened before its closing date can no longer open. It can be duplicated with a later date.

## Closing early: not built

There is no manual early close. It looks like a small switch and is not:

- The closing date is part of the terms the recipient signed and contributors saw. It cannot change after activation, in Keo or in the contract.
- The contract decides who may send the money from that date. If Keo said "closed" early, the contract would still let only the organizer send the first payout. The screen and the contract would disagree about rights.
- Keo cannot stop transfers. An "early closed" collection would keep receiving money.
- Payments being confirmed at that moment would still arrive and must still count.

**Suggested first step: "Pause new payments", in Keo only.** The organizer pauses and resumes; everyone in the collection sees who did it and when. The server refuses new guided payments while paused, and payments already sent finish and count. The collection keeps its Active status, closing date and payout rights, and the page says that direct transfers can still arrive. It needs one additive table, an audit entry, the check at both payment preparation and approval, and tests for a payment in flight. No contract change.

**A real early close needs a new contract version.** It would be a function only the organizer can authorize, that moves the closing date earlier and never later, changes nothing about the recipient, and records an event. The accepted terms would have to state that the organizer can do it. It would apply only to collections created by the new version, and needs its own review and deployment.
