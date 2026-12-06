import { useSyncExternalStore } from 'react';

const MOBILE_BREAKPOINT = 768;
const query = `(max-width: ${MOBILE_BREAKPOINT - 1}px)`;

// Rewritten from the shadcn version (which set state inside an effect) to subscribe to the media query directly.
const subscribe = (onChange: () => void) => {
  const mql = window.matchMedia(query);
  mql.addEventListener('change', onChange);
  return () => mql.removeEventListener('change', onChange);
};
const getSnapshot = () => window.matchMedia(query).matches;

/** True below 768 px (phones; tablets in portrait are 768+). The sidebar becomes a drawer then. */
export function useIsMobile(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}
