'use client';
// The organizer's shareable contribution link for an open collection. Anyone with it can read the
// public totals and, after signing in, join; paying always needs that person's own passkey.
import { useEffect, useState } from 'react';
import { isDeviceLocal, sharePath } from '../../lib/share';
import { Button } from '../ui/Button';
import { Card, Notice } from '../ui/Display';

/** Only the organizer of an open collection that has a code gets the link to share. */
export const canShowContributionLink = (c: {
  state: string;
  publicCode: string | null;
  organizer: boolean;
}): boolean => c.state === 'active' && c.organizer && c.publicCode !== null;

export function ContributionLink({ code }: { code: string }) {
  const [origin, setOrigin] = useState<string | null>(null);
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  useEffect(() => setOrigin(window.location.origin), []);
  const url = `${origin ?? ''}${sharePath(code)}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied('yes');
    } catch {
      setCopied('no'); // the link stays selectable on screen
    }
  };
  return (
    <Card className="k-stack">
      <h2>Contribution link</h2>
      <p>
        Share this link with the people who should contribute. They sign in, join and pay from their
        own Keo wallet. Anyone with the link can see the collection&rsquo;s totals.
      </p>
      <p className="k-num" data-testid="contribution-link" style={{ wordBreak: 'break-all' }}>
        {url}
      </p>
      <div className="k-row">
        <Button variant="ghost" onClick={copy} disabled={origin === null}>
          Copy link
        </Button>
        <span className="k-small" role="status">
          {copied === 'yes' && 'Link copied.'}
          {copied === 'no' && 'Could not copy. Select the link above and copy it.'}
        </span>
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
