import type { ReactNode } from 'react';
import { usePermission } from './usePermission';

/** Renders children only with the permission: <Can permission="admin.users.manage"><Button/></Can>. */
export function Can({
  permission,
  children,
  fallback = null,
}: {
  permission: string;
  children: ReactNode;
  fallback?: ReactNode;
}) {
  return usePermission(permission) ? children : fallback;
}
