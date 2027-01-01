'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { formatMinor } from '@keo/shared';
import { formatDeadline, type Draft } from '../../lib/draft';
import type { Ctx } from '../../lib/participation';
import { sharePath } from '../../lib/share';
import { Button, LinkButton } from '../ui/Button';
import { Notice } from '../ui/Display';
import { writeClipboard } from '../ui/Interactive';
import { CoverArt } from './CoverArt';

// Practice data lives at the current origin, even when a public app origin is configured.
export function PracticeShare({ draft, ctx, closed }: { draft: Draft; ctx: Ctx; closed: boolean }) {
  const back = `/collections/${draft.id}`;
  const [copied, setCopied] = useState<boolean | null>(null);
  const manual = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (copied === false) {
      manual.current?.focus();
      manual.current?.select();
    }
  }, [copied]);

  const amount =
    ctx.enteredMinor === null ? null : formatMinor(ctx.enteredMinor, ctx.entryCurrency);
  const rule =
    amount === null
      ? 'Any amount is welcome.'
      : ctx.terms.type === 'fixed'
        ? `Everyone contributes ${amount}.`
        : `Give at least ${amount}.`;
  const lines = [
    `We are collecting together for ${ctx.recipient}.`,
    ctx.description,
    rule,
    `Closes ${formatDeadline(ctx.deadlineMs, ctx.timeZone)}.`,
  ]
    .filter(Boolean)
    .join('\n');
  const url = window.location.origin + sharePath(ctx.code);
  const note = 'Practice only. This link works only in this browser. No real money moves.';
  const message = [`*${ctx.title}*`, lines, url, note].join('\n');

  return (
    <div className="k-stack k-group-share">
      <Link href={back} className="k-small">
        ← {ctx.title}
      </Link>
      <h1>Share it with the group</h1>
      {closed ? (
        <Notice tone="neutral">
          This collection is closed. No new contributions are accepted.
        </Notice>
      ) : (
        <>
          <p>
            This practice link works only in this browser. Friends cannot open it on their devices.
          </p>
          <section aria-label="Group message" className="k-group-chat">
            <div className="k-group-bubble">
              <CoverArt data={draft.input} />
              <strong>{ctx.title}</strong>
              <span>{lines}</span>
              <span className="k-group-url">{url}</span>
              <span>{note}</span>
            </div>
          </section>
          <Button
            icon={copied ? Check : Copy}
            onClick={async () => setCopied(await writeClipboard(message))}
          >
            {copied ? 'Copied' : 'Copy the message'}
          </Button>
          <span className="k-sr-only" role="status">
            {copied ? 'Message copied.' : ''}
          </span>
          {copied === false && (
            <label className="k-field">
              Copying was blocked. Select and copy the message below.
              <textarea
                ref={manual}
                className="k-input k-textarea"
                readOnly
                rows={9}
                value={message}
                onFocus={(e) => e.currentTarget.select()}
              />
            </label>
          )}
        </>
      )}
      <LinkButton href={back} variant="ghost" replace>
        Done
      </LinkButton>
      {!closed && (
        <p className="k-small k-muted">
          Keo sends nothing automatically. The message leaves out contributor names and individual
          payments.
        </p>
      )}
    </div>
  );
}
