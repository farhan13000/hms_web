import { AlertTriangle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { isNetworkError, problemOf } from '@/api/problem';
import { Button } from '@/components/ui/button';

/** A failed load: what went wrong, the request id to quote, and a retry button. */
export function ErrorState({ error, onRetry }: { error?: unknown; onRetry?: () => void }) {
  const { t } = useTranslation();
  const problem = problemOf(error);
  const message = isNetworkError(error) ? t('errors.network') : (problem?.detail ?? t('errors.generic'));
  return (
    <div role="alert" className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
      <AlertTriangle className="size-10 text-destructive/70" aria-hidden />
      <p className="font-medium">{t('errors.loadFailed')}</p>
      <p className="max-w-md text-sm text-muted-foreground">{message}</p>
      {problem?.requestId && (
        <p className="text-xs text-muted-foreground">{t('errors.reference', { id: problem.requestId })}</p>
      )}
      {onRetry && (
        <Button variant="outline" className="mt-2 min-h-11" onClick={onRetry}>
          {t('common.retry')}
        </Button>
      )}
    </div>
  );
}
