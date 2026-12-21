'use client';
// The organizer's shareable contribution link for an open collection. Anyone with it can read the
// public totals and, after signing in, join; paying always needs that person's own passkey.
import { useEffect, useState } from 'react';
import { isDeviceLocal, sharePath } from '../../lib/share';
import { Card, Notice } from '../ui/Display';
import { CopyField, ShareButton } from '../ui/Interactive';

export function ContributionLink({ code, title }: { code: string; title: string }) {
  const [origin, setOrigin] = useState<string | null>(null);
  useEffect(() => setOrigin(window.location.origin), []);
  const url = `${origin ?? ''}${sharePath(code)}`;
  return (
    <Card className="k-stack">
      <h2>Invite people to contribute</h2>
      <p>
        Share this link in your group chat. People sign in, join and pay from their own Keo wallet.
        Anyone with the link can see who organizes the collection, who receives the money and the
        total.
      </p>
      <CopyField label="Contribution link" value={url} testId="contribution-link" />
      <div className="k-row">
        <ShareButton
          title={title}
          text={`Contribute to ${title} on Keo (test version, no real money).`}
          url={url}
          label="Share link"
        />
      </div>
      {origin !== null && isDeviceLocal(origin) && (
        <Notice tone="neutral">
          This link only opens on this device while Keo runs locally. It will work for others once
          Keo is hosted.
        </Notice>
      )}
    </Card>
  );
}
