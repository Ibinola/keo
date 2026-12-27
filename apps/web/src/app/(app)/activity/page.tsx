import type { Metadata } from 'next';
import Link from 'next/link';
import { listAccountActivity } from '@keo/db';
import { PageHeader } from '../../../components/shell/AppShell';
import { LinkButton } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Display';
import { TxLink } from '../../../components/ui/Proof';
import { StatePanel } from '../../../components/ui/States';
import { formatDeadline, settle } from '../../../lib/draft';
import { getCurrentSession } from '../../../server/auth/http';
import { getDb } from '../../../server/db';

export const metadata: Metadata = { title: 'Activity' };

const LIMIT = 50;

/** The account's own counted payments, and money sent from the collections it belongs to. */
export default async function Page() {
  const s = await getCurrentSession();
  const rows = s ? await listAccountActivity(await getDb(), s.accountId, LIMIT) : [];
  return (
    <>
      <PageHeader
        title="Activity"
        description="Your payments, money you received, and money sent to other recipients in your collections."
      />
      {!s ? (
        <StatePanel
          kind="empty"
          title="Nothing here in the demo"
          headingLevel="h2"
          action={
            <LinkButton href="/evidence" variant="secondary">
              See transactions recorded on Testnet
            </LinkButton>
          }
        >
          <p>
            Demo payments are simulated, so none of them reach the Stellar network.{' '}
            <Link href="/sign-in?next=/activity">Sign in</Link> to see your own.
          </p>
        </StatePanel>
      ) : rows.length === 0 ? (
        <StatePanel
          kind="empty"
          title="No payments yet"
          headingLevel="h2"
          action={<LinkButton href="/collections">See your collections</LinkButton>}
        >
          When you pay into a collection, or one of your collections sends its money, it appears
          here with a link to the network record.
        </StatePanel>
      ) : (
        <Card className="k-detail">
          <ul className="k-plain-list k-divided">
            {rows.map((r) => (
              <li key={r.eventId} className="k-stack k-tight">
                <div className="k-row k-between">
                  <strong>
                    {r.kind === 'payment'
                      ? 'You paid'
                      : r.received
                        ? 'You received'
                        : `Sent to ${r.recipientName ?? 'the recipient'}`}
                  </strong>
                  <strong className="k-num">{settle(r.amountBase)}</strong>
                </div>
                <div className="k-row k-between k-small">
                  <Link href={`/collections/${r.collectionId}`} className="k-tap">
                    {r.title}
                  </Link>
                  <span className="k-muted">
                    {r.closedAt === null
                      ? 'Time not recorded'
                      : formatDeadline(Date.parse(r.closedAt), 'Africa/Lagos')}
                  </span>
                </div>
                <TxLink hash={r.txHash} />
              </li>
            ))}
          </ul>
          {rows.length === LIMIT && (
            <p className="k-small k-muted">
              Showing the latest {LIMIT}. Older receipts stay on each collection.
            </p>
          )}
        </Card>
      )}
    </>
  );
}
