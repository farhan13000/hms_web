import { useMutation, useQueryClient, type QueryClient, type UseQueryResult } from '@tanstack/react-query';
import type { ColumnDef, PaginationState } from '@tanstack/react-table';
import { MoreHorizontal, Plus, type LucideIcon } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { isNetworkError, problemOf } from '@/api/problem';
import { usePermission } from '@/auth/usePermission';
import { ConfirmDialog } from '@/components/hms/ConfirmDialog';
import { DataTable } from '@/components/hms/DataTable';
import { EmptyState } from '@/components/hms/EmptyState';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { invalidateMasters } from './cache';
import { FormSheet } from './SheetForm';

/** code is left out by masters without one (suppliers): the Code column is then hidden. */
export type MasterRow = { id: string; code?: string; name: string; isActive: boolean };
type Page<T> = { items: T[]; total: number; page: number; pageSize: number };
export type ListParams = { search?: string; active?: 'true' | 'false'; page: number; pageSize: number };

/**
 * One screen for every master (departments, doctors, services, ...): a server-side list with search, an
 * active filter and paging; a side sheet to add or edit; deactivate behind a confirmation, activate in one click.
 * Masters are never deleted: deactivated rows stay on old records and disappear from pickers.
 */
export function MasterListPage<T extends MasterRow, F extends object = object>({
  kind,
  icon,
  useList,
  filters,
  columns: extraColumns,
  columnLabels: extraLabels,
  toolbar,
  filtering: extraFiltering = false,
  setActive,
  renderForm,
  headerActions,
  managePermission = 'admin.masters.manage',
  invalidate = invalidateMasters,
  showCode = true,
  searchPlaceholder,
}: {
  /** i18n group under masters.* (title, description, add, empty texts) */
  kind: string;
  icon: LucideIcon;
  /** The list hook (a module-level function that calls the generated list hook). */
  useList: (params: ListParams & Partial<F>) => UseQueryResult<Page<T>, unknown>;
  /** The page's own filter values (department type, category, ...), passed to useList. */
  filters?: F;
  /** Columns between Name and Status. */
  columns: ColumnDef<T>[];
  columnLabels: Record<string, string>;
  /** Extra filter controls next to the search box. */
  toolbar?: ReactNode;
  /** True while one of the page's own filters is set (changes the empty-list text). */
  filtering?: boolean;
  setActive: (id: string, active: boolean) => Promise<unknown>;
  /** The add / edit form (inside a side sheet). item undefined = add. */
  renderForm: (props: { item?: T; onDone: () => void }) => ReactNode;
  headerActions?: ReactNode;
  /** Who may add, edit and (de)activate (stock masters: stock.master). */
  managePermission?: string;
  /** What to reload after a change (default: the admin masters). */
  invalidate?: (queryClient: QueryClient) => Promise<unknown>;
  showCode?: boolean;
  searchPlaceholder?: string;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const canManage = usePermission(managePermission);
  const [search, setSearch] = useState('');
  const [active, setActiveFilter] = useState<'all' | 'true' | 'false'>('all');
  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize: 20 });
  const [sheet, setSheet] = useState<{ item?: T } | null>(null);
  const [confirm, setConfirm] = useState<T | null>(null);

  const base: ListParams = {
    search: search || undefined,
    active: active === 'all' ? undefined : active,
    page: pagination.pageIndex + 1,
    pageSize: pagination.pageSize,
  };
  // TypeScript cannot prove that spreading a generic F gives Partial<F>; it does.
  const list = useList({ ...filters, ...base } as ListParams & Partial<F>);

  const toggle = useMutation({
    mutationFn: ({ item, to }: { item: T; to: boolean }) => setActive(item.id, to),
    onSuccess: async (_res, { item, to }) => {
      toast.success(t(to ? 'masters.common.activated' : 'masters.common.deactivated', { name: item.name }));
      setConfirm(null);
      await invalidate(queryClient);
    },
    onError: (error) => {
      const problem = problemOf(error);
      toast.error(
        problem?.code.endsWith('_NOT_FOUND')
          ? t('masters.errors.notFound')
          : isNetworkError(error)
            ? t('errors.network')
            : (problem?.detail ?? t('errors.generic')),
      );
    },
  });
  const { mutate: toggleMutate } = toggle;

  const labels = useMemo(
    () => ({
      code: t('masters.common.code'),
      name: t('masters.common.name'),
      ...extraLabels,
      status: t('masters.common.status'),
    }),
    [t, extraLabels],
  );

  const columns = useMemo<ColumnDef<T>[]>(() => {
    const codeColumn: ColumnDef<T>[] = [
      {
        id: 'code',
        header: labels.code,
        enableHiding: false,
        cell: ({ row }) => <span className="font-mono text-sm font-medium">{row.original.code}</span>,
      },
    ];
    const cols: ColumnDef<T>[] = [
      ...(showCode ? codeColumn : []),
      { id: 'name', header: labels.name, enableHiding: false, cell: ({ row }) => row.original.name },
      ...extraColumns,
      {
        id: 'status',
        header: labels.status,
        cell: ({ row }) =>
          row.original.isActive ? (
            <StatusBadge tone="success">{t('masters.common.active')}</StatusBadge>
          ) : (
            <StatusBadge tone="neutral">{t('masters.common.inactive')}</StatusBadge>
          ),
      },
    ];
    if (canManage) {
      cols.push({
        id: 'actions',
        enableHiding: false,
        header: () => <span className="sr-only">{t('masters.common.actions')}</span>,
        cell: ({ row }) => {
          const item = row.original;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-lg"
                  aria-label={t('masters.common.actionsFor', { name: item.name })}
                >
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem className="min-h-11" onSelect={() => setSheet({ item })}>
                  {t('masters.common.edit')}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                {item.isActive ? (
                  <DropdownMenuItem
                    className="min-h-11"
                    variant="destructive"
                    onSelect={() => setConfirm(item)}
                  >
                    {t('masters.common.deactivate')}
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem className="min-h-11" onSelect={() => toggleMutate({ item, to: true })}>
                    {t('masters.common.activate')}
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
      });
    }
    return cols;
  }, [labels, extraColumns, canManage, t, toggleMutate, showCode]);

  const resetPage = () => setPagination((p) => ({ ...p, pageIndex: 0 }));
  const filtering = !!search || active !== 'all' || extraFiltering;
  const addButton = canManage && (
    <Button className="min-h-11" onClick={() => setSheet({})}>
      <Plus aria-hidden />
      {t(`masters.${kind}.add`)}
    </Button>
  );

  return (
    <>
      <PageHeader
        title={t(`masters.${kind}.title`)}
        description={t(`masters.${kind}.description`)}
        actions={
          <>
            {canManage && headerActions}
            {addButton}
          </>
        }
      />
      <DataTable
        columns={columns}
        columnLabels={labels}
        data={list.data?.items}
        total={list.data?.total ?? 0}
        getRowId={(r) => r.id}
        pagination={pagination}
        onPaginationChange={setPagination}
        search={search}
        onSearchChange={(v) => {
          setSearch(v);
          resetPage();
        }}
        searchPlaceholder={searchPlaceholder ?? t('masters.common.searchPlaceholder')}
        toolbar={
          <>
            {toolbar}
            <Select
              value={active}
              onValueChange={(v) => {
                setActiveFilter(v as typeof active);
                resetPage();
              }}
            >
              <SelectTrigger className="min-h-11 w-40" aria-label={t('masters.common.filter.label')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('masters.common.filter.all')}</SelectItem>
                <SelectItem value="true">{t('masters.common.filter.active')}</SelectItem>
                <SelectItem value="false">{t('masters.common.filter.inactive')}</SelectItem>
              </SelectContent>
            </Select>
          </>
        }
        isLoading={list.isPending}
        error={list.isError ? list.error : undefined}
        onRetry={() => void list.refetch()}
        empty={
          filtering ? (
            <EmptyState
              title={t('masters.common.emptyFilteredTitle')}
              description={t('masters.common.emptyFilteredText')}
            />
          ) : (
            <EmptyState
              icon={icon}
              title={t(`masters.${kind}.emptyTitle`)}
              description={t(`masters.${kind}.emptyText`)}
              action={addButton || undefined}
            />
          )
        }
      />

      <FormSheet open={!!sheet} onOpenChange={(open) => !open && setSheet(null)}>
        {sheet && renderForm({ item: sheet.item, onDone: () => setSheet(null) })}
      </FormSheet>
      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={confirm ? t('masters.common.deactivateTitle', { name: confirm.name }) : ''}
        description={t('masters.common.deactivateText')}
        confirmLabel={t('masters.common.deactivate')}
        destructive
        pending={toggle.isPending}
        onConfirm={() => confirm && toggle.mutate({ item: confirm, to: false })}
      />
    </>
  );
}
