// Laboratory (W15): an order's tests, results and reports, shown on the lab's order page and on the doctor's screens.
import { FileText, Printer } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { labReportPdf } from '@/api/generated/lab/lab';
import type { LabOrder, LabOrderItem, LabReportBrief } from '@/api/generated/model';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { printPdf } from '@/features/billing/utils';
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { FlagBadge } from './components';
import { ITEM_TONE, labErrorText, referenceText, resultOf } from './utils';

/**
 * The tests of an order with their state and, once authorised (or to lab staff, once entered), the value, flag and
 * reference interval. `action` adds a button per row (cancel, amend) on the lab's order page.
 */
export function OrderItemsTable({
  order,
  action,
}: {
  order: Pick<LabOrder, 'items'>;
  action?: (item: LabOrderItem) => React.ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <table className="w-full text-sm">
      <thead className="text-left text-xs text-muted-foreground">
        <tr>
          <th className="px-2 py-1 font-medium">{t('lab.bench.test')}</th>
          <th className="px-2 py-1 font-medium">{t('lab.bench.value')}</th>
          <th className="px-2 py-1 font-medium">{t('lab.bench.reference')}</th>
          <th className="px-2 py-1 font-medium">{t('lab.order.status')}</th>
          {action && <th className="px-2 py-1" />}
        </tr>
      </thead>
      <tbody>
        {order.items.map((item) => {
          const r = resultOf(item);
          return (
            <tr key={item.id} className={cn('border-t', r?.critical && 'bg-red-50')}>
              <td className="px-2 py-1">
                {item.test.name}
                <span className="block text-xs text-muted-foreground">
                  {item.test.code}
                  {item.sampleNo ? ` · ${item.sampleNo}` : ''}
                </span>
              </td>
              <td className="px-2 py-1 font-mono">
                {r ? (
                  <span className="inline-flex flex-wrap items-center gap-1">
                    {r.display} {r.unit} <FlagBadge flag={r.flag} />
                    {r.amendReason && <StatusBadge tone="info">{t('lab.order.amended')}</StatusBadge>}
                  </span>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
                {r?.comment && (
                  <span className="block font-sans text-xs text-muted-foreground">{r.comment}</span>
                )}
              </td>
              <td className="px-2 py-1 text-muted-foreground">
                {r ? referenceText(r.refLow, r.refHigh, r.refText) : ''}
              </td>
              <td className="px-2 py-1">
                <StatusBadge tone={ITEM_TONE[item.status]}>{t(`lab.itemStatus.${item.status}`)}</StatusBadge>
                {item.tat.breached && (
                  <span className="ml-1 text-xs font-semibold text-destructive">
                    {t('lab.order.tatBreached')}
                  </span>
                )}
                {item.cancelReason && (
                  <span className="block text-xs text-muted-foreground">{item.cancelReason}</span>
                )}
              </td>
              {action && <td className="px-2 py-1 text-right">{action(item)}</td>}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** The signed reports of an order (the latest version first), each with a print button. */
export function ReportList({ reports }: { reports: readonly LabReportBrief[] }) {
  const { t } = useTranslation();
  if (!reports.length) return <p className="text-sm text-muted-foreground">{t('lab.order.noReports')}</p>;
  const sorted = [...reports].sort((a, b) => b.signedAt.localeCompare(a.signedAt) || b.version - a.version);
  return (
    <ul className="space-y-2">
      {sorted.map((r) => (
        <li
          key={r.id}
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 text-sm"
        >
          <span className="flex items-center gap-2">
            <FileText className="size-4 text-muted-foreground" aria-hidden />
            <span>
              <span className="font-medium">{r.reportNo}</span>
              {r.version > 1 && ` · v${r.version}`}
              {r.amended && <StatusBadge tone="info">{t('lab.order.amended')}</StatusBadge>}
              <span className="block text-xs text-muted-foreground">
                {t('lab.order.signedBy', { name: r.signedBy?.name ?? '-', at: formatDateTime(r.signedAt) })} ·{' '}
                {t('lab.order.resultCount', { count: r.results })}
              </span>
            </span>
          </span>
          <PrintReportButton reportId={r.id} reportNo={r.reportNo} />
        </li>
      ))}
    </ul>
  );
}

export function PrintReportButton({ reportId, reportNo }: { reportId: string; reportNo: string }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="outline"
      className="min-h-11"
      disabled={busy}
      aria-label={t('lab.order.printReport', { report: reportNo })}
      onClick={() => {
        setBusy(true);
        labReportPdf(reportId)
          .then((pdf) => printPdf(pdf, reportNo))
          .catch((e: unknown) => toast.error(labErrorText(t, e)))
          .finally(() => setBusy(false));
      }}
    >
      <Printer aria-hidden />
      {t('lab.order.print')}
    </Button>
  );
}
