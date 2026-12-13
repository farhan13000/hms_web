import { ReceiptIndianRupee } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useListBillingInvoices } from '@/api/generated/billing/billing';
import { Can } from '@/auth/Can';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { Money } from '@/components/hms/Money';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatDate } from '@/lib/format';
import { invoiceTone } from './utils';

/** The Bills tab on the patient profile: their bills, newest first, each linking to the bill. */
export function PatientBills({ patientId }: { patientId: string }) {
  const { t } = useTranslation();
  const bills = useListBillingInvoices({ patientId, limit: 100 });
  const counter = (
    <Can permission="billing.create">
      <Button asChild className="min-h-11">
        <Link to={`/billing?patientId=${patientId}`}>
          <ReceiptIndianRupee aria-hidden />
          {t('billing.counter.billPatient')}
        </Link>
      </Button>
    </Can>
  );
  if (bills.isLoading) return <Skeleton className="h-32 w-full" />;
  if (bills.isError) return <ErrorState error={bills.error} onRetry={() => void bills.refetch()} />;
  const items = bills.data?.items ?? [];
  if (!items.length)
    return <EmptyState icon={ReceiptIndianRupee} title={t('patients.profile.noBills')} action={counter} />;
  return (
    <div className="space-y-3">
      <div className="flex justify-end">{counter}</div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('billing.list.date')}</TableHead>
            <TableHead>{t('billing.list.number')}</TableHead>
            <TableHead>{t('billing.list.status')}</TableHead>
            <TableHead className="text-right">{t('billing.totals.net')}</TableHead>
            <TableHead className="text-right">{t('billing.totals.due')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((b) => (
            <TableRow key={b.id}>
              <TableCell>{formatDate(b.createdAt)}</TableCell>
              <TableCell>
                <Link
                  className="font-mono text-billing underline-offset-4 hover:underline"
                  to={`/billing/bills/${b.id}`}
                >
                  {b.invoiceNo ?? t('billing.status.DRAFT')}
                </Link>
              </TableCell>
              <TableCell>
                <StatusBadge tone={invoiceTone[b.status] ?? 'neutral'}>
                  {t(`billing.status.${b.status}`)}
                </StatusBadge>
              </TableCell>
              <TableCell className="text-right">
                <Money paise={b.totals.net} />
              </TableCell>
              <TableCell className="text-right">
                <Money paise={b.totals.due} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
