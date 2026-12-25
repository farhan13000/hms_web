import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';
import { usePermissions } from '@/auth/usePermission';
import { cn } from '@/lib/utils';

const TABS: { path: string; key: string; anyOf: string[] }[] = [
  { path: '/icu', key: 'board', anyOf: ['icu.view'] },
  { path: '/icu/alarms', key: 'alarms', anyOf: ['icu.view'] },
  { path: '/icu/reports/bundles', key: 'report', anyOf: ['icu.view'] },
];

/** The ICU screens as one row of tabs (links), each shown only with its permission. */
export function IcuTabs() {
  const { t } = useTranslation();
  const has = usePermissions();
  return (
    <nav aria-label={t('icu.tabs.label')} className="-mt-1 mb-4 flex flex-wrap gap-1 border-b">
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
          {t(`icu.tabs.${tab.key}`)}
        </NavLink>
      ))}
    </nav>
  );
}
