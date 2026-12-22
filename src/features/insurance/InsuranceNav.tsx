import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';
import { usePermissions } from '@/auth/usePermission';
import { cn } from '@/lib/utils';

const TABS: { path: string; key: string; anyOf: string[] }[] = [
  { path: '/billing/insurance', key: 'board', anyOf: ['insurance.view'] },
  { path: '/billing/insurance/claims', key: 'claims', anyOf: ['insurance.view'] },
  { path: '/billing/insurance/ageing', key: 'ageing', anyOf: ['insurance.view', 'billing.ip.view'] },
  { path: '/billing/insurance/payers', key: 'payers', anyOf: ['insurance.view', 'billing.ip.view'] },
];

/** The insurance desk screens as one row of tabs (links), each shown only with its permission. */
export function InsuranceNav() {
  const { t } = useTranslation();
  const has = usePermissions();
  return (
    <nav aria-label={t('insurance.tabs.label')} className="-mt-1 mb-4 flex flex-wrap gap-1 border-b">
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
          {t(`insurance.tabs.${tab.key}`)}
        </NavLink>
      ))}
    </nav>
  );
}
