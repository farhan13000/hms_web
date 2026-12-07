import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { domainBorder, domainText, visibleMenu } from '@/app/layout/menu';
import { useAuthStore } from '@/auth/store';
import { usePermission } from '@/auth/usePermission';
import { EmptyState } from '@/components/hms/EmptyState';
import { PageHeader } from '@/components/hms/PageHeader';
import { cn } from '@/lib/utils';
import { ApiStatus } from '../components/ApiStatus';
import { SetupChecklist } from '../components/SetupChecklist';

/** Start page: a tile for every module this user may open. Real dashboards come with each module. */
export function DashboardPage() {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const canManageSettings = usePermission('admin.settings.manage');
  const canViewMasters = usePermission('admin.masters.view');
  const canSetUp = canManageSettings && canViewMasters;
  const items = visibleMenu(user?.permissions ?? [])
    .flatMap((g) => g.items)
    .filter((i) => i.path !== '/');

  return (
    <>
      <PageHeader
        title={t('dashboard.welcome', { name: user?.name ?? '' })}
        description={t('dashboard.subtitle')}
        actions={<ApiStatus />}
      />
      {canSetUp && <SetupChecklist />}
      {items.length === 0 ? (
        <EmptyState title={t('dashboard.noModules')} description={t('dashboard.noModulesHint')} />
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {items.map((item) => (
            <li key={item.key}>
              <Link
                to={item.path}
                className={cn(
                  'flex min-h-16 items-center gap-3 rounded-lg border border-l-4 bg-background p-4 transition-colors hover:bg-muted',
                  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                  domainBorder[item.domain],
                )}
              >
                <item.icon className={cn('size-6 shrink-0', domainText[item.domain])} aria-hidden />
                <span className="font-medium">{t(item.labelKey)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
