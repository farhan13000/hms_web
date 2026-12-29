import { useTranslation } from 'react-i18next';
import { getMyPaySlipPdf, useListMyPaySlips } from '@/api/generated/payroll/payroll';
import { Money } from '@/components/hms/Money';
import { Skeleton } from '@/components/ui/skeleton';
import { MonthText, PdfButton } from './shared';

/** My HR: my payslips of approved months, each as a PDF (spec W9). Only my own; the API checks. */
export function MyPayslips() {
  const { t } = useTranslation();
  const q = useListMyPaySlips({ query: { retry: false } });
  return (
    <section className="space-y-2 rounded-md border p-4">
      <h2 className="text-lg font-semibold">{t('payroll.me.title')}</h2>
      {q.isLoading ? (
        <Skeleton className="h-16 w-full" />
      ) : q.error ? (
        <p className="text-sm text-muted-foreground">{t('payroll.me.error')}</p>
      ) : !q.data?.length ? (
        <p className="text-sm text-muted-foreground">{t('payroll.me.empty')}</p>
      ) : (
        <ul className="divide-y">
          {q.data.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-3 py-2">
              <span className="font-medium">
                <MonthText month={s.month} />
              </span>
              <span className="text-sm text-muted-foreground">
                {t('payroll.me.net')} <Money paise={s.net} />
              </span>
              <span className="ml-auto">
                <PdfButton load={() => getMyPaySlipPdf(s.id)} label={t('payroll.me.download')} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
