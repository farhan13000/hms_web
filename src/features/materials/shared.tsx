import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';
import { useListMaterialItems, useListMaterialStores, useListVendors } from '@/api/generated/materials/materials';
import type { MaterialItem } from '@/api/generated/model';
import { usePermissions } from '@/auth/usePermission';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { statusTone } from './utils';

const TABS: { path: string; key: string; anyOf: string[] }[] = [
  { path: '/procurement', key: 'inbox', anyOf: ['procurement.approve.l1', 'procurement.approve.l2', 'procurement.approve.l3', 'procurement.approve.l4'] },
  { path: '/procurement/requisitions', key: 'requisitions', anyOf: ['procurement.view'] },
  { path: '/procurement/rfqs', key: 'rfqs', anyOf: ['procurement.view'] },
  { path: '/procurement/pos', key: 'pos', anyOf: ['procurement.view'] },
  { path: '/procurement/invoices', key: 'invoices', anyOf: ['procurement.view'] },
  { path: '/procurement/indents', key: 'indents', anyOf: ['procurement.view'] },
  { path: '/procurement/reorder', key: 'reorder', anyOf: ['procurement.reports'] },
  { path: '/procurement/vendors', key: 'vendors', anyOf: ['procurement.view'] },
  { path: '/procurement/items', key: 'items', anyOf: ['procurement.view'] },
];

/** The procurement screens as one row of tabs, each shown only with its permission. */
export function MaterialsTabs() {
  const { t } = useTranslation();
  const has = usePermissions();
  return (
    <nav aria-label={t('materials.tabs.label')} className="-mt-1 mb-4 flex flex-wrap gap-1 border-b">
      {TABS.filter((tab) => tab.anyOf.some(has)).map((tab) => (
        <NavLink
          key={tab.path}
          to={tab.path}
          end={tab.path === '/procurement'}
          className={({ isActive }) =>
            cn(
              'inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-medium',
              isActive
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )
          }
        >
          {t(`materials.tabs.${tab.key}`)}
        </NavLink>
      ))}
    </nav>
  );
}

/** Status in a coloured pill, the words from materials.status.*. */
export function Status({ value }: { value: string }) {
  const { t } = useTranslation();
  return <StatusBadge tone={statusTone(value)}>{t(`materials.status.${value}`, { defaultValue: value })}</StatusBadge>;
}

/** Loading / error / empty handling around a list, so no screen is ever blank. */
export function ListShell({
  isLoading,
  error,
  onRetry,
  count,
  empty,
  children,
}: {
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
  count: number | undefined;
  empty: ReactNode;
  children: ReactNode;
}) {
  if (isLoading) {
    return (
      <div className="space-y-2" aria-busy>
        {[0, 1, 2].map((k) => (
          <Skeleton key={k} className="h-12 w-full" />
        ))}
      </div>
    );
  }
  if (error) return <ErrorState error={error} onRetry={onRetry} />;
  if (!count) return <EmptyState title={empty} />;
  return <>{children}</>;
}

/** Previous / next for a paged list. */
export function Pager({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const { t } = useTranslation();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <div className="mt-3 flex items-center justify-end gap-2 text-sm">
      <span className="text-muted-foreground">{t('materials.common.page', { page, pages })}</span>
      <Button variant="outline" size="icon" className="size-11" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label={t('materials.common.prev')}>
        <ChevronLeft aria-hidden />
      </Button>
      <Button variant="outline" size="icon" className="size-11" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label={t('materials.common.next')}>
        <ChevronRight aria-hidden />
      </Button>
    </div>
  );
}

/** A native select styled like the inputs (fast with the keyboard, works in tests). */
export function NativeSelect({
  id,
  value,
  onChange,
  children,
  label,
  className,
  disabled,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
  label?: string;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <select
      id={id}
      aria-label={label}
      className={cn('h-11 w-full rounded-md border bg-background px-2 text-sm', className)}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
    >
      {children}
    </select>
  );
}

/** Active vendors to choose from (a vendor with KYC gaps shows them; the API refuses a PO to it). */
export function VendorSelect({
  id,
  value,
  onChange,
  label,
}: {
  id?: string;
  value: string;
  onChange: (id: string) => void;
  label?: string;
}) {
  const { t } = useTranslation();
  const { data } = useListVendors({ status: 'ACTIVE', pageSize: 100 });
  return (
    <NativeSelect id={id} value={value} onChange={onChange} label={label}>
      <option value="">{t('materials.common.chooseVendor')}</option>
      {data?.items.map((v) => (
        <option key={v.id} value={v.id}>
          {v.name}
          {v.compliance.length ? ` (${t('materials.vendors.notCompliant')})` : ''}
        </option>
      ))}
    </NativeSelect>
  );
}

/** Stores to choose from; `departmentOnly` limits it to department sub-stores. */
export function StoreSelect({
  id,
  value,
  onChange,
  departmentOnly,
  label,
  allowEmpty,
}: {
  id?: string;
  value: string;
  onChange: (id: string) => void;
  departmentOnly?: boolean;
  label?: string;
  allowEmpty?: string;
}) {
  const { t } = useTranslation();
  const { data } = useListMaterialStores();
  const stores = (data ?? []).filter((s) => s.isActive && (!departmentOnly || s.type === 'DEPARTMENT'));
  return (
    <NativeSelect id={id} value={value} onChange={onChange} label={label}>
      <option value="">{allowEmpty ?? t('materials.common.chooseStore')}</option>
      {stores.map((s) => (
        <option key={s.id} value={s.id}>
          {s.name} ({s.code})
        </option>
      ))}
    </NativeSelect>
  );
}

/** Type 2+ letters of an item name or code, pick from the list (non-drug items). */
export function ItemPicker({ onPick, label }: { onPick: (item: MaterialItem) => void; label?: string }) {
  const { t } = useTranslation();
  const id = useId();
  const [search, setSearch] = useState('');
  const enabled = search.trim().length >= 2;
  const { data, isFetching } = useListMaterialItems(
    { search: search.trim(), pageSize: 8, active: 'true' },
    { query: { enabled } },
  );
  return (
    <div className="relative">
      <label htmlFor={id} className="sr-only">
        {label ?? t('materials.common.addItem')}
      </label>
      <Search className="pointer-events-none absolute top-3 left-3 size-5 text-muted-foreground" aria-hidden />
      <Input
        id={id}
        className="h-11 pl-10"
        placeholder={label ?? t('materials.common.addItem')}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        autoComplete="off"
      />
      {enabled && (
        <ul role="listbox" aria-label={t('materials.common.matches')} className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-md border bg-popover shadow">
          {isFetching && !data ? (
            <li className="p-3 text-sm text-muted-foreground">{t('common.loading')}</li>
          ) : data?.items.length ? (
            data.items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={false}
                  className="flex min-h-11 w-full items-center justify-between gap-2 px-3 text-left hover:bg-muted"
                  onClick={() => {
                    onPick(item);
                    setSearch('');
                  }}
                >
                  <span>{item.name}</span>
                  <span className="font-mono text-xs text-muted-foreground">{item.code}</span>
                </button>
              </li>
            ))
          ) : (
            <li className="p-3 text-sm text-muted-foreground">{t('materials.common.noMatch')}</li>
          )}
        </ul>
      )}
    </div>
  );
}
