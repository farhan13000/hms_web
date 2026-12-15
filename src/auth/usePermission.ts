import { hasPermission, useAuthStore } from './store';

/** True when the signed-in user has the permission (e.g. "billing.refund"). */
export const usePermission = (code: string): boolean => useAuthStore((s) => hasPermission(s.user, code));

/** A checker for several permissions at once: `const has = usePermissions(); has('ipd.admit')`. */
export function usePermissions(): (code: string) => boolean {
  const user = useAuthStore((s) => s.user);
  return (code: string) => hasPermission(user, code);
}
