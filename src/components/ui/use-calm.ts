'use client';

import { useEffect, useState } from 'react';
import { useReducedMotion } from 'framer-motion';

/**
 * Should motion be turned down? Yes when the device asks for it, and also when
 * the person chose "Reduce motion on this site" in Settings → Accessibility
 * (stored in this browser, applied as <html data-motion="reduced"> before paint;
 * the CSS side takes effect at once, this hook from the first effect, so server
 * and browser render the same thing).
 */
export function useCalm(): boolean {
  const device = useReducedMotion();
  const [site, setSite] = useState(false);
  useEffect(() => { setSite(document.documentElement.getAttribute('data-motion') === 'reduced'); }, []);
  return Boolean(device) || site;
}
