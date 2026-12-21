import type { ReactNode } from 'react';
import { Construction } from 'lucide-react';

/** Sample content for the design preview's shell frames. */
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
