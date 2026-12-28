'use client';
// Organizer only: a progress message for the group, apart from the contribution link. The words shown
// are exactly the words copied or handed to WhatsApp. Keo itself sends nothing.
import { useEffect, useId, useRef, useState } from 'react';
import { Check, Copy, MessageCircle } from 'lucide-react';
import type { ProgressShare } from '../../lib/progress';
import { whatsappLink } from '../../lib/share';
import { Button, buttonClass } from '../ui/Button';
import { Card, Notice } from '../ui/Display';
import { writeClipboard } from '../ui/Interactive';

/**
 * WhatsApp turns *title* into bold. The preview shows it the way the group will see it; the text that
 * is copied or handed over keeps the asterisks (F04). Only the first line, the title, carries them.
 */
export function PreviewText({ text }: { text: string }) {
  const m = /^\*([^*\n]+)\*/.exec(text);
  return m ? (
    <>
      <strong>{m[1]}</strong>
      {text.slice(m[0].length)}
    </>
  ) : (
    text
  );
}

export function ShareProgress({
  progress,
  defaultOpen = false,
}: {
  progress: ProgressShare;
  defaultOpen?: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(defaultOpen);
  const [copy, setCopy] = useState<{ text: string; ok: boolean } | null>(null);
  const manual = useRef<HTMLTextAreaElement>(null);
  const text = progress.ready ? progress.text : null;
  // The figures can change while this is open: an earlier copy is then no longer this message.
  const result = copy?.text === text ? copy : null;
  const failed = result?.ok === false;
  useEffect(() => {
    if (!failed) return;
    manual.current?.focus();
    manual.current?.select();
  }, [failed]);
  return (
    <Card className="k-stack">
      <h2>Progress update</h2>
      <p>Tell the group how it is going. The contribution link is not included.</p>
      <div className="k-row">
        <Button
          variant="secondary"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          onClick={() => {
            setOpen(!open);
            setCopy(null);
          }}
        >
          Share progress
        </Button>
      </div>
      {open && (
        <div id={id} className="k-stack">
          {!progress.ready ? (
            <Notice tone="warning" title="Nothing to share right now">
              {progress.reason}
            </Notice>
          ) : (
            <>
              {progress.notes.map((n) => (
                <Notice key={n} tone="info">
                  {n}
                </Notice>
              ))}
              <h3 id={`${id}-t`} className="k-card-title">
                Message preview
              </h3>
              <pre className="k-wa" role="region" aria-labelledby={`${id}-t`}>
                <PreviewText text={progress.text} />
              </pre>
              <div className="k-row">
                <a
                  className={buttonClass({ variant: 'primary' })}
                  href={whatsappLink(progress.text)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <MessageCircle aria-hidden size={18} />
                  <span className="k-btn__label">Open WhatsApp</span>
                </a>
                <Button
                  variant="secondary"
                  icon={result?.ok ? Check : Copy}
                  onClick={async () => {
                    const ok = await writeClipboard(progress.text);
                    setCopy({ text: progress.text, ok });
                  }}
                >
                  Copy text
                </Button>
              </div>
              <p role="status" className="k-small k-muted">
                {result?.ok
                  ? 'Copied. Paste it into WhatsApp or any chat.'
                  : 'Keo sends nothing. You choose the chat and press send.'}
              </p>
              {failed && (
                <div className="k-field">
                  <label htmlFor={`${id}-m`} className="k-field__label">
                    Copying was blocked. Select this text and copy it yourself.
                  </label>
                  <textarea
                    ref={manual}
                    id={`${id}-m`}
                    className="k-input k-textarea"
                    rows={10}
                    readOnly
                    value={progress.text}
                    onFocus={(e) => e.currentTarget.select()}
                  />
                </div>
              )}
            </>
          )}
        </div>
      )}
    </Card>
  );
}
