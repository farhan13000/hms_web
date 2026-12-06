import { Lock } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLogin } from '@/api/generated/auth/auth';
import { PasswordInput } from '@/components/hms/PasswordInput';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { loginErrorMessage } from './loginErrors';
import { startSession } from './session';
import { useAuthStore } from './store';

/** After 15 idle minutes: the same user types the password again and lands on the same page. */
export function LockScreen() {
  const { t } = useTranslation();
  const id = useId();
  const lockedUser = useAuthStore((s) => s.lockedUser);
  const signOut = useAuthStore((s) => s.signOut);
  const login = useLogin();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!lockedUser) {
    signOut();
    return null;
  }

  const unlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) return setError(t('auth.passwordRequired'));
    setError(null);
    try {
      const session = await login.mutateAsync({ data: { username: lockedUser.username, password } });
      await startSession(session.accessToken);
    } catch (err) {
      setPassword('');
      setError(loginErrorMessage(err, t));
    }
  };

  return (
    <main className="flex min-h-svh items-center justify-center bg-muted/40 p-4">
      <Card className="w-full max-w-sm">
        <CardHeader className="items-center text-center">
          <Lock className="mx-auto size-10 text-access" aria-hidden />
          <CardTitle>
            <h1 className="text-xl font-semibold">{t('auth.lock.title')}</h1>
          </CardTitle>
          <CardDescription>{t('auth.lock.message', { name: lockedUser.name })}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void unlock(e)} className="space-y-4" noValidate>
            <Field data-invalid={!!error}>
              <FieldLabel htmlFor={id}>{t('auth.password')}</FieldLabel>
              <PasswordInput
                id={id}
                autoFocus
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={!!error}
              />
              {error && <FieldError>{error}</FieldError>}
            </Field>
            <Button type="submit" className="min-h-11 w-full" disabled={login.isPending}>
              {login.isPending ? t('auth.signingIn') : t('auth.lock.unlock')}
            </Button>
            <Button type="button" variant="link" className="w-full" onClick={signOut}>
              {t('auth.lock.otherUser')}
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
