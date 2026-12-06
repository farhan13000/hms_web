import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type { z } from 'zod';
import { getListUsersQueryKey, useCreateUser, useUpdateUser } from '@/api/generated/admin-users/admin-users';
import type { UserSummary } from '@/api/generated/model';
import { fieldErrorsOf, isNetworkError, problemOf } from '@/api/problem';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { RoleCheckboxes } from './RoleCheckboxes';
import { createUserSchema } from './schemas';

type Values = z.input<typeof createUserSchema>;

/**
 * Create (username, name, mobile, roles) or edit (name, mobile) a user. Create hands the new temporary password
 * to onCreated, which shows it once.
 */
export function UserFormDialog({
  user,
  open,
  onOpenChange,
  onCreated,
}: {
  /** undefined = create */
  user?: UserSummary;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (result: { username: string; password: string }) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        {/* keyed so the form starts fresh for every user */}
        {open && (
          <UserForm
            key={user?.id ?? 'new'}
            user={user}
            onDone={() => onOpenChange(false)}
            onCreated={onCreated}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function UserForm({
  user,
  onDone,
  onCreated,
}: {
  user?: UserSummary;
  onDone: () => void;
  onCreated: (result: { username: string; password: string }) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const isEdit = !!user;
  const create = useCreateUser();
  const update = useUpdateUser();
  const [formError, setFormError] = useState<string | null>(null);

  const form = useForm<Values>({
    // edit uses the same schema with username / roles filled from the user (they are not sent)
    resolver: zodResolver(createUserSchema),
    defaultValues: {
      username: user?.username ?? '',
      name: user?.name ?? '',
      mobile: user?.mobile ?? '',
      roles: user?.roles ?? [],
    },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (raw) => {
    const values = createUserSchema.parse(raw); // trimmed / lower-cased
    setFormError(null);
    try {
      if (isEdit) {
        await update.mutateAsync({ id: user.id, data: { name: values.name, mobile: values.mobile || null } });
        toast.success(t('users.messages.updated'));
      } else {
        const res = await create.mutateAsync({
          data: {
            username: values.username,
            name: values.name,
            mobile: values.mobile || undefined,
            roles: values.roles,
          },
        });
        onCreated({ username: res.user.username, password: res.temporaryPassword });
      }
      await queryClient.invalidateQueries({ queryKey: getListUsersQueryKey() });
      onDone();
    } catch (error) {
      const problem = problemOf(error);
      if (problem?.code === 'USERNAME_TAKEN') {
        return form.setError('username', { message: 'users.errors.usernameTaken' }, { shouldFocus: true });
      }
      if (problem?.code === 'UNKNOWN_ROLE')
        return form.setError('roles', { message: 'users.errors.unknownRole' });
      if (problem?.code === 'VALIDATION_FAILED') {
        const fields = fieldErrorsOf(problem);
        const map = {
          username: 'users.errors.usernameFormat',
          name: 'users.errors.nameRequired',
          mobile: 'users.errors.mobileFormat',
          roles: 'users.errors.rolesRequired',
        } as const;
        let mapped = false;
        for (const key of Object.keys(map) as (keyof typeof map)[]) {
          if (fields[key]) {
            form.setError(key, { message: map[key] });
            mapped = true;
          }
        }
        if (mapped) return;
      }
      setFormError(isNetworkError(error) ? t('errors.network') : (problem?.detail ?? t('errors.generic')));
    }
  });

  const msg = (m?: string) => (m ? <FieldError>{t(m)}</FieldError> : null);

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="space-y-4" noValidate>
      <DialogHeader>
        <DialogTitle>
          {isEdit ? t('users.edit.title', { username: user.username }) : t('users.create.title')}
        </DialogTitle>
        <DialogDescription>{isEdit ? t('users.edit.text') : t('users.create.text')}</DialogDescription>
      </DialogHeader>
      {formError && (
        <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          {formError}
        </p>
      )}
      {!isEdit && (
        <Field data-invalid={!!errors.username}>
          <FieldLabel htmlFor="user-username">{t('users.fields.username')}</FieldLabel>
          <Input
            id="user-username"
            autoFocus
            autoCapitalize="none"
            spellCheck={false}
            className="h-11"
            aria-invalid={!!errors.username}
            {...form.register('username')}
          />
          {errors.username ? (
            msg(errors.username.message)
          ) : (
            <FieldDescription>{t('users.hints.username')}</FieldDescription>
          )}
        </Field>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field data-invalid={!!errors.name}>
          <FieldLabel htmlFor="user-name">{t('users.fields.name')}</FieldLabel>
          <Input
            id="user-name"
            autoFocus={isEdit}
            className="h-11"
            aria-invalid={!!errors.name}
            {...form.register('name')}
          />
          {msg(errors.name?.message)}
        </Field>
        <Field data-invalid={!!errors.mobile}>
          <FieldLabel htmlFor="user-mobile">{t('users.fields.mobile')}</FieldLabel>
          <Input
            id="user-mobile"
            inputMode="numeric"
            maxLength={10}
            className="h-11"
            aria-invalid={!!errors.mobile}
            {...form.register('mobile')}
          />
          {msg(errors.mobile?.message)}
        </Field>
      </div>
      {!isEdit && (
        <Field data-invalid={!!errors.roles}>
          <FieldLabel>{t('users.fields.roles')}</FieldLabel>
          <Controller
            control={form.control}
            name="roles"
            render={({ field }) => (
              <RoleCheckboxes value={field.value} onChange={field.onChange} invalid={!!errors.roles} />
            )}
          />
          {msg(errors.roles?.message)}
        </Field>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" className="min-h-11" onClick={onDone} disabled={isSubmitting}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" className="min-h-11" disabled={isSubmitting}>
          {isSubmitting ? t('common.saving') : isEdit ? t('common.save') : t('users.create.submit')}
        </Button>
      </DialogFooter>
    </form>
  );
}
