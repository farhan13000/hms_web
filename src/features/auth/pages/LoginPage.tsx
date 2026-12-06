import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Navigate, useLocation } from 'react-router';
import { z } from 'zod';
import { useLogin } from '@/api/generated/auth/auth';
import { loginErrorMessage } from '@/auth/loginErrors';
import { startSession } from '@/auth/session';
import { useAuthStore } from '@/auth/store';
import { PasswordInput } from '@/components/hms/PasswordInput';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { AuthLayout } from './AuthLayout';

// Messages are i18n keys, translated where they are shown.
const schema = z.object({
  username: z.string().trim().min(1, 'auth.usernameRequired'),
  password: z.string().min(1, 'auth.passwordRequired'),
});
type Values = z.infer<typeof schema>;

export function LoginPage() {
  const { t } = useTranslation();
  const status = useAuthStore((s) => s.status);
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '/';
  const login = useLogin();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { username: '', password: '' },
  });
  const { errors, isSubmitting } = form.formState;

  // Signed in (also right after a successful submit): go where the user was heading.
  if (status === 'authenticated') return <Navigate to={from === '/login' ? '/' : from} replace />;

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    try {
      const session = await login.mutateAsync({ data: values });
      await startSession(session.accessToken);
    } catch (error) {
      setFormError(loginErrorMessage(error, t));
      form.setValue('password', '');
      form.setFocus('password');
    }
  });

  return (
    <AuthLayout>
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>
            <h1 className="text-2xl font-semibold">{t('auth.login.title')}</h1>
          </CardTitle>
          <CardDescription>{t('auth.login.subtitle')}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void onSubmit(e)} className="space-y-4" noValidate>
            {formError && (
              <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
                {formError}
              </p>
            )}
            <Field data-invalid={!!errors.username}>
              <FieldLabel htmlFor="username">{t('auth.username')}</FieldLabel>
              <Input
                id="username"
                autoFocus
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                className="h-11"
                aria-invalid={!!errors.username}
                {...form.register('username')}
              />
              {errors.username?.message && <FieldError>{t(errors.username.message)}</FieldError>}
            </Field>
            <Field data-invalid={!!errors.password}>
              <FieldLabel htmlFor="password">{t('auth.password')}</FieldLabel>
              <PasswordInput
                id="password"
                autoComplete="current-password"
                aria-invalid={!!errors.password}
                {...form.register('password')}
              />
              {errors.password?.message && <FieldError>{t(errors.password.message)}</FieldError>}
            </Field>
            <Button type="submit" className="min-h-11 w-full" disabled={isSubmitting}>
              {isSubmitting ? t('auth.signingIn') : t('auth.login.submit')}
            </Button>
          </form>
        </CardContent>
      </Card>
    </AuthLayout>
  );
}
