import { Navigate, Outlet, useLocation } from 'react-router';
import { ForbiddenPage } from '@/features/home/pages/ForbiddenPage';
import { LockScreen } from './LockScreen';
import { useAuthStore } from './store';
import { usePermission } from './usePermission';

/**
 * Pages behind sign-in. Not signed in → login page (and back here afterwards). A temporary password must be
 * changed first, except on the change-password page itself (allowPendingPasswordChange).
 */
export function RequireAuth({
  allowPendingPasswordChange = false,
}: {
  allowPendingPasswordChange?: boolean;
}) {
  const status = useAuthStore((s) => s.status);
  const user = useAuthStore((s) => s.user);
  const location = useLocation();

  if (status === 'locked') return <LockScreen />;
  if (status !== 'authenticated' || !user) {
    return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  }
  if (user.mustChangePassword && !allowPendingPasswordChange)
    return <Navigate to="/change-password" replace />;
  return <Outlet />;
}

/** Pages that need one permission; without it the 403 page shows (the menu hides the link anyway). */
export function RequirePermission({ permission }: { permission: string }) {
  return usePermission(permission) ? <Outlet /> : <ForbiddenPage />;
}
