'use client';
// The organizer's shareable contribution link for an open collection. Anyone with it can read the
// public totals and, after signing in, join; paying always needs that person's own passkey. While the
// organizer has paused contributions (F15), it invites people to join and asks nobody to pay.
import { useEffect, useState } from 'react';
import { inviteText, isDeviceLocal, LOCAL_LINK_NOTE, sharePath } from '../../lib/share';
import { Card } from '../ui/Display';
import { CopyField, ShareButton } from '../ui/Interactive';

export function ContributionLink({
  code,
  title,
  paused,
  toSend = false,
}: {
  code: string;
  title: string;
  /** New payments through Keo are paused. Joining is not. */
  paused: boolean;
  /** Money is waiting to be sent, so sending it is the next step and sharing is not. */
  toSend?: boolean;
}) {
  const [origin, setOrigin] = useState<string | null>(null);
  useEffect(() => setOrigin(window.location.origin), []);
  const url = `${origin ?? ''}${sharePath(code)}`;
  return (
    <Card className="k-stack">
      <h2>{paused ? 'Invite people to join' : 'Invite people to contribute'}</h2>
      <p>
        {paused
          ? 'Payments through Keo are paused for now. You can still share this link: people can sign in and join, then pay once you resume contributions.'
          : 'Share this link in your group chat. People sign in, join and pay from their own Keo wallet.'}{' '}
        Anyone with the link can see who organizes the collection, who receives the money and the
        total.
      </p>
      <CopyField label="Contribution link" value={url} testId="contribution-link" />
      <div className="k-row">
        <ShareButton
          title={title}
          text={inviteText(title, paused)}
          url={url}
          label="Share link"
          variant={toSend ? 'secondary' : 'primary'}
        />
      </div>
      {origin !== null && isDeviceLocal(origin) && (
        <p className="k-small k-muted">{LOCAL_LINK_NOTE}</p>
      )}
    </Card>
  );
}
