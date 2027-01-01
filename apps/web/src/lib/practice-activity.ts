import { summaryFromDraft } from './collections';
import { formatDeadline, isTimeZone, settle, type Draft } from './draft';
import { ctxForDraft, estimateText, partOf, type ParticipationData } from './participation';

interface Entry {
  key: string;
  title: string;
  href: string;
  label: string;
  at: number;
  date: string;
  amount?: string;
}

// Project saved milestones only. Example fixtures and unconfirmed attempts aren't activity.
export function practiceActivity(drafts: readonly Draft[], data: ParticipationData, now: number) {
  const entries: Entry[] = [];
  for (const d of drafts) {
    const { title, href } = summaryFromDraft(d);
    const ctx = ctxForDraft(d);
    const zone = isTimeZone(d.input.timeZone) ? d.input.timeZone : 'Africa/Lagos';
    function add(id: string, iso: string | undefined, label: string, base?: string) {
      if (!iso) return;
      const at = Date.parse(iso);
      if (!Number.isFinite(at)) return;
      entries.push({
        key: d.id + ':' + id,
        title,
        href,
        label,
        at,
        date: formatDeadline(at, zone),
        ...(base && ctx
          ? { amount: estimateText(BigInt(base), ctx.entryCurrency) + ' · ' + settle(BigInt(base)) }
          : {}),
      });
    }
    add(
      'created',
      d.createdAt,
      d.state === 'draft' ? 'You started a draft' : 'You created the collection',
    );
    if (!ctx) continue;
    const recipient = ctx.recipientIsOrganizer ? 'you' : ctx.recipient;
    add(
      'accepted',
      d.acceptedAt,
      ctx.recipientIsOrganizer ? 'You accepted as recipient' : ctx.recipient + ' accepted',
    );
    add('opened', d.activatedAt, 'You opened the collection');
    if (!ctx.active) continue;
    const part = partOf(data, ctx.code);
    if (ctx.deadlineMs <= now && !part.closed)
      add('closed', new Date(ctx.deadlineMs).toISOString(), 'The closing date passed');
    for (const a of part.attempts) {
      if (a.status !== 'confirmed') continue;
      const member = part.members.find((m) => m.number === a.memberNumber);
      const who = member?.kind === 'organizer' ? 'You' : member?.name || 'Someone';
      add('payment-' + a.id, a.updatedAt, who + ' contributed', a.base);
    }
    for (const payout of part.payouts ?? []) {
      const label =
        payout.by === 'recipient' || (payout.by === 'organizer' && ctx.recipientIsOrganizer)
          ? (ctx.recipientIsOrganizer ? 'You' : ctx.recipient) + ' claimed the payout'
          : (payout.by === 'organizer' ? 'You' : 'A contributor') +
            ' sent the money to ' +
            recipient;
      add('sent-' + payout.id, payout.createdAt, label, payout.base);
    }
  }
  return entries.reverse().sort((a, b) => b.at - a.at);
}
