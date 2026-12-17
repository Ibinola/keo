// A real collection RECORD as the signed-in account is allowed to see it (Prompt 14). Server
// component: the data is already the server's role projection (projectForRoles). Network steps
// (Prompt 15) live in CollectionSteps; contributions are not built yet and say so plainly.
import type { AccountCollectionDetail } from '@keo/db';
import { formatDay, settle } from '../../lib/draft';
import { statusView } from '../../lib/collections';
import { TYPE_COPY } from '../../lib/present';
import { LinkButton } from '../ui/Button';
import { Card, Notice, StatusBadge, SummaryList } from '../ui/Display';
import { Disclosure } from '../ui/Keo';
import { CollectionSteps } from '../chain/ChainSteps';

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
  const self = c.view.roles.organizer && c.view.roles.recipient;
  const status =
    c.state === 'invitation_pending' || (self && c.state === 'draft')
      ? {
          label: 'Terms locked',
          tone: 'info' as const,
          detail: self
            ? 'Saved to your account. Approve it twice with your passkey to open it.'
            : 'Saved to your account. The recipient joins and accepts with their passkey.',
        }
      : c.state === 'active'
        ? {
            label: 'Active',
            tone: 'success' as const,
            detail:
              'Open on the Stellar test network. Paying in is not available in this build yet.',
          }
        : statusView(c.state, { self, recipient: 'the recipient' });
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

      {(v.roles.organizer || v.roles.recipient) && (
        <CollectionSteps
          collectionId={c.id}
          origin={origin}
          roles={{ organizer: v.roles.organizer, recipient: v.roles.recipient }}
        />
      )}

      {active && (
        <Notice tone="neutral" title="Contributions">
          Paying in is not available in this build yet. Nothing is collected until it is.
        </Notice>
      )}

      <Disclosure summary="Technical proof">
        <SummaryList
          items={[
            { term: 'Terms fingerprint (Terms V2, SHA-256)', detail: c.termsHash ?? 'Not locked' },
            {
              term: 'Network',
              detail: active ? 'Stellar test network' : 'Stellar test network (not opened yet)',
            },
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
