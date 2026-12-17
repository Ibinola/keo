'use client';

import { useEffect, useState } from 'react';
import { buildShareUrl, CONFIGURED_ORIGIN, isDeviceLocal, sharePath } from '../../lib/share';

/**
 * Contribution link for `code`: the configured public origin if one is set, otherwise the origin
 * this page is open on. Until the page knows its origin (first render) the link is relative.
 * `deviceOnly` is true for localhost links, which other phones and computers cannot open.
 */
export function useShareUrl(code: string): { url: string; deviceOnly: boolean } {
  const [origin, setOrigin] = useState<string | null>(CONFIGURED_ORIGIN);
  useEffect(() => {
    if (!CONFIGURED_ORIGIN) setOrigin(window.location.origin);
  }, []);
  if (!origin) return { url: sharePath(code), deviceOnly: false };
  return { url: buildShareUrl(code, origin), deviceOnly: isDeviceLocal(origin) };
}
