import { CalendarClock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useInsuranceAgeing } from '@/api/generated/insurance/insurance';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { InsuranceNav } from './InsuranceNav';

const BUCKETS = ['0-30', '31-60', '61-90', '90+'] as const;

/**
 * /billing/insurance/ageing: what insurers, schemes and companies owe, by age (spec W8 / F11): open claims by the day
 * they were sent, company bills by the day they were finalised. A row opens that payer's claims or the companies page.
 */
export function AgeingPage() {
  const { t } = useTranslation();
  const q = useInsuranceAgeing();
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('insurance.ageing.title')}
        description={
          q.data
            ? t('insurance.ageing.asOf', { date: formatDate(q.data.asOf) })
            : t('insurance.ageing.description')
        }
      />
      <InsuranceNav />
      {q.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.data.rows.length === 0 ? (
        <EmptyState icon={CalendarClock} title={t('insurance.ageing.none')} />
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <caption className="sr-only">{t('insurance.ageing.title')}</caption>
            <thead className="bg-muted/40 text-left">
              <tr>
                <th scope="col" className="p-2 font-medium">
                  {t('insurance.ageing.payer')}
                </th>
                {BUCKETS.map((b) => (
                  <th key={b} scope="col" className="p-2 text-right font-medium">
                    {t('insurance.ageing.days', { range: b })}
                  </th>
                ))}
                <th scope="col" className="p-2 text-right font-medium">
                  {t('insurance.ageing.total')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {q.data.rows.map((r) => (
                <tr key={`${r.kind}-${r.payer.id}`}>
                  <th scope="row" className="p-2 text-left font-normal">
                    <Link
                      to={
                        r.kind === 'CLAIM'
                          ? `/billing/insurance/claims?payerId=${r.payer.id}`
                          : '/billing/companies'
                      }
                      className="inline-flex min-h-11 items-center gap-2 underline"
                    >
                      {r.payer.name}
                    </Link>{' '}
                    <StatusBadge tone={r.kind === 'CLAIM' ? 'info' : 'neutral'}>
                      {t(`insurance.ageing.kind.${r.kind}`, { count: r.count })}
                    </StatusBadge>
                  </th>
                  {BUCKETS.map((b) => (
                    <td
                      key={b}
                      className={cn(
                        'p-2 text-right',
                        b === '90+' && (r.buckets[b] ?? 0) > 0 && 'font-semibold text-destructive',
                      )}
                    >
                      {r.buckets[b] ? <Money paise={r.buckets[b]} /> : '—'}
                    </td>
                  ))}
                  <td className="p-2 text-right font-semibold">
                    <Money paise={r.total} />
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t-2 font-semibold">
              <tr>
                <th scope="row" className="p-2 text-left">
                  {t('insurance.ageing.total')}
                </th>
                {BUCKETS.map((b) => (
                  <td key={b} className="p-2 text-right" data-testid={`total-${b}`}>
                    <Money paise={q.data.totals[b] ?? 0} />
                  </td>
                ))}
                <td className="p-2 text-right">
                  <Money paise={BUCKETS.reduce((a, b) => a + (q.data.totals[b] ?? 0), 0)} />
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}
