// A real collection RECORD as the signed-in account is allowed to see it (Prompt 14). Server
// component: the data is already the server's role projection (projectForRoles). Live steps that
// are not built yet are stated plainly; nothing here is simulated or presented as on-chain.
import type { AccountCollectionDetail } from '@keo/db';
import { formatDay, settle } from '../../lib/draft';
import { statusView } from '../../lib/collections';
import { TYPE_COPY } from '../../lib/present';
import { LinkButton } from '../ui/Button';
import { Card, Notice, StatusBadge, SummaryList } from '../ui/Display';
import { Disclosure } from '../ui/Keo';

export function rolesLabel(r: AccountCollectionDetail['view']['roles']): string {
  const out: string[] = [];
  if (r.organizer) out.push('Organizer');
  if (r.recipient) out.push('Recipient');
  if (r.memberNumber !== null) out.push(`Contributor (member ${r.memberNumber})`);
  return out.join(' · ') || 'Visitor';
}

export function AccountCollection({
  c,
  origin,
}: {
  c: AccountCollectionDetail;
  origin: string | null;
}) {
  const status =
    c.state === 'invitation_pending'
      ? {
          label: 'Terms locked',
          tone: 'info' as const,
          detail: 'Saved to your account. The recipient has not been invited yet.',
        }
      : statusView(c.state, { self: false, recipient: 'the recipient' });
  const v = c.view;
  const active = c.state === 'active';
  return (
    <div className="k-stack k-detail">
      <div className="k-row k-between">
        <h1 className="k-detail__title">{c.title}</h1>
        <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
      </div>
      <p className="k-muted">{status.detail}</p>

      <Card className="k-stack">
        <SummaryList
          items={[
            { term: 'You are', detail: rolesLabel(v.roles) },
            { term: 'Type', detail: TYPE_COPY[c.type].name },
            { term: 'Closes', detail: formatDay(c.deadlineUnix * 1000) },
            { term: 'Collected so far', detail: settle(v.aggregate.collectedBase) },
            ...(v.own
              ? [
                  {
                    term: 'Your contributions',
                    detail: `${settle(v.own.paidBase)} (${v.own.payments} payments credited to member ${v.own.memberNumber})`,
                  },
                ]
              : []),
          ]}
        />
      </Card>

      {!active && v.roles.organizer && (
        <Notice tone="neutral" title="What happens next">
          Inviting the recipient, their acceptance on the Stellar test network and opening the
          collection for contributions are not available in this build yet. Nothing has been sent,
          signed or created on the network. Your locked terms are kept in your account until then.
        </Notice>
      )}

      {active && c.publicCode && (
        <Card className="k-stack">
          <h2 className="k-card-title">Contribution link</h2>
          <p className="k-muted">
            Anyone with this link sees the totals. People join with their own Keo account.
          </p>
          <p className="k-num">{`${origin ?? ''}/c/${c.publicCode}`}</p>
        </Card>
      )}

      <Disclosure summary="Technical proof">
        <SummaryList
          items={[
            { term: 'Terms fingerprint (Terms V2, SHA-256)', detail: c.termsHash ?? 'Not locked' },
            { term: 'Network', detail: 'Stellar test network (not yet deployed)' },
          ]}
        />
      </Disclosure>

      <div className="k-row">
        <LinkButton href="/collections" variant="ghost">
          Back to collections
        </LinkButton>
      </div>
    </div>
  );
}
