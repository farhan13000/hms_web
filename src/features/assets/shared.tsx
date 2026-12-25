import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';
import { usePermissions } from '@/auth/usePermission';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { cn } from '@/lib/utils';
import { assetTone } from './utils';

const TABS: { path: string; key: string; permission: string }[] = [
  { path: '/assets', key: 'register', permission: 'assets.view' },
  { path: '/assets/tickets', key: 'tickets', permission: 'assets.view' },
  { path: '/assets/ppm', key: 'ppm', permission: 'assets.view' },
  { path: '/assets/uptime', key: 'uptime', permission: 'assets.view' },
  { path: '/assets/report', key: 'report', permission: 'assets.ticket' },
];

/** The equipment screens as one row of tabs, each shown only with its permission. */
export function AssetsTabs() {
  const { t } = useTranslation();
  const has = usePermissions();
  return (
    <nav aria-label={t('assets.tabs.label')} className="-mt-1 mb-4 flex flex-wrap gap-1 border-b">
      {TABS.filter((tab) => has(tab.permission)).map((tab) => (
        <NavLink
          key={tab.path}
          to={tab.path}
          end
          className={({ isActive }) =>
            cn(
              'inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-medium',
              isActive ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
            )
          }
        >
          {t(`assets.tabs.${tab.key}`)}
        </NavLink>
      ))}
    </nav>
  );
}

/** An asset / ticket status, criticality or priority as a coloured pill; words from assets.status.* etc. */
export function AssetBadge({ value, group = 'status' }: { value: string; group?: 'status' | 'criticality' | 'priority' | 'type' }) {
  const { t } = useTranslation();
  return <StatusBadge tone={assetTone(value)}>{t(`assets.${group}.${value}`, { defaultValue: value })}</StatusBadge>;
}
