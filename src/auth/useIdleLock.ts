import { useEffect, useRef } from 'react';

export const IDLE_LOCK_MS = 15 * 60_000;
const ACTIVITY = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;
const CHECK_EVERY_MS = 15_000;

/**
 * Calls onIdle once after `ms` without mouse, keyboard or touch activity. It compares clock times instead of
 * trusting one long timer, so a computer that slept for an hour locks as soon as it wakes up.
 */
export function useIdleLock(onIdle: () => void, ms = IDLE_LOCK_MS): void {
  const callback = useRef(onIdle);
  useEffect(() => {
    callback.current = onIdle;
  });

  useEffect(() => {
    let last = Date.now();
    let fired = false;
    const activity = () => {
      last = Date.now();
    };
    const check = () => {
      if (!fired && Date.now() - last >= ms) {
        fired = true;
        callback.current();
      }
    };
    ACTIVITY.forEach((e) => window.addEventListener(e, activity, { passive: true }));
    document.addEventListener('visibilitychange', check);
    const timer = setInterval(check, Math.min(CHECK_EVERY_MS, ms));
    return () => {
      ACTIVITY.forEach((e) => window.removeEventListener(e, activity));
      document.removeEventListener('visibilitychange', check);
      clearInterval(timer);
    };
  }, [ms]);
}
