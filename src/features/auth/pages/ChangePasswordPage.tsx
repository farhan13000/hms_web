import { zodResolver } from '@hookform/resolvers/zod';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import { useChangePassword } from '@/api/generated/auth/auth';
import { fieldErrorsOf, isNetworkError, problemOf } from '@/api/problem';
import { endSession, startSession } from '@/auth/session';
import { useAuthStore } from '@/auth/store';
import { PasswordInput } from '@/components/hms/PasswordInput';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { AuthLayout } from './AuthLayout';

// Same rules as the API (hms-api src/lib/passwords.ts); the API checks again.
const makeSchema = (username: string) =>
  z
    .object({
      currentPassword: z.string().min(1, 'validation.required'),
      newPassword: z
        .string()
        .min(8, 'auth.change.weak')
        .max(128, 'auth.change.weak')
        .regex(/[A-Za-z]/, 'auth.change.weak')
        .regex(/\d/, 'auth.change.weak'),
      confirmPassword: z.string(),
    })
    .refine((v) => v.newPassword === v.confirmPassword, {
      path: ['confirmPassword'],
      message: 'auth.change.mismatch',
    })
    .refine((v) => !username || !v.newPassword.toLowerCase().includes(username.toLowerCase()), {
      path: ['newPassword'],
      message: 'auth.change.containsUsername',
    });
type Values = z.infer<ReturnType<typeof makeSchema>>;

/** Forced after a temporary password (no way around it except signing out); also reachable from the user menu. */
export function ChangePasswordPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const forced = !!user?.mustChangePassword;
  const schema = useMemo(() => makeSchema(user?.username ?? ''), [user?.username]);
  const change = useChangePassword();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async ({ currentPassword, newPassword }) => {
    setFormError(null);
    try {
      const res = await change.mutateAsync({ data: { currentPassword, newPassword } });
      await startSession(res.accessToken);
      toast.success(t('auth.change.success'));
      void navigate('/', { replace: true });
    } catch (error) {
      const problem = problemOf(error);
      switch (problem?.code) {
        case 'CURRENT_PASSWORD_WRONG':
          return form.setError(
            'currentPassword',
            { message: 'auth.change.currentWrong' },
            { shouldFocus: true },
          );
        case 'PASSWORD_UNCHANGED':
          return form.setError('newPassword', { message: 'auth.change.unchanged' }, { shouldFocus: true });
        case 'PASSWORD_CONTAINS_USERNAME':
          return form.setError(
            'newPassword',
            { message: 'auth.change.containsUsername' },
            { shouldFocus: true },
          );
        case 'VALIDATION_FAILED':
          if (fieldErrorsOf(problem).newPassword) {
            return form.setError('newPassword', { message: 'auth.change.weak' }, { shouldFocus: true });
          }
      }
      setFormError(isNetworkError(error) ? t('errors.network') : (problem?.detail ?? t('errors.generic')));
    }
  });

  const fields = [
    { name: 'currentPassword', label: t('auth.change.current'), autoComplete: 'current-password' },
    {
      name: 'newPassword',
      label: t('auth.change.new'),
      autoComplete: 'new-password',
      hint: t('auth.change.hint'),
    },
    { name: 'confirmPassword', label: t('auth.change.confirm'), autoComplete: 'new-password' },
  ] as const;

  return (
    <AuthLayout>
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>
            <h1 className="text-2xl font-semibold">{t('auth.change.title')}</h1>
          </CardTitle>
          <CardDescription>{forced ? t('auth.change.forced') : t('auth.change.subtitle')}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void onSubmit(e)} className="space-y-4" noValidate>
            {formError && (
              <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
                {formError}
              </p>
            )}
            {fields.map((f, i) => {
              const message = errors[f.name]?.message;
              return (
                <Field key={f.name} data-invalid={!!message}>
                  <FieldLabel htmlFor={f.name}>{f.label}</FieldLabel>
                  <PasswordInput
                    id={f.name}
                    autoFocus={i === 0}
                    autoComplete={f.autoComplete}
                    aria-invalid={!!message}
                    {...form.register(f.name)}
                  />
                  {'hint' in f && !message && <FieldDescription>{f.hint}</FieldDescription>}
                  {message && <FieldError>{t(message)}</FieldError>}
                </Field>
              );
            })}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              {forced ? (
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  onClick={() => void endSession()}
                >
                  {t('auth.change.signOut')}
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  onClick={() => void navigate(-1)}
                >
                  {t('common.cancel')}
                </Button>
              )}
              <Button type="submit" className="min-h-11" disabled={isSubmitting}>
                {isSubmitting ? t('common.saving') : t('auth.change.submit')}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </AuthLayout>
  );
}
