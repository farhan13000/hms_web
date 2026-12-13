import { ReceiptIndianRupee } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { useListBillingCashiers, useListBillingInvoices } from '@/api/generated/billing/billing';
import type { ListBillingInvoicesParams } from '@/api/generated/model';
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
import { invoiceTone, PAYMENT_MODES } from './utils';

const STATUSES = ['DRAFT', 'FINAL', 'CANCELLED'] as const;

/** /billing/bills: bills by date (today by default), status, payment mode and cashier. Filters live in the URL. */
export function BillsListPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const today = todayIST();
  const filters = {
    from: params.get('from') ?? today,
    to: params.get('to') ?? today,
    status: params.get('status') ?? '',
    mode: params.get('mode') ?? '',
    cashierId: params.get('cashierId') ?? '',
  };
  const set = (name: keyof typeof filters, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    setParams(next, { replace: true });
  };
  const badRange = !!filters.from && !!filters.to && filters.from > filters.to;
  const query: ListBillingInvoicesParams = {
    limit: 200,
    ...(filters.from ? { from: filters.from } : {}),
    ...(filters.to ? { to: filters.to } : {}),
    ...(filters.status ? { status: filters.status as ListBillingInvoicesParams['status'] } : {}),
    ...(filters.mode ? { mode: filters.mode as ListBillingInvoicesParams['mode'] } : {}),
    ...(filters.cashierId ? { cashierId: filters.cashierId } : {}),
  };
  const bills = useListBillingInvoices(query, { query: { enabled: !badRange } });
  const cashiers = useListBillingCashiers({ query: { staleTime: 5 * 60_000 } });
  const items = bills.data?.items ?? [];

  return (
    <div className="space-y-4">
      <PageHeader title={t('billing.list.title')} />
      <div
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
        role="group"
        aria-label={t('billing.list.filters')}
      >
        <Field data-invalid={badRange}>
          <FieldLabel htmlFor="bills-from">{t('billing.list.from')}</FieldLabel>
          <Input
            id="bills-from"
            type="date"
            className="h-11"
            value={filters.from}
            onChange={(e) => set('from', e.target.value)}
          />
        </Field>
        <Field data-invalid={badRange}>
          <FieldLabel htmlFor="bills-to">{t('billing.list.to')}</FieldLabel>
          <Input
            id="bills-to"
            type="date"
            className="h-11"
            value={filters.to}
            onChange={(e) => set('to', e.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="bills-status">{t('billing.list.status')}</FieldLabel>
          <NativeSelect
            id="bills-status"
            value={filters.status}
            emptyLabel={t('billing.list.all')}
            options={STATUSES.map((s) => [s, t(`billing.status.${s}`)])}
            onChange={(e) => set('status', e.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="bills-mode">{t('billing.pay.mode')}</FieldLabel>
          <NativeSelect
            id="bills-mode"
            value={filters.mode}
            emptyLabel={t('billing.list.all')}
            options={PAYMENT_MODES.map((m) => [m, t(`billing.mode.${m}`)])}
            onChange={(e) => set('mode', e.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="bills-cashier">{t('billing.list.cashier')}</FieldLabel>
          <NativeSelect
            id="bills-cashier"
            value={filters.cashierId}
            emptyLabel={t('billing.list.all')}
            options={(cashiers.data?.items ?? []).map((c) => [c.id, c.name])}
            onChange={(e) => set('cashierId', e.target.value)}
          />
        </Field>
      </div>
      {badRange ? (
        <p role="alert" className="text-sm text-destructive">
          {t('billing.list.badRange')}
        </p>
      ) : bills.isLoading ? (
        <Skeleton className="h-48 w-full" />
      ) : bills.isError ? (
        <ErrorState error={bills.error} onRetry={() => void bills.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState icon={ReceiptIndianRupee} title={t('billing.list.none')} />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('billing.list.date')}</TableHead>
              <TableHead>{t('billing.list.number')}</TableHead>
              <TableHead>{t('billing.list.patient')}</TableHead>
              <TableHead>{t('billing.list.status')}</TableHead>
              <TableHead className="text-right">{t('billing.totals.net')}</TableHead>
              <TableHead className="text-right">{t('billing.totals.due')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((b) => (
              <TableRow key={b.id}>
                <TableCell className="whitespace-nowrap">{formatDateTime(b.createdAt)}</TableCell>
                <TableCell>
                  <Link
                    className="font-mono text-billing underline-offset-4 hover:underline"
                    to={`/billing/bills/${b.id}`}
                  >
                    {b.invoiceNo ?? t('billing.status.DRAFT')}
                  </Link>
                </TableCell>
                <TableCell>
                  {b.patient?.fullName}
                  <span className="block font-mono text-xs text-muted-foreground">{b.patient?.uhid}</span>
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
      )}
    </div>
  );
}
