import { ClipboardList } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useListLabOrders } from '@/api/generated/lab/lab';
import type { ListLabOrdersSource } from '@/api/generated/model';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { NativeSelect } from '@/features/patients/fields';
import { formatDateTime } from '@/lib/format';
import { CriticalBanner, LabNav, PriorityBadge } from './components';
import { ITEM_TONE, byPriority, matches } from './utils';

const SOURCES: ListLabOrdersSource[] = ['OPD', 'WALK_IN', 'IPD'];

/**
 * /lab: the lab's front page: critical results nobody has been told about yet (red, oldest first, with "log call"),
 * then the orders still open, STAT first. A row opens the order.
 */
export function HomePage() {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const [source, setSource] = useState<ListLabOrdersSource | ''>('');
  const orders = useListLabOrders(
    { pending: 'true', limit: 200, ...(source ? { source } : {}) },
    { query: { refetchInterval: 30_000 } },
  );
  const rows = byPriority(orders.data ?? []).filter((o) =>
    matches([o.orderNo, o.patient.fullName, o.patient.uhid, ...o.tests.map((x) => x.code)], search),
  );
  return (
    <div className="space-y-4">
      <PageHeader title={t('lab.home.title')} description={t('lab.home.description')} />
      <LabNav />
      <CriticalBanner />
      <div className="flex flex-wrap gap-2">
        <Input
          type="search"
          autoFocus
          className="h-11 max-w-sm"
          aria-label={t('lab.search')}
          placeholder={t('lab.search')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <NativeSelect
          aria-label={t('lab.collection.source')}
          className="w-40"
          value={source}
          onChange={(e) => setSource(e.target.value as ListLabOrdersSource | '')}
          emptyLabel={t('lab.collection.allSources')}
          options={SOURCES.map((s) => [s, t(`lab.source.${s}`)])}
        />
      </div>
      {orders.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : orders.isError ? (
        <ErrorState error={orders.error} onRetry={() => void orders.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState icon={ClipboardList} title={t('lab.home.none')} />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('lab.order.no')}</TableHead>
              <TableHead>{t('lab.patient')}</TableHead>
              <TableHead>{t('lab.order.tests')}</TableHead>
              <TableHead>{t('lab.order.at')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((o) => (
              <TableRow key={o.id}>
                <TableCell>
                  <Link
                    to={`/lab/orders/${o.id}`}
                    className="font-medium text-primary underline-offset-4 hover:underline"
                  >
                    {o.orderNo}
                  </Link>{' '}
                  <PriorityBadge priority={o.priority} />
                  <span className="block text-xs text-muted-foreground">
                    {t(`lab.source.${o.source}`)}
                    {o.bed ? ` · ${o.bed.wardName} ${o.bed.code}` : ''}
                  </span>
                </TableCell>
                <TableCell>
                  {o.patient.fullName}
                  <span className="block font-mono text-xs text-muted-foreground">{o.patient.uhid}</span>
                </TableCell>
                <TableCell>
                  <span className="flex flex-wrap gap-1">
                    {o.tests.map((x, i) => (
                      <StatusBadge key={`${x.code}-${i}`} tone={ITEM_TONE[x.status]}>
                        {x.code}
                        <span className="sr-only"> {t(`lab.itemStatus.${x.status}`)}</span>
                      </StatusBadge>
                    ))}
                  </span>
                </TableCell>
                <TableCell className="whitespace-nowrap">{formatDateTime(o.createdAt)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}
