import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react';
import { useId, useState } from 'react';
import { useForm, useWatch, type FieldError } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  useCompleteEmrOrder,
  useCreateEmrOrder,
  useListEmrOrders,
  useStopEmrOrder,
} from '@/api/generated/emr-inpatient/emr-inpatient';
import type { EmrOrder, EmrOrderWarningsItem } from '@/api/generated/model';
import { usePermissions } from '@/auth/usePermission';
import { ErrorState } from '@/components/hms/ErrorState';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { FormField } from '@/features/admin/masters/fields';
import { DrugSearch } from '@/features/emr/DrugSearch';
import { Chips } from '@/features/emr/RxGrid';
import { ROUTES, TIMINGS } from '@/features/emr/consult';
import { LabCatalogPicker } from '@/features/lab/DoctorLab';
import { NativeSelect } from '@/features/patients/fields';
import { applyApiError } from '@/lib/form-errors';
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import {
  CATEGORIES,
  emptyOrder,
  IP_FREQUENCY_CHIPS,
  orderBody,
  orderLine,
  orderSchema,
  type Category,
  type OrderValues,
} from './orders';
import { invalidateInpatient, wardErrorText } from './utils';

const STATUS_TONE = {
  ACTIVE: 'info',
  COMPLETED: 'success',
  CANCELLED: 'neutral',
  DISCONTINUED: 'neutral',
} as const;

/**
 * Doctor orders (M04 W3 / W4, inpatient): medicines with the OPD drug search and frequency chips (plus Q6H / STAT /
 * SOS), lab / radiology / procedure / diet and nursing orders (a vitals order sets how often vitals are due).
 * Allergy and duplicate warnings come back amber and never block. Active orders on top; stop with a reason.
 */
export function OrdersTab({ admissionId, live }: { admissionId: string; live: boolean }) {
  const { t } = useTranslation();
  const has = usePermissions();
  const queryClient = useQueryClient();
  const canWrite = live && has('emr.write');
  const orders = useListEmrOrders(admissionId, { status: 'ALL' });
  const stop = useStopEmrOrder();
  const complete = useCompleteEmrOrder();
  const [stopping, setStopping] = useState<EmrOrder | null>(null);
  const [warnings, setWarnings] = useState<EmrOrderWarningsItem[]>([]);
  const items = orders.data?.items ?? [];
  const active = items.filter((o) => o.status === 'ACTIVE');
  const ended = items.filter((o) => o.status !== 'ACTIVE');
  const refresh = () => void invalidateInpatient(queryClient);

  return (
    <div className="space-y-4">
      {canWrite && (
        <OrderForm
          admissionId={admissionId}
          onPlaced={(o) => {
            setWarnings(o.warnings);
            refresh();
          }}
        />
      )}
      {warnings.length > 0 && (
        <div
          role="alert"
          className="space-y-1 rounded-lg border border-amber-400 bg-amber-50 p-3 text-amber-950"
        >
          {warnings.map((w) => (
            <p key={w.message} className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                {w.message}
                {w.alertText && <span className="block text-sm">{w.alertText}</span>}
              </span>
            </p>
          ))}
        </div>
      )}
      {orders.isPending ? (
        <Skeleton className="h-40" />
      ) : orders.isError ? (
        <ErrorState error={orders.error} onRetry={() => void orders.refetch()} />
      ) : (
        <>
          <OrderList
            title={t('ward.orders.active')}
            items={active}
            empty={t('ward.orders.noneActive')}
            actions={
              canWrite
                ? (o) => (
                    <>
                      {o.category !== 'MEDICATION' && (
                        <Button
                          variant="outline"
                          className="min-h-11"
                          disabled={complete.isPending}
                          onClick={() =>
                            complete.mutate(
                              { id: o.id },
                              { onSuccess: refresh, onError: (err) => toast.error(wardErrorText(t, err)) },
                            )
                          }
                        >
                          {t('ward.orders.complete')}
                        </Button>
                      )}
                      <Button variant="outline" className="min-h-11" onClick={() => setStopping(o)}>
                        {t('ward.orders.stop')}
                      </Button>
                    </>
                  )
                : undefined
            }
          />
          {ended.length > 0 && <OrderList title={t('ward.orders.ended')} items={ended} empty="" />}
        </>
      )}
      <ReasonDialog
        open={!!stopping}
        onOpenChange={(open) => !open && setStopping(null)}
        title={t('ward.orders.stopTitle')}
        description={stopping?.title}
        confirmLabel={t('ward.orders.stop')}
        minLength={3}
        pending={stop.isPending}
        onConfirm={(reason) =>
          stopping &&
          stop.mutate(
            { id: stopping.id, data: { reason } },
            {
              onSuccess: () => {
                toast.success(t('ward.orders.stopped'));
                setStopping(null);
                refresh();
              },
              onError: (err) => toast.error(wardErrorText(t, err)),
            },
          )
        }
      />
    </div>
  );
}

