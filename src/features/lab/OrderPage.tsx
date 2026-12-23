import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { toast } from 'sonner';
import { useAmendLabResult, useCancelLabOrderLine, useGetLabOrder } from '@/api/generated/lab/lab';
import type { LabOrderItem } from '@/api/generated/model';
import { usePermission } from '@/auth/usePermission';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { FormField } from '@/features/admin/masters/fields';
import { formatDateTime } from '@/lib/format';
import { ESignDialog, LabNav, PatientLine, PriorityBadge, TubeChip } from './components';
import { OrderItemsTable, ReportList } from './OrderView';
import { SAMPLE_TONE, invalidateLab, labErrorText, parseValue, resultOf } from './utils';

/**
 * /lab/orders/:id: one order: patient, tests with results and turnaround, tubes, signed reports (print / reprint).
 * Tests not yet collected can be cancelled (the charge is cancelled with them); an authorised result can be amended
 * with a reason and the pathologist's password (a new report version is issued).
 */
export function OrderPage() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const order = useGetLabOrder(id);
  const canCancel = usePermission('lab.order');
  const canAmend = usePermission('lab.result.amend');
  const cancel = useCancelLabOrderLine();
  const [cancelling, setCancelling] = useState<{ lineId: string; name: string } | null>(null);
  const [amending, setAmending] = useState<LabOrderItem | null>(null);
  if (order.isPending) return <Skeleton className="h-96 w-full" />;
  if (order.isError) return <ErrorState error={order.error} onRetry={() => void order.refetch()} />;
  const o = order.data;
  const activeLines = new Map(o.lines.filter((l) => l.status === 'ACTIVE').map((l) => [l.id, l]));
  const action = (item: LabOrderItem) => (
    <span className="inline-flex gap-2">
      {canCancel && item.status === 'ORDERED' && activeLines.has(item.lineId) && (
        <Button
          variant="outline"
          className="min-h-11"
          onClick={() => setCancelling({ lineId: item.lineId, name: activeLines.get(item.lineId)!.name })}
        >
          {t('lab.order.cancel')}
        </Button>
      )}
      {canAmend && item.status === 'AUTHORISED' && resultOf(item) && (
        <Button variant="outline" className="min-h-11" onClick={() => setAmending(item)}>
          {t('lab.order.amend')}
        </Button>
      )}
    </span>
  );
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('lab.order.title', { no: o.orderNo })}
        description={`${t(`lab.source.${o.source}`)} · ${formatDateTime(o.createdAt)}`}
      />
      <LabNav />
      <div className="space-y-1 rounded-lg border p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <PatientLine patient={o.patient} bed={o.bed} />
          <span className="flex gap-2">
            <PriorityBadge priority={o.priority} />
            {o.paymentPending && (
              <StatusBadge tone="warning">{t('lab.collection.paymentPending')}</StatusBadge>
            )}
          </span>
        </div>
        <p className="text-sm text-muted-foreground">
          {t('lab.order.doctor')}: {o.doctor?.name ?? o.referredBy ?? '-'}
          {o.clinicalInfo ? ` · ${o.clinicalInfo}` : ''}
          {o.condition ? ` · ${t(`lab.condition.${o.condition}`)}` : ''}
        </p>
      </div>
      <section aria-label={t('lab.order.tests')} className="rounded-lg border p-2">
        <OrderItemsTable order={o} action={canCancel || canAmend ? action : undefined} />
      </section>
      <div className="grid gap-4 md:grid-cols-2">
        <section aria-label={t('lab.order.samples')} className="space-y-2 rounded-lg border p-3">
          <h2 className="font-semibold">{t('lab.order.samples')}</h2>
          {o.samples.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('lab.order.noSamples')}</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {o.samples.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-2">
                  <TubeChip container={s.container} sampleNo={s.sampleNo} />
                  <StatusBadge tone={SAMPLE_TONE[s.status]}>{t(`lab.sampleStatus.${s.status}`)}</StatusBadge>
                  {s.rejectReason && (
                    <span className="text-muted-foreground">{t(`lab.rejectReason.${s.rejectReason}`)}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-label={t('lab.order.reports')} className="space-y-2 rounded-lg border p-3">
          <h2 className="font-semibold">{t('lab.order.reports')}</h2>
          <ReportList reports={o.reports} />
        </section>
      </div>
      <ReasonDialog
        open={!!cancelling}
        onOpenChange={(v) => !v && setCancelling(null)}
        title={t('lab.order.cancelTitle', { test: cancelling?.name ?? '' })}
        confirmLabel={t('lab.order.cancel')}
        minLength={3}
        pending={cancel.isPending}
        onConfirm={(reason) =>
          cancelling &&
          cancel.mutate(
            { id: o.id, lineId: cancelling.lineId, data: { reason } },
            {
              onSuccess: () => {
                toast.success(t('lab.order.cancelled'));
                setCancelling(null);
                void invalidateLab(queryClient);
              },
              onError: (e) => toast.error(labErrorText(t, e)),
            },
          )
        }
      />
      {amending && <AmendDialog item={amending} onClose={() => setAmending(null)} />}
    </div>
  );
}

function AmendDialog({ item, onClose }: { item: LabOrderItem; onClose: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const id = useId();
  const amend = useAmendLabResult();
  const current = resultOf(item)!;
  const numeric = item.test.resultType === 'NUMERIC';
  const [value, setValue] = useState(numeric ? String(current.value ?? '') : (current.text ?? ''));
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string>();
  return (
    <ESignDialog
      open
      onOpenChange={(v) => !v && onClose()}
      title={t('lab.order.amendTitle', { test: item.test.name })}
      description={t('lab.order.amendHint', { value: `${current.display} ${current.unit ?? ''}`.trim() })}
      submitLabel={t('lab.order.amend')}
      pending={amend.isPending}
      error={error}
      onSign={(password) => {
        if (reason.trim().length < 3) return setError(t('lab.errors.form.reason'));
        const n = numeric ? parseValue(value) : null;
        if (numeric && n === null) return setError(t('lab.errors.form.number'));
        amend.mutate(
          {
            id: current.id,
            data: { ...(numeric ? { value: n } : { text: value.trim() }), reason: reason.trim(), password },
          },
          {
            onSuccess: () => {
              toast.success(t('lab.order.amendedSaved'));
              void invalidateLab(queryClient);
              onClose();
            },
            onError: (e) => setError(labErrorText(t, e)),
          },
        );
      }}
      extra={
        <>
          <FormField id={`${id}-v`} label={t('lab.order.newValue')}>
            <Input
              id={`${id}-v`}
              className="h-11"
              autoFocus
              inputMode={numeric ? 'decimal' : undefined}
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </FormField>
          <FormField id={`${id}-r`} label={t('lab.order.amendReason')}>
            <Input
              id={`${id}-r`}
              className="h-11"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </FormField>
        </>
      }
    />
  );
}
