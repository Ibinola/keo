'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/**
 * A heading that takes focus when its section appears in place of the button that opened it, so
 * keyboard and screen-reader users continue from the new content instead of the top of the page.
 */
export function FocusHeading({
  as: H = 'h3',
  className,
  children,
}: {
  as?: 'h1' | 'h2' | 'h3';
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <H ref={ref} tabIndex={-1} className={className}>
      {children}
    </H>
  );
}
