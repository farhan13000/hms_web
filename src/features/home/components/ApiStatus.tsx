import { useTranslation } from 'react-i18next';
import { useGetHealth } from '@/api/generated/health/health';
import { Badge } from '@/components/ui/badge';

/** Shows whether hms-api (and its database) answers through the dev proxy. */
export function ApiStatus() {
  const { t } = useTranslation();
  const { data, isPending, isError } = useGetHealth();

  const ok = !isError && data?.db === 'ok';
  const label = isPending ? t('api.checking') : ok ? t('api.ok') : t('api.down');
  return (
    <p className="flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
      <span>{t('api.label')}:</span>
      <Badge variant={isPending ? 'secondary' : ok ? 'default' : 'destructive'}>{label}</Badge>
    </p>
  );
}
