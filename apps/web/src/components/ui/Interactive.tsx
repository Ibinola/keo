'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Check, Copy, Share2, X } from 'lucide-react';
import { nextTabIndex } from '../../lib/a11y';
import { Button, IconButton } from './Button';

/* ---------- Tabs (WAI-ARIA tabs, automatic activation, roving tabindex) ---------- */

export interface TabDef {
  id: string;
  label: string;
  /** How many things are in it, shown beside the label. */
  count?: number;
  content: ReactNode;
}

export function Tabs({
  tabs,
  label,
  initial,
  onSelect,
}: {
  tabs: readonly TabDef[];
  label: string;
  initial?: string;
  onSelect?: (id: string) => void;
}) {
  const base = useId();
  const [active, setActive] = useState(initial ?? tabs[0]?.id ?? '');
  const select = (id: string) => {
    setActive(id);
    onSelect?.(id);
  };
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const index = Math.max(
    0,
    tabs.findIndex((t) => t.id === active),
  );
  return (
    <div className="k-tabs">
      <div role="tablist" aria-label={label} className="k-tabs__list">
        {tabs.map((t, i) => (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`${base}-tab-${t.id}`}
            aria-selected={i === index}
            aria-controls={`${base}-panel-${t.id}`}
            tabIndex={i === index ? 0 : -1}
            className="k-tabs__tab"
            onClick={() => select(t.id)}
            onKeyDown={(e) => {
              const n = nextTabIndex(index, e.key, tabs.length);
              if (n === null) return;
              e.preventDefault();
              select(tabs[n]!.id);
              refs.current[n]?.focus();
            }}
          >
            {t.label}
            {t.count !== undefined && <span className="k-tabs__n k-num"> {t.count}</span>}
          </button>
        ))}
      </div>
      {tabs.map((t, i) => (
        <div
          key={t.id}
          role="tabpanel"
          id={`${base}-panel-${t.id}`}
          aria-labelledby={`${base}-tab-${t.id}`}
          hidden={i !== index}
          tabIndex={0}
          className="k-tabs__panel"
        >
          {t.content}
        </div>
      ))}
    </div>
  );
}

/* ---------- Dialog / bottom sheet (native <dialog>: focus trap, Escape, inert page) ---------- */

export function Sheet({
  open,
  onClose,
  title,
  description,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      returnTo.current = document.activeElement as HTMLElement | null;
      d.showModal();
      document.documentElement.classList.add('k-scroll-locked');
    } else if (!open && d.open) {
      d.close();
    }
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="k-sheet"
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onClose={() => {
        document.documentElement.classList.remove('k-scroll-locked');
        returnTo.current?.focus();
        onClose();
      }}
      onClick={(e) => {
        // A click on the backdrop lands on the dialog element itself.
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
    >
      <div className="k-sheet__panel">
        <span className="k-sheet__handle" aria-hidden />
        <header className="k-sheet__header">
          <h2 id={titleId} className="k-sheet__title">
            {title}
          </h2>
          <IconButton icon={X} label="Close" onClick={() => ref.current?.close()} />
        </header>
        {description && (
          <div id={descId} className="k-sheet__desc">
            {description}
          </div>
        )}
        {children && <div className="k-sheet__body">{children}</div>}
        {footer && <footer className="k-sheet__footer">{footer}</footer>}
      </div>
    </dialog>
  );
}

/* ---------- Toasts (one polite live region, always mounted) ---------- */

type ToastTone = 'success' | 'info' | 'warning';
interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}
const ToastContext = createContext<(message: string, tone?: ToastTone) => void>(() => {});

export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const counter = useRef(0);
  const dismiss = useCallback((id: number) => setItems((xs) => xs.filter((x) => x.id !== id)), []);
  const push = useCallback(
    (message: string, tone: ToastTone = 'success') => {
      const id = ++counter.current;
      setItems((xs) => [...xs.slice(-2), { id, message, tone }]);
      window.setTimeout(() => dismiss(id), 6000);
    },
    [dismiss],
  );
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="k-toasts" role="status" aria-live="polite" aria-atomic="false">
        {items.map((t) => (
          <div key={t.id} className={`k-toast k-toast--${t.tone}`}>
            {t.tone === 'success' && <Check aria-hidden size={18} />}
            <span className="k-toast__text">{t.message}</span>
            <IconButton icon={X} label="Dismiss" onClick={() => dismiss(t.id)} />
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

/* ---------- Copy and share ---------- */

export async function writeClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older browsers and some in-app webviews: fall back to a temporary selection.
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok: boolean;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}

/** A read-only link with a copy button. Feedback is spoken (toast) and shown on the button. */
export function CopyField({
  label,
  value,
  testId,
}: {
  label: string;
  value: string;
  testId?: string;
}) {
  const id = useId();
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 2500);
    return () => window.clearTimeout(t);
  }, [copied]);
  return (
    <div className="k-field">
      <label htmlFor={id} className="k-field__label">
        {label}
      </label>
      <div className="k-copy">
        <input
          id={id}
          className="k-input k-copy__input"
          data-testid={testId}
          readOnly
          value={value}
          onFocus={(e) => e.currentTarget.select()}
        />
        <Button
          variant="secondary"
          icon={copied ? Check : Copy}
          onClick={async () => {
            const ok = await writeClipboard(value);
            setCopied(ok);
            toast(
              ok ? 'Link copied' : 'Could not copy. Select the link and copy it.',
              ok ? 'success' : 'warning',
            );
          }}
        >
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
    </div>
  );
}

/**
 * Uses the device share sheet when there is one (WhatsApp appears there on phones), otherwise
 * copies the text. Never claims something was sent: sharing is finished in the other app.
 */
export function ShareButton({
  text,
  url,
  title,
  label = 'Share',
  variant = 'primary',
}: {
  text: string;
  url: string;
  title: string;
  label?: string;
  /** Secondary when sharing is not the next step (D83). */
  variant?: 'primary' | 'secondary';
}) {
  const toast = useToast();
  return (
    <Button
      variant={variant}
      icon={Share2}
      onClick={async () => {
        if (typeof navigator.share === 'function') {
          try {
            await navigator.share({ title, text, url });
            return;
          } catch (e) {
            // Cancelled by the person: nothing to report. Any other failure (blocked, not
            // allowed in this frame) falls through to copying instead.
            if (e instanceof DOMException && e.name === 'AbortError') return;
          }
        }
        const ok = await writeClipboard(`${text}\n${url}`);
        toast(
          ok
            ? 'Message copied. Paste it into WhatsApp or any chat.'
            : 'Could not copy the message.',
          ok ? 'success' : 'warning',
        );
      }}
    >
      {label}
    </Button>
  );
}
