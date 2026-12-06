import { keepPreviousData, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef, PaginationState } from '@tanstack/react-table';
import { MoreHorizontal, Plus, UserPlus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  getListUsersQueryKey,
  useActivateUser,
  useDeactivateUser,
  useListUsers,
  useResetUserPassword,
} from '@/api/generated/admin-users/admin-users';
import type { ListUsersActive, UserSummary } from '@/api/generated/model';
import { isNetworkError, problemOf } from '@/api/problem';
import { Can } from '@/auth/Can';
import { usePermission } from '@/auth/usePermission';
import { ConfirmDialog } from '@/components/hms/ConfirmDialog';
import { DataTable } from '@/components/hms/DataTable';
import { DateText } from '@/components/hms/DateText';
import { EmptyState } from '@/components/hms/EmptyState';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { RolesDialog } from './RolesDialog';
import { TemporaryPasswordDialog } from './TemporaryPasswordDialog';
import { UserFormDialog } from './UserFormDialog';

type Dialog =
  | { kind: 'create' }
  | { kind: 'edit'; user: UserSummary }
  | { kind: 'roles'; user: UserSummary }
  | { kind: 'reset'; user: UserSummary }
  | { kind: 'deactivate'; user: UserSummary }
  | null;

/** A user is locked while lockedUntil is in the future (5 wrong passwords). */
const isLocked = (u: UserSummary, now: number) => !!u.lockedUntil && new Date(u.lockedUntil).getTime() > now;

