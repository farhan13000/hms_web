import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { http } from '@/api/http';
import { Badge } from '@/components/ui/badge';

type Health = { status: 'ok' | 'error'; time: string; db: 'ok' | 'down' };

// TEMPORARY: calls axios directly because there are no generated hooks yet.
// Replace with the orval hook for GET /health after A02 serves openapi.json (pnpm api:gen).
const fetchHealth = () => http.get<Health>('/health').then((r) => r.data);

/** Shows whether hms-api (and its database) answers through the dev proxy. */
export function ApiStatus() {
  const { t } = useTranslation();
  const { data, isPending, isError } = useQuery({ queryKey: ['health'], queryFn: fetchHealth });

  const ok = !isError && data?.db === 'ok';
  const label = isPending ? t('api.checking') : ok ? t('api.ok') : t('api.down');
  return (
    <p className="flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
      <span>{t('api.label')}:</span>
      <Badge variant={isPending ? 'secondary' : ok ? 'default' : 'destructive'}>{label}</Badge>
    </p>
  );
}
