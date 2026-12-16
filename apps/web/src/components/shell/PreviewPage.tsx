import type { ReactNode } from 'react';
import { Construction } from 'lucide-react';
import { Notice } from '../ui/Display';

/** Honest placeholder for destinations whose full screens belong to later prompts. */
export function PreviewNotice({ children }: { children?: ReactNode }) {
  return (
    <Notice tone="neutral" title="Preview destination">
      {children ?? 'This screen is a placeholder. The full version arrives in a later build.'}
    </Notice>
  );
}

export function PlaceholderBlock({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="k-placeholder">
      <Construction aria-hidden size={22} />
      <div>
        <h2 className="k-placeholder__title">{title}</h2>
        <div className="k-muted k-small">{children}</div>
      </div>
    </div>
  );
}
