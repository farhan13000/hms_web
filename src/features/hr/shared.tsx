import { Search } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';
import { useListHrEmployees } from '@/api/generated/hr/hr';
import { useListDepartments } from '@/api/generated/masters-departments/masters-departments';
import type { HrEmployeeSummary } from '@/api/generated/model';
import { usePermissions } from '@/auth/usePermission';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Input } from '@/components/ui/input';
import { ForbiddenPage } from '@/features/home/pages/ForbiddenPage';
import { NativeSelect } from '@/features/materials/shared';
import { cn } from '@/lib/utils';
import { hrTone } from './utils';

export { ListShell, NativeSelect, Pager } from '@/features/materials/shared';

const TABS: { path: string; key: string; anyOf: string[] }[] = [
  { path: '/hr/employees', key: 'employees', anyOf: ['hr.view'] },
  { path: '/hr/roster', key: 'roster', anyOf: ['hr.view', 'hr.roster.manage', 'hr.roster.approve'] },
  { path: '/hr/attendance', key: 'attendance', anyOf: ['hr.attendance.manage'] },
  { path: '/hr/leave', key: 'leave', anyOf: ['hr.view', 'hr.leave.approve'] },
  { path: '/hr/credentials', key: 'credentials', anyOf: ['hr.view'] },
  { path: '/hr/privileges', key: 'privileges', anyOf: ['hr.view', 'hr.privilege.approve'] },
  { path: '/hr/exits', key: 'exits', anyOf: ['hr.view'] },
];

/** The HR screens as one row of tabs, each shown only with its permission. */
export function HrTabs() {
  const { t } = useTranslation();
  const has = usePermissions();
  return (
    <nav aria-label={t('hr.tabs.label')} className="-mt-1 mb-4 flex flex-wrap gap-1 border-b">
      {TABS.filter((tab) => tab.anyOf.some(has)).map((tab) => (
        <NavLink
          key={tab.path}
          to={tab.path}
          className={({ isActive }) =>
            cn(
              'inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-medium',
              isActive
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )
          }
        >
          {t(`hr.tabs.${tab.key}`)}
        </NavLink>
      ))}
    </nav>
  );
}

/** A page that opens with any one of several permissions (the router guard takes only one). */
export function AnyOf({ permissions, children }: { permissions: string[]; children: ReactNode }) {
  const has = usePermissions();
  return permissions.some(has) ? <>{children}</> : <ForbiddenPage />;
}

/** Status in a coloured pill, the words from hr.status.*. */
export function Status({ value }: { value: string }) {
  const { t } = useTranslation();
  return <StatusBadge tone={hrTone(value)}>{t(`hr.status.${value}`, { defaultValue: value })}</StatusBadge>;
}

/** Active departments to choose from. */
export function DeptSelect({
  id,
  value,
  onChange,
  label,
  allowEmpty,
  className,
}: {
  id?: string;
  value: string;
  onChange: (id: string) => void;
  label?: string;
  allowEmpty?: string;
  className?: string;
}) {
  const { t } = useTranslation();
  const { data } = useListDepartments({ active: 'true', pageSize: 100 });
  return (
    <NativeSelect id={id} value={value} onChange={onChange} label={label ?? t('hr.common.department')} className={className}>
      <option value="">{allowEmpty ?? t('hr.common.chooseDepartment')}</option>
      {data?.items.map((d) => (
        <option key={d.id} value={d.id}>
          {d.name}
        </option>
      ))}
    </NativeSelect>
  );
}

/** Type 2+ letters of a name or employee number, pick from the list. */
export function EmployeePicker({
  onPick,
  label,
}: {
  onPick: (employee: HrEmployeeSummary) => void;
  label?: string;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [search, setSearch] = useState('');
  const enabled = search.trim().length >= 2;
  const { data, isFetching } = useListHrEmployees({ search: search.trim(), pageSize: 8 }, { query: { enabled } });
  return (
    <div className="relative">
      <label htmlFor={id} className="sr-only">
        {label ?? t('hr.common.findEmployee')}
      </label>
      <Search className="pointer-events-none absolute top-3 left-3 size-5 text-muted-foreground" aria-hidden />
      <Input
        id={id}
        className="h-11 pl-10"
        placeholder={label ?? t('hr.common.findEmployee')}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        autoComplete="off"
      />
      {enabled && (
        <ul role="listbox" aria-label={t('hr.common.matches')} className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-md border bg-popover shadow">
          {isFetching && !data ? (
            <li className="p-3 text-sm text-muted-foreground">{t('common.loading')}</li>
          ) : data?.items.length ? (
            data.items.map((e) => (
              <li key={e.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={false}
                  className="flex min-h-11 w-full items-center justify-between gap-2 px-3 text-left hover:bg-muted"
                  onClick={() => {
                    onPick(e);
                    setSearch('');
                  }}
                >
                  <span>{e.name}</span>
                  <span className="font-mono text-xs text-muted-foreground">{e.empNo}</span>
                </button>
              </li>
            ))
          ) : (
            <li className="p-3 text-sm text-muted-foreground">{t('hr.common.noMatch')}</li>
          )}
        </ul>
      )}
    </div>
  );
}

/** A labelled native select (fast with the keyboard). */
export function SelectField({
  id,
  label,
  value,
  onChange,
  options,
  empty,
}: {
  id: string;
  label: ReactNode;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  empty?: string;
}) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <NativeSelect id={id} value={value} onChange={onChange}>
        {empty !== undefined && <option value="">{empty}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}
