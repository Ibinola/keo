import { Disclosure } from '../ui/Keo';

/** What the closing date does and does not do (D67). The same words for real and simulated ones. */
export function ClosingNote({ recipient, closed }: { recipient: string; closed: boolean }) {
  return (
    <Disclosure summary={closed ? 'What closing means' : 'What happens on the closing date'}>
      <ul className="k-ul">
        <li>
          {closed ? 'Keo no longer takes' : 'Keo stops taking'} new payments for this collection. It
          cannot be reopened, closed early or given another date.
        </li>
        <li>
          Closing sends and returns nothing by itself. Money still in the collection stays there
          until someone sends it, and it can only go to {recipient}. After the closing date, anyone
          in the collection can do that.
        </li>
        <li>
          A transfer that arrives late cannot be turned away. Once Keo finds it, the collection is
          listed under Active again, and the money can be sent to {recipient} in the same way. That
          can take a while.
        </li>
        <li>
          {closed
            ? 'A payout does not close a collection. Only the closing date does.'
            : 'A payout does not close a collection. Until the closing date, people can keep paying after one, except while the organizer has paused contributions.'}
        </li>
      </ul>
    </Disclosure>
  );
}
