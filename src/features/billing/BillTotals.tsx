import { useTranslation } from 'react-i18next';
import type { BillingInvoiceTotals } from '@/api/generated/model';
import { Money } from '@/components/hms/Money';

/** The bill's totals exactly as the API computed them (GST per line, net rounded to the rupee). */
export function BillTotals({ totals }: { totals: BillingInvoiceTotals }) {
  const { t } = useTranslation();
  const row = (label: string, paise: number, strong = false, testId?: string) => (
    <div className="flex justify-between gap-4 py-0.5">
      <dt className={strong ? 'font-semibold' : 'text-muted-foreground'}>{label}</dt>
      <dd data-testid={testId}>
        <Money paise={paise} className={strong ? 'text-lg font-semibold' : undefined} />
      </dd>
    </div>
  );
  return (
    <dl className="text-sm" aria-label={t('billing.totals.title')}>
      {row(t('billing.totals.gross'), totals.gross)}
      {totals.discount > 0 && row(t('billing.totals.discount'), -totals.discount)}
      {totals.gst > 0 && row(t('billing.totals.gst'), totals.gst)}
      {totals.roundOff !== 0 && row(t('billing.totals.roundOff'), totals.roundOff)}
      {row(t('billing.totals.net'), totals.net, true, 'total-net')}
      {totals.paid > 0 && row(t('billing.totals.paid'), totals.paid)}
      {totals.refunded > 0 && row(t('billing.totals.refunded'), totals.refunded)}
      {(totals.paid > 0 || totals.due !== totals.net) &&
        row(t('billing.totals.due'), totals.due, true, 'total-due')}
    </dl>
  );
}
