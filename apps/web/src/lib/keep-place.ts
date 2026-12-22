'use client';
import { useEffect, useRef } from 'react';

/**
 * Keeps the reader's place when a block that is entirely above the screen changes height. Browsers
 * with scroll anchoring do this themselves; Safari has not, so it is done here only where the
 * browser says it does not. A block that is on screen never causes a scroll.
 */
export function useKeepPlace<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || CSS.supports('overflow-anchor', 'auto')) return;
    let height = el.offsetHeight;
    const seen = new ResizeObserver(() => {
      const change = el.offsetHeight - height;
      height = el.offsetHeight;
      // The bottom edge before the change: above the top of the screen means all of it was.
      if (change !== 0 && el.getBoundingClientRect().bottom - change <= 0)
        window.scrollBy({ top: change, behavior: 'instant' });
    });
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  return ref;
}
