import { ReceiptText } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import type { ListPharmacySalesParams } from '@/api/generated/model';
import { useGetPharmacyDailySales, useListPharmacySales } from '@/api/generated/pharmacy/pharmacy';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { todayIST } from '@/features/opd/utils';
import { NativeSelect } from '@/features/patients/fields';
import { formatDateTime } from '@/lib/format';
import { saleTone } from './utils';

const STATUSES = ['COMPLETED', 'CANCELLED'] as const;

/**
 * /pharmacy/sales: sales by date (today by default), status, or bill number (type or scan it from the bill). A
 * single day also shows that day's summary (sales, cancels, returns).
 */
export function SalesListPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const today = todayIST();
  const filters = {
    from: params.get('from') ?? today,
    to: params.get('to') ?? today,
    status: params.get('status') ?? '',
    bill: params.get('bill') ?? '',
  };
  const set = (name: keyof typeof filters, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    setParams(next, { replace: true });
  };
  const badRange = !!filters.from && !!filters.to && filters.from > filters.to;
  const bill = filters.bill.trim();
  // a bill number finds the sale on any date
  const query: ListPharmacySalesParams = bill
    ? { invoiceNo: bill, limit: 50 }
    : {
        limit: 200,
        ...(filters.from ? { from: filters.from } : {}),
        ...(filters.to ? { to: filters.to } : {}),
        ...(filters.status ? { status: filters.status as ListPharmacySalesParams['status'] } : {}),
      };
  const sales = useListPharmacySales(query, { query: { enabled: !badRange } });
  const oneDay = !bill && filters.from && filters.from === filters.to ? filters.from : null;
  const items = sales.data?.items ?? [];

  return (
    <div className="space-y-4">
      <PageHeader title={t('pharmacy.sales.title')} />
      <div
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        role="group"
        aria-label={t('pharmacy.sales.filters')}
      >
        <Field>
          <FieldLabel htmlFor="sales-bill">{t('pharmacy.sales.billNo')}</FieldLabel>
          <Input
            id="sales-bill"
            type="search"
            autoFocus
            className="h-11 font-mono"
            placeholder="PH/26-27/0000001"
            value={filters.bill}
            onChange={(e) => set('bill', e.target.value)}
          />
        </Field>
        <Field data-invalid={badRange}>
          <FieldLabel htmlFor="sales-from">{t('billing.list.from')}</FieldLabel>
          <Input
            id="sales-from"
            type="date"
            className="h-11"
            disabled={!!bill}
            value={filters.from}
            onChange={(e) => set('from', e.target.value)}
          />
        </Field>
        <Field data-invalid={badRange}>
          <FieldLabel htmlFor="sales-to">{t('billing.list.to')}</FieldLabel>
          <Input
            id="sales-to"
            type="date"
            className="h-11"
            disabled={!!bill}
            value={filters.to}
            onChange={(e) => set('to', e.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="sales-status">{t('billing.list.status')}</FieldLabel>
          <NativeSelect
            id="sales-status"
            disabled={!!bill}
            value={filters.status}
            emptyLabel={t('billing.list.all')}
            options={STATUSES.map((s) => [s, t(`pharmacy.sales.status.${s}`)])}
            onChange={(e) => set('status', e.target.value)}
          />
        </Field>
      </div>
      {oneDay && <DaySummary date={oneDay} />}
      {badRange ? (
        <p role="alert" className="text-sm text-destructive">
          {t('billing.list.badRange')}
        </p>
      ) : sales.isLoading ? (
        <Skeleton className="h-48 w-full" />
      ) : sales.isError ? (
        <ErrorState error={sales.error} onRetry={() => void sales.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState icon={ReceiptText} title={t('pharmacy.sales.none')} />
      ) : (
        <Table aria-label={t('pharmacy.sales.title')}>
          <TableHeader>
            <TableRow>
              <TableHead>{t('billing.list.date')}</TableHead>
              <TableHead>{t('pharmacy.sales.billNo')}</TableHead>
              <TableHead>{t('pharmacy.counter.buyer')}</TableHead>
              <TableHead>{t('billing.list.status')}</TableHead>
              <TableHead className="text-right">{t('pharmacy.bill.net')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((s) => (
              <TableRow key={s.id}>
                <TableCell className="whitespace-nowrap">{formatDateTime(s.createdAt)}</TableCell>
                <TableCell>
                  <Link
                    className="font-mono text-pharmacy underline-offset-4 hover:underline"
                    to={`/pharmacy/sales/${s.id}`}
                  >
                    {s.invoiceNo}
                  </Link>
                </TableCell>
                <TableCell>
                  {s.patient ? (
                    <>
                      {s.patient.fullName}
                      <span className="block font-mono text-xs text-muted-foreground">{s.patient.uhid}</span>
                    </>
                  ) : (
                    s.customer?.name
                  )}
                </TableCell>
                <TableCell>
                  <StatusBadge tone={saleTone[s.status] ?? 'neutral'}>
                    {t(`pharmacy.sales.status.${s.status}`)}
                  </StatusBadge>
                </TableCell>
                <TableCell className="text-right">
                  <Money paise={s.total} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

/** One day at the counter (GET /pharmacy/reports/daily-sales). */
function DaySummary({ date }: { date: string }) {
  const { t } = useTranslation();
  const day = useGetPharmacyDailySales({ date });
  if (!day.data) return null;
  const d = day.data;
  return (
    <dl className="grid gap-3 rounded-md border p-4 sm:grid-cols-4" aria-label={t('pharmacy.sales.day')}>
      <div>
        <dt className="text-sm text-muted-foreground">{t('pharmacy.sales.daySales', { count: d.sales })}</dt>
        <dd className="text-lg font-semibold">
          <Money paise={d.salesTotal} />
        </dd>
      </div>
      <div>
        <dt className="text-sm text-muted-foreground">
          {t('pharmacy.sales.dayReturns', { count: d.returns })}
        </dt>
        <dd className="text-lg font-semibold">
          <Money paise={d.returnsTotal} />
        </dd>
      </div>
      <div>
        <dt className="text-sm text-muted-foreground">{t('pharmacy.sales.dayNet')}</dt>
        <dd className="text-lg font-semibold">
          <Money paise={d.netTotal} />
        </dd>
      </div>
      <div>
        <dt className="text-sm text-muted-foreground">{t('pharmacy.sales.dayCancelled')}</dt>
        <dd className="text-lg font-semibold">{d.cancelled}</dd>
      </div>
    </dl>
  );
}
