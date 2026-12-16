import type { Metadata } from 'next';
import { Disclosure } from '../../../components/ui/Keo';

export const metadata: Metadata = { title: 'FAQ' };

export default function Faq() {
  return (
    <div
      className="k-container k-container--default k-stack"
      style={{ ['--gap' as string]: 'var(--space-6)' }}
    >
      <div className="k-stack" style={{ ['--gap' as string]: 'var(--space-2)' }}>
        <p className="k-eyebrow">Questions</p>
        <h1>Frequently asked questions</h1>
      </div>
      <div>
        <Disclosure summary="Is this real money?">
          <p>
            No. This is a test version on the Stellar test network. Balances are test tokens with no
            value, and no real money moves.
          </p>
        </Disclosure>
        <Disclosure summary="Can I pay in naira or pounds?">
          <p>
            Not yet. Amounts are shown in naira, pounds, dollars or euros as estimates only. Keo
            does not take bank or card payments and does not convert or pay out local currency.
          </p>
        </Disclosure>
        <Disclosure summary="Who can receive the money?">
          <p>
            Only the recipient who accepted the collection. Once a collection is open, its terms and
            recipient cannot be changed, and no one can send the money anywhere else.
          </p>
        </Disclosure>
        <Disclosure summary="Who can see how much I gave?">
          <p>
            The organizer sees every amount. You see your own payments. For Minimum and Flexible
            collections, shared summaries show totals and names, not individual amounts. Payments on
            Stellar may still be publicly readable.
          </p>
        </Disclosure>
        <Disclosure summary="Does a goal have to be reached before release?">
          <p>No. A goal is a target to aim for. It never stops the money being released.</p>
        </Disclosure>
      </div>
    </div>
  );
}
