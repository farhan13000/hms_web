import { createBrowserRouter, type RouteObject } from 'react-router';
import { AuthGate } from '@/auth/AuthGate';
import { RequireAuth, RequirePermission } from '@/auth/guards';
import { UsersPage } from '@/features/admin/users/UsersPage';
import { ChangePasswordPage } from '@/features/auth/pages/ChangePasswordPage';
import { LoginPage } from '@/features/auth/pages/LoginPage';
import { ComingSoonPage } from '@/features/home/pages/ComingSoonPage';
import { DashboardPage } from '@/features/home/pages/DashboardPage';
import { ForbiddenPage } from '@/features/home/pages/ForbiddenPage';
import { NotFoundPage } from '@/features/home/pages/NotFoundPage';
import { AppShell } from './layout/AppShell';
import { COMING_SOON_ITEMS } from './layout/menu';

/** A page that needs one permission. */
const guarded = (permission: string, route: RouteObject): RouteObject => ({
  element: <RequirePermission permission={permission} />,
  children: [route],
});

export const routes: RouteObject[] = [
  {
    element: <AuthGate />,
    children: [
      { path: '/login', element: <LoginPage /> },
      {
        element: <RequireAuth allowPendingPasswordChange />,
        children: [{ path: '/change-password', element: <ChangePasswordPage /> }],
      },
      {
        element: <RequireAuth />,
        children: [
          {
            element: <AppShell />,
            children: [
              { path: '/', element: <DashboardPage /> },
              guarded('admin.users.view', { path: '/admin/users', element: <UsersPage /> }),
              ...COMING_SOON_ITEMS.map((item) =>
                guarded(item.permission ?? '', {
                  path: item.path,
                  element: <ComingSoonPage labelKey={item.labelKey} />,
                }),
              ),
              { path: '/forbidden', element: <ForbiddenPage /> },
              { path: '*', element: <NotFoundPage /> },
            ],
          },
        ],
      },
    ],
  },
];

export const router = createBrowserRouter(routes);
