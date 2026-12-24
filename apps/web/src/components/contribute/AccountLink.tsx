// Contribution link for a real collection record (Prompt 14). Server component; data is the
// server's projection for this viewer (public totals, or the account's combined roles).
import { CoverArt } from '../organizer/CoverArt';
import Link from 'next/link';
import type { AccountCollectionDetail } from '@keo/db';
import type { FxSnapshot } from '@keo/shared';
import { LinkButton } from '../ui/Button';
import { Card, Notice, SummaryList } from '../ui/Display';
import { LockedTerms } from '../ui/Keo';
import {
  askFor,
  AskedEstimate,
  dateItems,
  CollectionProgress,
  ReleaseRuleText,
  WhoLine,
} from './CollectionTerms';
import { JoinButton } from './JoinButton';
import { LivePayments } from './LivePayments';
import { PausedNotice } from './PausedNotice';

export function AccountLink({
  c,
  code,
  signedIn,
  closed,
  fx,
}: {
  c: AccountCollectionDetail;
  code: string;
  signedIn: boolean;
  /** The closing date has passed (server clock). */
  closed: boolean;
  /** Today's rate, for estimates only. It stays on the server. */
  fx: FxSnapshot | null;
}) {
  const v = c.view;
  const open = c.state === 'active';
  const here = `/c/${code}`;
  const ask = askFor(c);
  const joined = v.roles.memberNumber !== null;
  const paused = c.paused && !closed;
  const terms = (
    <Card className="k-stack">
      <div className="k-stack k-tight">
        <h2>{ask.headline}</h2>
        {c.amountBase !== null && (
          <p className="k-small k-muted">
            <AskedEstimate c={c} fx={fx} />
          </p>
        )}
        <p className="k-muted">{ask.note}</p>
      </div>
      <CollectionProgress c={c} fx={fx} />
      <SummaryList items={dateItems(c, closed)} />
    </Card>
  );
  return (
    <>
      <header className="k-stack k-tight">
        <CoverArt data={c} />
        <h1>{c.title}</h1>
        <WhoLine c={c} />
        {v.roles.organizer && (
          <p className="k-small">
            <Link href={`/collections/${c.id}`}>Open the organizer view</Link>
          </p>
        )}
      </header>

      {!open ? (
        <>
          <Notice tone="neutral" title="Not open for contributions yet">
            The recipient still has to accept, and then the organizer opens the collection.
          </Notice>
          {terms}
        </>
      ) : !joined ? (
        <>
          {paused && (
            <PausedNotice deadlineUnix={c.deadlineUnix} youOrganize={v.roles.organizer} mayJoin />
          )}
          {terms}
          {closed ? (
            <Notice tone="neutral" title="This collection has closed">
              Keo no longer takes payments for it.
            </Notice>
          ) : !signedIn ? (
            <Card className="k-stack">
              <h2>Join to contribute</h2>
              <p>
                Sign in with a passkey, which is your fingerprint, face or device PIN. You then get
                a member number so your payments are counted as yours. Joining pays nothing.
              </p>
              <LinkButton href={`/sign-in?next=${encodeURIComponent(here)}`} block>
                Sign in to join
              </LinkButton>
            </Card>
          ) : (
            <Card className="k-stack">
              <h2>Join to contribute</h2>
              {v.roles.organizer && (
                <p className="k-muted">
                  You organize this collection. Contributing is your choice; it is never required.
                </p>
              )}
              {v.roles.recipient && !v.roles.organizer && (
                <p className="k-muted">
                  You receive this collection. You can also contribute if you want to; what you pay
                  is sent back to you with the rest.
                </p>
              )}
              <JoinButton code={code} />
            </Card>
          )}
        </>
      ) : (
        <>
          <LivePayments
            collectionId={c.id}
            type={c.type}
            title={c.title}
            recipientName={c.recipientName}
            youReceive={v.roles.recipient}
            youOrganize={v.roles.organizer}
            checked={String(c.paused)}
            pageClosed={closed}
          />
          {terms}
        </>
      )}

      {open && (
        <Card className="k-stack">
          <h2>When the money is sent</h2>
          <ReleaseRuleText c={c} />
          <LockedTerms
            recipient={v.roles.recipient ? 'you' : (c.recipientName ?? 'the recipient')}
          />
          {joined && (
            <p className="k-small k-muted">
              Payments credited to member {v.roles.memberNumber} count towards your total. A member
              number shows where a payment was credited, not who sent it.
            </p>
          )}
        </Card>
      )}
    </>
  );
}
