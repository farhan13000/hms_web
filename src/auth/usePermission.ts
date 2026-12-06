import { hasPermission, useAuthStore } from './store';

/** True when the signed-in user has the permission (e.g. "billing.refund"). */
export const usePermission = (code: string): boolean => useAuthStore((s) => hasPermission(s.user, code));
