'use client';
import { useEffect, useRef, type ReactNode } from 'react';

// Keep the modal under React control. Escape follows the same cancellation path as the button.
export function ReviewSheet({
  cancel,
  busy,
  children,
}: {
  cancel: () => Promise<void>;
  busy: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    const panel = d.closest<HTMLElement>('[data-panel-state]');
    d.showModal();
    d.querySelector<HTMLElement>('h3')?.focus();
    return () => {
      d.close();
      requestAnimationFrame(() =>
        panel?.querySelector<HTMLElement>('[role="status"]')?.focus({ preventScroll: true }),
      );
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label="Check before you approve"
      className="k-sheet k-review"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) void cancel();
      }}
    >
      <div className="k-sheet__panel k-stack">
        <span aria-hidden className="k-sheet__handle" />
        <h3 tabIndex={-1}>Check before you approve</h3>
        {children}
      </div>
    </dialog>
  );
}
