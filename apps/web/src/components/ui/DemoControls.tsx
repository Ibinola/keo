import type { ReactNode } from 'react';
import { DemoLabel } from './Keo';

/** Stand-ins for another person's device or the network, so one person can try a whole journey. */
export function DemoControls({
  children,
  note = 'These stand in for the other person’s device and the network, so you can try the whole journey on your own.',
}: {
  children: ReactNode;
  note?: string;
}) {
  return (
    <div className="k-demo-controls k-stack" role="group" aria-label="Demonstration controls">
      <DemoLabel>Demonstration controls</DemoLabel>
      <p className="k-small k-muted">{note}</p>
      <div className="k-row">{children}</div>
    </div>
  );
}
