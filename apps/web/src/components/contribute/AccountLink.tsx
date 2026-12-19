// Contribution link for a real collection record (Prompt 14). Server component; data is the
// server's projection for this viewer (public totals, or the account's combined roles).
import Link from 'next/link';
import type { AccountCollectionDetail } from '@keo/db';
import { settle } from '../../lib/draft';
import { TYPE_COPY } from '../../lib/present';
import { LinkButton } from '../ui/Button';
import { Card, Notice, SummaryList } from '../ui/Display';
import { rolesLabel } from '../organizer/AccountCollection';
import { JoinButton } from './JoinButton';
import { LivePayments } from './LivePayments';

export function AccountLink({
  c,
  code,
  signedIn,
}: {
  c: AccountCollectionDetail;
  code: string;
  signedIn: boolean;
}) {
  const v = c.view;
  const open = c.state === 'active';
  const here = `/c/${code}`;
  return (
    <div className="k-stack">
      <h1>{c.title}</h1>
      <Card className="k-stack">
        <SummaryList
          items={[
            { term: 'Type', detail: TYPE_COPY[c.type].name },
            { term: 'Collected so far', detail: settle(v.aggregate.collectedBase) },
            ...(signedIn ? [{ term: 'You are', detail: rolesLabel(v.roles) }] : []),
            ...(v.own
              ? [
                  {
                    term: 'Your contributions',
                    detail: `${settle(v.own.paidBase)}, credited to member ${v.own.memberNumber}`,
                  },
                ]
              : []),
          ]}
        />
      </Card>
      {!open ? (
        <Notice tone="neutral" title="Not open for contributions yet">
          This collection is waiting for the recipient&rsquo;s acceptance and activation on the
          Stellar test network.
        </Notice>
      ) : !signedIn ? (
        <Card className="k-stack">
          <p>
            To contribute, join with your Keo account. Joining gives you a member number so your
            payments are counted.
          </p>
          <LinkButton href={`/sign-in?next=${encodeURIComponent(here)}`}>
            Sign in to join
          </LinkButton>
        </Card>
      ) : v.roles.memberNumber === null ? (
        <Card className="k-stack">
          {v.roles.organizer && (
            <p className="k-muted">
              You organize this collection. Contributing is your choice; it is never required.
            </p>
          )}
          <JoinButton code={code} />
        </Card>
      ) : (
        <>
          <Notice tone="info" title={`You are member ${v.roles.memberNumber}`}>
            Payments credited to member {v.roles.memberNumber} count towards your total. A member
            number shows where a payment was credited, not who sent it.
          </Notice>
          <LivePayments collectionId={c.id} type={c.type} title={c.title} />
        </>
      )}
      {v.roles.organizer && (
        <p className="k-small">
          <Link href={`/collections/${c.id}`}>Open the organizer view</Link>
        </p>
      )}
    </div>
  );
}
