import { PackagePlus, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import type { ListStockGrnsParams } from '@/api/generated/model';
import { useListStockGrns } from '@/api/generated/stock/stock';
import { Can } from '@/auth/Can';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { invoiceTone } from '@/features/billing/utils';
import { NativeSelect } from '@/features/patients/fields';
import { formatDate, formatDateTime } from '@/lib/format';

const STATUSES = ['DRAFT', 'FINAL', 'CANCELLED'] as const;

/** /stock/grns: goods received notes, newest first. Drafts can be opened and finished. */
export function GrnListPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const status = (params.get('status') ?? '') as ListStockGrnsParams['status'] | '';
  const grns = useListStockGrns({ page: 1, pageSize: 100, ...(status ? { status } : {}) });
  const items = grns.data?.items ?? [];
  const add = (
    <Can permission="stock.receive">
      <Button asChild className="min-h-11">
        <Link to="/stock/grns/new">
          <Plus aria-hidden />
          {t('stock.grn.new')}
        </Link>
      </Button>
    </Can>
  );
  return (
    <div className="space-y-4">
      <PageHeader title={t('stock.grn.listTitle')} description={t('stock.grn.listText')} actions={add} />
      <Field className="max-w-60">
        <FieldLabel htmlFor="grn-status">{t('stock.grn.status')}</FieldLabel>
        <NativeSelect
          id="grn-status"
          value={status ?? ''}
          emptyLabel={t('stock.grn.allStatuses')}
          options={STATUSES.map((s) => [s, t(`stock.grn.statuses.${s}`)])}
          onChange={(e) => setParams(e.target.value ? { status: e.target.value } : {}, { replace: true })}
        />
      </Field>
      {grns.isLoading ? (
        <Skeleton className="h-48 w-full" />
      ) : grns.isError ? (
        <ErrorState error={grns.error} onRetry={() => void grns.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState icon={PackagePlus} title={t('stock.grn.none')} action={add} />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('stock.grn.number')}</TableHead>
              <TableHead>{t('stock.grn.supplier')}</TableHead>
              <TableHead>{t('stock.grn.invoiceNo')}</TableHead>
              <TableHead>{t('stock.grn.invoiceDate')}</TableHead>
              <TableHead>{t('stock.grn.status')}</TableHead>
              <TableHead className="text-right">{t('stock.grn.total')}</TableHead>
              <TableHead>{t('stock.grn.entered')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((g) => (
              <TableRow key={g.id}>
                <TableCell>
                  <Link
                    className="font-mono text-pharmacy underline-offset-4 hover:underline"
                    to={`/stock/grns/${g.id}`}
                  >
                    {g.grnNo ?? t('stock.grn.statuses.DRAFT')}
                  </Link>
                </TableCell>
                <TableCell>{g.supplier.name}</TableCell>
                <TableCell className="font-mono">{g.invoiceNo}</TableCell>
                <TableCell>{formatDate(`${g.invoiceDate}T00:00:00+05:30`)}</TableCell>
                <TableCell>
                  <StatusBadge tone={invoiceTone[g.status] ?? 'neutral'}>
                    {t(`stock.grn.statuses.${g.status}`)}
                  </StatusBadge>
                </TableCell>
                <TableCell className="text-right">
                  <Money paise={g.total} />
                </TableCell>
                <TableCell className="whitespace-nowrap">{formatDateTime(g.createdAt)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
