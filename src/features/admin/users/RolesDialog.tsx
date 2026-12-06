import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { getListUsersQueryKey, useSetUserRoles } from '@/api/generated/admin-users/admin-users';
import type { UserSummary } from '@/api/generated/model';
import { isNetworkError, problemOf } from '@/api/problem';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { RoleCheckboxes } from './RoleCheckboxes';

/** Replace a user's roles (PUT /admin/users/{id}/roles). */
export function RolesDialog({ user, onClose }: { user: UserSummary | null; onClose: () => void }) {
  return (
    <Dialog open={!!user} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-xl">
        {user && <RolesForm key={user.id} user={user} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function RolesForm({ user, onClose }: { user: UserSummary; onClose: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const setRoles = useSetUserRoles();
  const [roles, setSelected] = useState<string[]>(user.roles);
  const [error, setError] = useState<string | null>(null);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (roles.length === 0) return setError(t('users.errors.rolesRequired'));
    setError(null);
    try {
      await setRoles.mutateAsync({ id: user.id, data: { roles } });
      await queryClient.invalidateQueries({ queryKey: getListUsersQueryKey() });
      toast.success(t('users.messages.rolesSaved'));
      onClose();
    } catch (err) {
      const code = problemOf(err)?.code;
      setError(
        code === 'CANNOT_REMOVE_OWN_ADMIN'
          ? t('users.errors.cannotRemoveOwnAdmin')
          : code === 'UNKNOWN_ROLE'
            ? t('users.errors.unknownRole')
            : isNetworkError(err)
              ? t('errors.network')
              : (problemOf(err)?.detail ?? t('errors.generic')),
      );
    }
  };

  return (
    <form onSubmit={(e) => void save(e)} className="space-y-4" noValidate>
      <DialogHeader>
        <DialogTitle>{t('users.roles.title', { username: user.username })}</DialogTitle>
        <DialogDescription>{t('users.roles.text')}</DialogDescription>
      </DialogHeader>
      <RoleCheckboxes value={roles} onChange={setSelected} invalid={!!error} />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          onClick={onClose}
          disabled={setRoles.isPending}
        >
          {t('common.cancel')}
        </Button>
        <Button type="submit" className="min-h-11" disabled={setRoles.isPending}>
          {setRoles.isPending ? t('common.saving') : t('common.save')}
        </Button>
      </DialogFooter>
    </form>
  );
}