/** Admin > Users: list, create, edit, roles, reset password, deactivate / activate (A03 endpoints). */
export function UsersPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const canManage = usePermission('admin.users.manage');
  const [search, setSearch] = useState('');
  const [active, setActive] = useState<'all' | ListUsersActive>('all');
  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize: 20 });
  const [dialog, setDialog] = useState<Dialog>(null);
  const [tempPassword, setTempPassword] = useState<{ username: string; password: string } | null>(null);

  const params = {
    search: search || undefined,
    active: active === 'all' ? undefined : active,
    page: pagination.pageIndex + 1,
    pageSize: pagination.pageSize,
  };
  // keepPreviousData: the old page stays visible while the next one loads (no flashing table)
  const users = useListUsers(params, { query: { placeholderData: keepPreviousData } });

  const refresh = () => queryClient.invalidateQueries({ queryKey: getListUsersQueryKey() });
  const failed = (error: unknown) => {
    const code = problemOf(error)?.code;
    toast.error(
      code === 'CANNOT_DEACTIVATE_SELF'
        ? t('users.errors.cannotDeactivateSelf')
        : code === 'USER_NOT_FOUND'
          ? t('users.errors.notFound')
          : isNetworkError(error)
            ? t('errors.network')
            : (problemOf(error)?.detail ?? t('errors.generic')),
    );
  };

  const deactivate = useDeactivateUser({
    mutation: {
      onSuccess: async () => {
        toast.success(t('users.messages.deactivated'));
        setDialog(null);
        await refresh();
      },
      onError: failed,
    },
  });
  const { mutate: activateUser } = useActivateUser({
    mutation: {
      onSuccess: async () => {
        toast.success(t('users.messages.activated'));
        await refresh();
      },
      onError: failed,
    },
  });
  const reset = useResetUserPassword({
    mutation: {
      onSuccess: async (res, vars) => {
        const user = dialog && 'user' in dialog ? dialog.user : undefined;
        setDialog(null);
        setTempPassword({ username: user?.username ?? vars.id, password: res.temporaryPassword });
        await refresh();
      },
      onError: failed,
    },
  });

  const labels = useMemo(
    () => ({
      username: t('users.fields.username'),
      name: t('users.fields.name'),
      mobile: t('users.fields.mobile'),
      roles: t('users.fields.roles'),
      status: t('users.fields.status'),
      lastLoginAt: t('users.fields.lastLogin'),
    }),
    [t],
  );

  // "Locked" is judged at the time the list was loaded (rendering must not read the clock).
  const loadedAt = users.dataUpdatedAt;
  const columns = useMemo<ColumnDef<UserSummary>[]>(() => {
    const cols: ColumnDef<UserSummary>[] = [
      {
        id: 'username',
        header: labels.username,
        enableHiding: false,
        cell: ({ row }) => <span className="font-medium">{row.original.username}</span>,
      },
      { id: 'name', header: labels.name, cell: ({ row }) => row.original.name },
      {
        id: 'mobile',
        header: labels.mobile,
        cell: ({ row }) => row.original.mobile ?? <span className="text-muted-foreground">—</span>,
      },
      {
        id: 'roles',
        header: labels.roles,
        cell: ({ row }) => (
          <div className="flex max-w-xs flex-wrap gap-1">
            {row.original.roles.map((r) => (
              <Badge key={r} variant="outline">
                {r}
              </Badge>
            ))}
          </div>
        ),
      },
      {
        id: 'status',
        header: labels.status,
        cell: ({ row }) => {
          const u = row.original;
          return (
            <div className="flex flex-wrap gap-1">
              {u.isActive ? (
                <StatusBadge tone="success">{t('users.status.active')}</StatusBadge>
              ) : (
                <StatusBadge tone="neutral">{t('users.status.inactive')}</StatusBadge>
              )}
              {isLocked(u, loadedAt) && <StatusBadge tone="danger">{t('users.status.locked')}</StatusBadge>}
              {u.mustChangePassword && (
                <StatusBadge tone="warning">{t('users.status.mustChange')}</StatusBadge>
              )}
            </div>
          );
        },
      },
      {
        id: 'lastLoginAt',
        header: labels.lastLoginAt,
        cell: ({ row }) => <DateText value={row.original.lastLoginAt} withTime empty={t('users.never')} />,
      },
    ];
    if (canManage) {
      cols.push({
        id: 'actions',
        enableHiding: false,
        header: () => <span className="sr-only">{t('users.fields.actions')}</span>,
        cell: ({ row }) => {
          const u = row.original;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-lg"
                  aria-label={t('users.actionsFor', { username: u.username })}
                >
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem className="min-h-11" onSelect={() => setDialog({ kind: 'edit', user: u })}>
                  {t('users.actions.edit')}
                </DropdownMenuItem>
                <DropdownMenuItem className="min-h-11" onSelect={() => setDialog({ kind: 'roles', user: u })}>
                  {t('users.actions.roles')}
                </DropdownMenuItem>
                <DropdownMenuItem className="min-h-11" onSelect={() => setDialog({ kind: 'reset', user: u })}>
                  {t('users.actions.reset')}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                {u.isActive ? (
                  <DropdownMenuItem
                    className="min-h-11"
                    variant="destructive"
                    onSelect={() => setDialog({ kind: 'deactivate', user: u })}
                  >
                    {t('users.actions.deactivate')}
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem className="min-h-11" onSelect={() => activateUser({ id: u.id })}>
                    {t('users.actions.activate')}
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
      });
    }
    return cols;
  }, [labels, canManage, t, activateUser, loadedAt]);

  const filtering = !!search || active !== 'all';

  return (
    <>
      <PageHeader
        title={t('users.title')}
        description={t('users.description')}
        actions={
          <Can permission="admin.users.manage">
            <Button className="min-h-11" onClick={() => setDialog({ kind: 'create' })}>
              <Plus aria-hidden />
              {t('users.add')}
            </Button>
          </Can>
        }
      />
      <DataTable
        columns={columns}
        columnLabels={labels}
        data={users.data?.items}
        total={users.data?.total ?? 0}
        getRowId={(u) => u.id}
        pagination={pagination}
        onPaginationChange={setPagination}
        search={search}
        onSearchChange={(v) => {
          setSearch(v);
          setPagination((p) => ({ ...p, pageIndex: 0 }));
        }}
        searchPlaceholder={t('users.searchPlaceholder')}
        toolbar={
          <Select
            value={active}
            onValueChange={(v) => {
              setActive(v as typeof active);
              setPagination((p) => ({ ...p, pageIndex: 0 }));
            }}
          >
            <SelectTrigger className="min-h-11 w-40" aria-label={t('users.filter.label')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('users.filter.all')}</SelectItem>
              <SelectItem value="true">{t('users.filter.active')}</SelectItem>
              <SelectItem value="false">{t('users.filter.inactive')}</SelectItem>
            </SelectContent>
          </Select>
        }
        isLoading={users.isPending}
        error={users.isError ? users.error : undefined}
        onRetry={() => void users.refetch()}
        empty={
          filtering ? (
            <EmptyState title={t('users.empty.filteredTitle')} description={t('users.empty.filteredText')} />
          ) : (
            <EmptyState
              icon={UserPlus}
              title={t('users.empty.title')}
              description={t('users.empty.text')}
              action={
                <Can permission="admin.users.manage">
                  <Button className="min-h-11" onClick={() => setDialog({ kind: 'create' })}>
                    {t('users.add')}
                  </Button>
                </Can>
              }
            />
          )
        }
      />

      <UserFormDialog
        open={dialog?.kind === 'create' || dialog?.kind === 'edit'}
        user={dialog?.kind === 'edit' ? dialog.user : undefined}
        onOpenChange={(open) => !open && setDialog(null)}
        onCreated={setTempPassword}
      />
      <RolesDialog user={dialog?.kind === 'roles' ? dialog.user : null} onClose={() => setDialog(null)} />
      <ConfirmDialog
        open={dialog?.kind === 'reset'}
        onOpenChange={(open) => !open && setDialog(null)}
        title={t('users.reset.title')}
        description={
          dialog?.kind === 'reset' ? t('users.reset.text', { username: dialog.user.username }) : undefined
        }
        confirmLabel={t('users.actions.reset')}
        pending={reset.isPending}
        onConfirm={() => dialog?.kind === 'reset' && reset.mutate({ id: dialog.user.id })}
      />
      <ConfirmDialog
        open={dialog?.kind === 'deactivate'}
        onOpenChange={(open) => !open && setDialog(null)}
        title={t('users.deactivate.title')}
        description={
          dialog?.kind === 'deactivate'
            ? t('users.deactivate.text', { username: dialog.user.username })
            : undefined
        }
        confirmLabel={t('users.actions.deactivate')}
        destructive
        pending={deactivate.isPending}
        onConfirm={() => dialog?.kind === 'deactivate' && deactivate.mutate({ id: dialog.user.id })}
      />
      <TemporaryPasswordDialog value={tempPassword} onClose={() => setTempPassword(null)} />
    </>
  );
}