function OrderList({
  title,
  items,
  empty,
  actions,
}: {
  title: string;
  items: EmrOrder[];
  empty: string;
  actions?: (o: EmrOrder) => React.ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <section aria-label={title} className="rounded-lg border bg-background">
      <h2 className="border-b p-3 font-semibold">{title}</h2>
      {items.length === 0 ? (
        <p className="p-4 text-center text-muted-foreground">{empty}</p>
      ) : (
        <ul className="divide-y">
          {items.map((o) => (
            <li key={o.id} className="flex flex-wrap items-center gap-3 p-3">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2">
                  <StatusBadge tone="neutral">{t(`ward.orders.cat.${o.category}`)}</StatusBadge>
                  <span className={cn('font-semibold', o.status !== 'ACTIVE' && 'line-through')}>
                    {o.title}
                  </span>
                  {o.priority !== 'ROUTINE' && <StatusBadge tone="danger">{o.priority}</StatusBadge>}
                  {o.medication?.highRisk && (
                    <StatusBadge tone="danger">{t('ward.mar.highRisk')}</StatusBadge>
                  )}
                </p>
                <p className="text-sm text-muted-foreground">{orderLine(t, o)}</p>
                <p className="text-xs text-muted-foreground">
                  {o.orderNo} · {o.orderedBy.name} · {formatDateTime(o.orderedAt)}
                  {o.stopReason && ` · ${t('ward.orders.stopReason', { reason: o.stopReason })}`}
                </p>
              </div>
              <StatusBadge tone={STATUS_TONE[o.status]}>{t(`ward.orders.status.${o.status}`)}</StatusBadge>
              {actions?.(o)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function OrderForm({ admissionId, onPlaced }: { admissionId: string; onPlaced: (o: EmrOrder) => void }) {
  const { t } = useTranslation();
  const id = useId();
  const create = useCreateEmrOrder();
  const form = useForm<OrderValues>({ resolver: zodResolver(orderSchema), defaultValues: emptyOrder() });
  const category = useWatch({ control: form.control, name: 'category' });
  const drugName = useWatch({ control: form.control, name: 'drugName' });
  const vitals = useWatch({ control: form.control, name: 'vitals' });
  const code = useWatch({ control: form.control, name: 'code' });
  const labCodes = (code ?? '')
    .split(/[,\s]+/)
    .map((c) => c.trim().toUpperCase())
    .filter(Boolean);
  const errors = form.formState.errors;
  const reg = form.register;
  const err = (k: keyof OrderValues) => errors[k] as FieldError | undefined;

  const submit = form.handleSubmit((v) =>
    create.mutate(
      { admissionId, data: orderBody(v) },
      {
        onSuccess: (o) => {
          toast.success(t('ward.orders.placed', { no: o.orderNo, doses: o.dosesScheduled }));
          form.reset(emptyOrder(v.category));
          onPlaced(o);
        },
        onError: (e) => {
          // Medicine field errors arrive as body.medication.<field>: shown as one message at the top.
          const top = applyApiError(form, e, { fields: { title: true } });
          if (top) toast.error(top);
        },
      },
    ),
  );

  return (
    <form
      aria-label={t('ward.orders.new')}
      className="space-y-3 rounded-lg border bg-background p-4"
      onSubmit={(e) => void submit(e)}
    >
      <div role="group" aria-label={t('ward.orders.category')} className="flex flex-wrap gap-1">
        {CATEGORIES.map((c: Category) => (
          <button
            key={c}
            type="button"
            aria-pressed={category === c}
            onClick={() => form.reset({ ...emptyOrder(c), priority: form.getValues('priority') })}
            className={cn(
              'min-h-11 rounded-md border px-3 text-sm font-medium',
              category === c ? 'bg-clinical text-white' : 'hover:bg-muted',
            )}
          >
            {t(`ward.orders.cat.${c}`)}
          </button>
        ))}
      </div>
      {category === 'MEDICATION' ? (
        <div className="space-y-3">
          {drugName ? (
            <p className="flex flex-wrap items-center gap-2">
              <span className="text-lg font-semibold">{drugName}</span>
              <span className="text-muted-foreground">{form.getValues('genericName')}</span>
              <Button
                type="button"
                variant="ghost"
                className="min-h-11"
                onClick={() => {
                  form.setValue('drugName', '');
                  form.setValue('genericName', '');
                  form.setValue('stockItemId', null);
                }}
              >
                {t('ward.orders.changeDrug')}
              </Button>
            </p>
          ) : (
            <div>
              <DrugSearch
                onPick={(d) => {
                  form.setValue('stockItemId', d.id);
                  form.setValue('drugName', d.name);
                  form.setValue('genericName', d.genericName ?? d.name);
                  form.clearErrors('drugName');
                }}
                onGeneric={(name) => {
                  form.setValue('stockItemId', null);
                  form.setValue('drugName', name);
                  form.setValue('genericName', name);
                  form.clearErrors('drugName');
                }}
              />
              {errors.drugName && <p className="text-sm text-destructive">{t('ward.orders.e.drug')}</p>}
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <FormField id={`${id}-dose`} label={t('ward.orders.dose')} error={err('dose')}>
              <Input id={`${id}-dose`} inputMode="decimal" className="h-11" {...reg('dose')} />
            </FormField>
            <FormField id={`${id}-unit`} label={t('ward.orders.unit')} error={err('doseUnit')}>
              <Input id={`${id}-unit`} className="h-11" {...reg('doseUnit')} />
            </FormField>
            <FormField id={`${id}-route`} label={t('ward.orders.route')}>
              <NativeSelect
                id={`${id}-route`}
                options={ROUTES.map((r) => [r, t(`emr.route.${r}`)])}
                {...reg('route')}
              />
            </FormField>
            <FormField id={`${id}-freq`} label={t('ward.orders.frequency')} error={err('frequency')}>
              <Input id={`${id}-freq`} className="h-11 font-mono" placeholder="1-0-1" {...reg('frequency')} />
            </FormField>
            <FormField id={`${id}-timing`} label={t('ward.orders.timing')}>
              <NativeSelect
                id={`${id}-timing`}
                options={TIMINGS.map((x) => [x, t(`emr.timing.${x}`)])}
                {...reg('timing')}
              />
            </FormField>
            <FormField id={`${id}-days`} label={t('ward.orders.daysLabel')} error={err('durationDays')}>
              <Input id={`${id}-days`} inputMode="numeric" className="h-11" {...reg('durationDays')} />
            </FormField>
          </div>
          <Chips
            label={t('ward.orders.frequency')}
            words={IP_FREQUENCY_CHIPS}
            onPick={(w) => {
              form.setValue('frequency', w, { shouldValidate: form.formState.isSubmitted });
              if (w === 'SOS') form.setValue('prn', true);
            }}
          />
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
              <input type="checkbox" className="size-5" {...reg('prn')} />
              {t('ward.orders.prn')}
            </label>
            <div className="min-w-60 flex-1">
              <FormField id={`${id}-instr`} label={t('ward.orders.instructions')}>
                <Input id={`${id}-instr`} className="h-11" {...reg('instructions')} />
              </FormField>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
          <FormField id={`${id}-title`} label={t(`ward.orders.titleFor.${category}`)} error={err('title')}>
            <Input id={`${id}-title`} className="h-11" autoFocus {...reg('title')} />
          </FormField>
          {category === 'NURSING' ? (
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
                <input type="checkbox" className="size-5" {...reg('vitals')} />
                {t('ward.orders.vitalsOrder')}
              </label>
              {vitals && (
                <div className="w-28">
                  <FormField id={`${id}-every`} label={t('ward.orders.everyHours')} error={err('everyHours')}>
                    <Input id={`${id}-every`} inputMode="numeric" className="h-11" {...reg('everyHours')} />
                  </FormField>
                </div>
              )}
            </div>
          ) : category === 'LAB' ? (
            <FormField id={`${id}-code`} label={t('ward.orders.code')} hint={t('lab.doctor.codesHint')}>
              <Input id={`${id}-code`} className="h-11 font-mono" {...reg('code')} />
            </FormField>
          ) : (
            <FormField id={`${id}-code`} label={t('ward.orders.code')}>
              <Input id={`${id}-code`} className="h-11 font-mono" {...reg('code')} />
            </FormField>
          )}
          {category === 'LAB' && (
            <div className="sm:col-span-2">
              <FormField id={`${id}-labpick`} label={t('lab.doctor.addTest')}>
                <LabCatalogPicker
                  id={`${id}-labpick`}
                  picked={labCodes}
                  onPick={(c) => {
                    // the API reads a LAB order's code as a list of lab test / panel codes
                    form.setValue('code', [...labCodes, c.code].join(', '), { shouldDirty: true });
                    const title = form.getValues('title').trim();
                    form.setValue('title', title ? `${title}, ${c.name}` : c.name, { shouldValidate: true });
                  }}
                />
              </FormField>
            </div>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-40">
          <FormField id={`${id}-prio`} label={t('ward.orders.priority')}>
            <NativeSelect
              id={`${id}-prio`}
              options={(['ROUTINE', 'URGENT', 'STAT'] as const).map((p) => [p, t(`ward.orders.prio.${p}`)])}
              {...reg('priority')}
            />
          </FormField>
        </div>
        <div className="min-w-60 flex-1">
          <FormField id={`${id}-note`} label={t('ward.orders.note')}>
            <Input id={`${id}-note`} className="h-11" {...reg('note')} />
          </FormField>
        </div>
        <Button type="submit" className="min-h-11" disabled={create.isPending}>
          {create.isPending ? t('common.saving') : t('ward.orders.place')}
        </Button>
      </div>
    </form>
  );
}
