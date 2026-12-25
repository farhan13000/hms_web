import { ClipboardCheck } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useIcuBundleReport } from '@/api/generated/icu/icu';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { IcuTabs } from './IcuTabs';

const istToday = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
const daysBefore = (date: string, n: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

/** Bundle compliance per device day (infection control): compliant checks out of the days each device was in. */
export function ReportPage() {
  const { t } = useTranslation();
  const id = useId();
  const [to, setTo] = useState(istToday);
  const [from, setFrom] = useState(() => daysBefore(istToday(), 29));
  const valid = !!from && !!to && from <= to;
  const report = useIcuBundleReport({ from, to }, { query: { enabled: valid } });
  return (
    <>
      <PageHeader title={t('icu.report.title')} description={t('icu.report.description')} />
      <IcuTabs />
      <div className="mb-4 flex flex-wrap gap-3">
        <Field className="w-44">
          <FieldLabel htmlFor={`${id}-f`}>{t('icu.report.from')}</FieldLabel>
          <Input id={`${id}-f`} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field className="w-44">
          <FieldLabel htmlFor={`${id}-t`}>{t('icu.report.to')}</FieldLabel>
          <Input id={`${id}-t`} type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
      </div>
      {!valid ? (
        <p className="text-sm text-red-700">{t('icu.report.badRange')}</p>
      ) : report.isError ? (
        <ErrorState error={report.error} onRetry={() => void report.refetch()} />
      ) : !report.data ? (
        <Skeleton className="h-40 w-full" />
      ) : report.data.patientDays === 0 ? (
        <EmptyState icon={ClipboardCheck} title={t('icu.report.emptyTitle')} description={t('icu.report.emptyText')} />
      ) : (
        <div className="space-y-3">
          <p className="text-sm">
            {t('icu.report.days', { patient: report.data.patientDays, vent: report.data.ventilatorDays })}
          </p>
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm" aria-label={t('icu.report.title')}>
              <thead className="bg-muted/60 text-left">
                <tr>
                  {(['bundle', 'deviceDays', 'checks', 'compliant', 'pct'] as const).map((c) => (
                    <th key={c} className="px-3 py-2 font-medium">
                      {t(`icu.report.cols.${c}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.data.bundles.map((b) => (
                  <tr key={b.bundle} className="border-t" data-testid={`report-${b.bundle}`}>
                    <td className="px-3 py-2">{t(`icu.bundles.name.${b.bundle}`)}</td>
                    <td className="px-3 py-2 tabular-nums">{b.deviceDays}</td>
                    <td className="px-3 py-2 tabular-nums">{b.checks}</td>
                    <td className="px-3 py-2 tabular-nums">{b.compliant}</td>
                    <td className="px-3 py-2 font-semibold tabular-nums">
                      {b.compliancePct === null ? '—' : `${b.compliancePct} %`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
