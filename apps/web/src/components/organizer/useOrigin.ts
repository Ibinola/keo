'use client';

import { useEffect, useState } from 'react';
import { CONFIGURED_ORIGIN } from '../../lib/share';

/** Configured public origin, else the origin this page is open on (null until the page knows it). */
export function useOrigin(): string | null {
  const [origin, setOrigin] = useState<string | null>(CONFIGURED_ORIGIN);
  useEffect(() => {
    if (!CONFIGURED_ORIGIN) setOrigin(window.location.origin);
  }, []);
  return origin;
}
