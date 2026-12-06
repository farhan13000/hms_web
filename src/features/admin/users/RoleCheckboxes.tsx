import { useTranslation } from 'react-i18next';
import { useListRoles } from '@/api/generated/admin-users/admin-users';
import { ErrorState } from '@/components/hms/ErrorState';
import { Checkbox } from '@/components/ui/checkbox';
import { Skeleton } from '@/components/ui/skeleton';

/** All roles as checkboxes (from GET /admin/roles). */
export function RoleCheckboxes({
  value,
  onChange,
  invalid,
}: {
  value: string[];
  onChange: (roles: string[]) => void;
  invalid?: boolean;
}) {
  const { t } = useTranslation();
  const roles = useListRoles();

  if (roles.isPending) {
    return (
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" aria-label={t('common.loading')}>
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-11" />
        ))}
      </div>
    );
  }
  if (roles.isError) return <ErrorState error={roles.error} onRetry={() => void roles.refetch()} />;

  const toggle = (code: string, checked: boolean) =>
    onChange(checked ? [...value, code] : value.filter((c) => c !== code));

  return (
    <div
      role="group"
      aria-label={t('users.fields.roles')}
      aria-invalid={invalid}
      className="grid max-h-72 grid-cols-1 gap-1 overflow-y-auto rounded-md border p-2 sm:grid-cols-2"
    >
      {roles.data.map((role) => {
        const id = `role-${role.code}`;
        return (
          <label
            key={role.code}
            htmlFor={id}
            className="flex min-h-11 cursor-pointer items-center gap-2 rounded px-2 hover:bg-muted"
          >
            <Checkbox
              id={id}
              checked={value.includes(role.code)}
              onCheckedChange={(checked) => toggle(role.code, checked === true)}
            />
            <span className="text-sm">
              {role.name} <span className="text-xs text-muted-foreground">({role.code})</span>
            </span>
          </label>
        );
      })}
    </div>
  );
}
