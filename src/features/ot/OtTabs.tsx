import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';
import { usePermissions } from '@/auth/usePermission';
import { cn } from '@/lib/utils';

const TABS: { path: string; key: string; anyOf: string[] }[] = [
  { path: '/ot', key: 'schedule', anyOf: ['ot.view'] },
  { path: '/ot/new', key: 'request', anyOf: ['ot.request'] },
  { path: '/ot/pacu', key: 'pacu', anyOf: ['ot.view'] },
  { path: '/ot/masters', key: 'masters', anyOf: ['ot.master.manage'] },
];

/** The OT screens as one row of tabs (links), each shown only with its permission. */
export function OtTabs() {
  const { t } = useTranslation();
  const has = usePermissions();
  return (
    <nav aria-label={t('ot.tabs.label')} className="-mt-1 mb-4 flex flex-wrap gap-1 border-b">
      {TABS.filter((tab) => tab.anyOf.some(has)).map((tab) => (
        <NavLink
          key={tab.path}
          to={tab.path}
          end
          className={({ isActive }) =>
            cn(
              'inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-medium',
              isActive
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )
          }
        >
          {t(`ot.tabs.${tab.key}`)}
        </NavLink>
      ))}
    </nav>
  );
}
