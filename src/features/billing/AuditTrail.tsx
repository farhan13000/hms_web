import { History } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useGetBillingInvoiceAudit } from '@/api/generated/billing/billing';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDateTime } from '@/lib/format';

/** Who did what to the bill, oldest first: the bill, its charges, discount requests, payments and refunds. */
export function AuditTrail({ invoiceId }: { invoiceId: string }) {
  const { t, i18n } = useTranslation();
  const audit = useGetBillingInvoiceAudit(invoiceId);
  if (audit.isLoading) return <Skeleton className="h-24 w-full" />;
  if (audit.isError) return <ErrorState error={audit.error} onRetry={() => void audit.refetch()} />;
  const items = audit.data?.items ?? [];
  if (!items.length) return <EmptyState icon={History} title={t('billing.audit.none')} />;
  const label = (entity: string, action: string) => {
    const key = `billing.audit.actions.${entity}.${action}`;
    return i18n.exists(key) ? t(key) : `${entity} · ${action}`;
  };
  return (
    <ol className="space-y-2" aria-label={t('billing.audit.title')}>
      {items.map((e) => (
        <li key={e.id} className="flex flex-wrap gap-x-3 border-l-2 border-billing/40 pl-3 text-sm">
          <span className="tabular-nums text-muted-foreground">{formatDateTime(e.at)}</span>
          <span className="font-medium">{label(e.entity, e.action)}</span>
          <span>{e.actor?.name ?? t('billing.audit.system')}</span>
          {e.note && <span className="w-full text-muted-foreground">“{e.note}”</span>}
        </li>
      ))}
    </ol>
  );
}
