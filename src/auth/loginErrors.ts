import type { TFunction } from 'i18next';
import { isNetworkError, problemOf } from '@/api/problem';
import { formatTime } from '@/lib/format';

/** The message for a failed POST /auth/login (login page and lock screen). */
export function loginErrorMessage(error: unknown, t: TFunction): string {
  if (isNetworkError(error)) return t('errors.network');
  const problem = problemOf(error);
  switch (problem?.code) {
    case 'INVALID_CREDENTIALS':
      return t('auth.errors.invalid');
    case 'ACCOUNT_LOCKED':
      return problem.lockedUntil
        ? t('auth.errors.lockedUntil', { time: formatTime(problem.lockedUntil) })
        : t('auth.errors.locked');
    case 'ACCOUNT_INACTIVE':
      return t('auth.errors.inactive');
    case 'TOO_MANY_LOGIN_ATTEMPTS':
      return t('auth.errors.tooMany');
    default:
      return t('errors.generic');
  }
}
