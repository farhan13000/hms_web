// Laboratory (W15) on the doctor's screens: the test picker, the OPD consult's "Lab tests" section and the ward
// chart's "Lab" tab (orders, results, reports).
import { useQueryClient } from '@tanstack/react-query';
import { FlaskConical, X } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { useCreateLabOrder, useGetLabOrder, useLabCatalog, useListLabOrders } from '@/api/generated/lab/lab';
import type { CreateLabOrderBodyPriority, LabCatalogItem, LabOrderSummary } from '@/api/generated/model';
import { usePermission } from '@/auth/usePermission';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { Money } from '@/components/hms/Money';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { FormField } from '@/features/admin/masters/fields';
import { NativeSelect } from '@/features/patients/fields';
import { formatDateTime } from '@/lib/format';
import { PriorityBadge } from './components';
import { OrderItemsTable, ReportList } from './OrderView';
import { invalidateLab, labErrorText, progress } from './utils';

/**
 * Search the lab catalog (tests and panels) and pick one: typing narrows the list, Enter or a click picks the
 * first / that row. Picked codes are shown by the caller.
 */
export function LabCatalogPicker({
  id,
  picked,
  onPick,
  autoFocus,
}: {
  id: string;
  picked: readonly string[];
  onPick: (item: LabCatalogItem) => void;
  autoFocus?: boolean;
}) {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const catalog = useLabCatalog(search.trim() ? { search: search.trim() } : {});
  const items = (catalog.data ?? []).filter((c) => !picked.includes(c.code)).slice(0, 8);
  const pick = (c: LabCatalogItem) => {
    onPick(c);
    setSearch('');
  };
  return (
    <div className="space-y-1">
      <Input
        id={id}
        type="search"
        className="h-11"
        autoFocus={autoFocus}
        autoComplete="off"
        placeholder={t('lab.doctor.searchTests')}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (search.trim() && items[0]) pick(items[0]);
          }
        }}
      />
      {search.trim() !== '' && (
        <ul
          role="listbox"
          aria-label={t('lab.doctor.matches')}
          className="max-h-56 overflow-y-auto rounded-md border"
        >
          {items.length === 0 && (
            <li className="p-2 text-sm text-muted-foreground">{t('lab.doctor.noMatch')}</li>
          )}
          {items.map((c) => (
            <li key={`${c.kind}-${c.id}`} role="option" aria-selected={false}>
              <button
                type="button"
                className="flex min-h-11 w-full items-center justify-between gap-2 px-2 text-left text-sm hover:bg-muted"
                onClick={() => pick(c)}
              >
                <span>
                  <span className="font-mono">{c.code}</span> · {c.name}
                  {c.kind === 'PANEL' && (
                    <span className="text-xs text-muted-foreground">
                      {' '}
                      · {t('lab.doctor.panelOf', { count: c.tests })}
                    </span>
                  )}
                </span>
                {c.rate !== null && <Money paise={c.rate} />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The picked tests as removable chips. */
function PickedChips({ items, onRemove }: { items: LabCatalogItem[]; onRemove: (code: string) => void }) {
  const { t } = useTranslation();
  if (!items.length) return null;
  return (
    <ul className="flex flex-wrap gap-2" aria-label={t('lab.doctor.picked')}>
      {items.map((c) => (
        <li
          key={c.code}
          className="inline-flex items-center gap-1 rounded-md border bg-muted/40 py-0.5 pl-2 text-sm"
        >
          <span className="font-mono">{c.code}</span> {c.name}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-9"
            aria-label={t('lab.doctor.remove', { test: c.name })}
            onClick={() => onRemove(c.code)}
          >
            <X aria-hidden />
          </Button>
        </li>
      ))}
    </ul>
  );
}

/**
 * The OPD consult's "Lab tests" section (spec M06 W0): pick tests or panels, set the priority and a clinical note,
 * order them for this visit (the charges go to the billing counter); below, this visit's lab orders with their
 * results and signed reports. Without an OPD visit (the ER, W17) the orders are the patient's and start at STAT.
 */
export function LabTestsSection({
  patientId,
  visitId,
  canOrder,
}: {
  patientId: string;
  visitId?: string;
  canOrder: boolean;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const id = useId();
  const canView = usePermission('lab.view');
  const orders = useListLabOrders(visitId ? { visitId } : { patientId }, { query: { enabled: canView } });
  const startPriority: CreateLabOrderBodyPriority = visitId ? 'ROUTINE' : 'STAT';
  const create = useCreateLabOrder();
  const [picked, setPicked] = useState<LabCatalogItem[]>([]);
  const [priority, setPriority] = useState<CreateLabOrderBodyPriority>(startPriority);
  const [info, setInfo] = useState('');
  const order = () =>
    create.mutate(
      {
        data: {
          patientId,
          ...(visitId ? { visitId } : {}),
          priority,
          clinicalInfo: info.trim(),
          codes: picked.map((p) => p.code),
        },
      },
      {
        onSuccess: (o) => {
          toast.success(t('lab.doctor.ordered', { no: o.orderNo }));
          setPicked([]);
          setInfo('');
          setPriority(startPriority);
          void invalidateLab(queryClient);
        },
        onError: (e) => toast.error(labErrorText(t, e)),
      },
    );
  if (!canView && !canOrder) return null;
  return (
    <section aria-labelledby={`${id}-title`} className="space-y-3 rounded-lg border p-4">
      <h2 id={`${id}-title`} className="flex items-center gap-2 font-semibold">
        <FlaskConical className="size-5 text-clinical" aria-hidden />
        {t('lab.doctor.title')}
      </h2>
      {canOrder && (
        <div className="space-y-2">
          <FormField id={`${id}-pick`} label={t('lab.doctor.addTest')}>
            <LabCatalogPicker
              id={`${id}-pick`}
              picked={picked.map((p) => p.code)}
              onPick={(c) => setPicked((p) => [...p, c])}
            />
          </FormField>
          <PickedChips
            items={picked}
            onRemove={(code) => setPicked((p) => p.filter((x) => x.code !== code))}
          />
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-40">
              <FormField id={`${id}-prio`} label={t('lab.doctor.priority')}>
                <NativeSelect
                  id={`${id}-prio`}
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as CreateLabOrderBodyPriority)}
                  options={(['ROUTINE', 'URGENT', 'STAT'] as const).map((p) => [p, t(`lab.priority.${p}`)])}
                />
              </FormField>
            </div>
            <div className="min-w-60 flex-1">
              <FormField id={`${id}-info`} label={t('lab.doctor.clinicalInfo')}>
                <Input
                  id={`${id}-info`}
                  className="h-11"
                  value={info}
                  onChange={(e) => setInfo(e.target.value)}
                />
              </FormField>
            </div>
            <Button
              type="button"
              className="min-h-11"
              disabled={!picked.length || create.isPending}
              onClick={order}
            >
              {create.isPending ? t('common.saving') : t('lab.doctor.order', { count: picked.length })}
            </Button>
          </div>
        </div>
      )}
      {canView &&
        (orders.isPending ? (
          <Skeleton className="h-16 w-full" />
        ) : orders.isError ? (
          <ErrorState error={orders.error} onRetry={() => void orders.refetch()} />
        ) : (
          orders.data.length > 0 && (
            <ul className="space-y-3">
              {orders.data.map((o) => (
                <OrderResults key={o.id} summary={o} />
              ))}
            </ul>
          )
        ))}
    </section>
  );
}

/** One order on a doctor's screen: header line, its tests with results, and the signed reports. */
function OrderResults({ summary }: { summary: LabOrderSummary }) {
  const { t } = useTranslation();
  const order = useGetLabOrder(summary.id);
  const p = order.data ? progress(order.data) : null;
  return (
    <li className="space-y-2 rounded-md border p-2" data-testid={`lab-order-${summary.orderNo}`}>
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <Link
          to={`/lab/orders/${summary.id}`}
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          {summary.orderNo}
        </Link>
        <PriorityBadge priority={summary.priority} />
        <span className="text-muted-foreground">{formatDateTime(summary.createdAt)}</span>
        {p && <span className="text-muted-foreground">· {t('lab.doctor.progress', p)}</span>}
      </p>
      {order.isPending ? (
        <Skeleton className="h-12 w-full" />
      ) : order.isError ? (
        <ErrorState error={order.error} onRetry={() => void order.refetch()} />
      ) : (
        <>
          <OrderItemsTable order={order.data} />
          {order.data.reports.length > 0 && <ReportList reports={order.data.reports} />}
        </>
      )}
    </li>
  );
}

/** The ward chart's "Lab" tab: this stay's lab orders (placed as EMR lab orders), newest first, with results. */
export function LabTab({ admissionId }: { admissionId: string }) {
  const { t } = useTranslation();
  const orders = useListLabOrders({ admissionId }, { query: { refetchInterval: 60_000 } });
  if (orders.isPending) return <Skeleton className="h-40 w-full" />;
  if (orders.isError) return <ErrorState error={orders.error} onRetry={() => void orders.refetch()} />;
  if (!orders.data.length)
    return (
      <EmptyState
        icon={FlaskConical}
        title={t('lab.doctor.noOrders')}
        description={t('lab.doctor.noOrdersHint')}
      />
    );
  return (
    <ul className="space-y-3">
      {orders.data.map((o) => (
        <OrderResults key={o.id} summary={o} />
      ))}
    </ul>
  );
}
