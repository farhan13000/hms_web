import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { createPoGrn, useGetPurchaseOrder } from '@/api/generated/materials/materials';
import type { PurchaseOrder } from '@/api/generated/model';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { FormField } from '@/features/admin/masters/fields';
import { applyApiError } from '@/lib/form-errors';
import { MaterialsTabs, NativeSelect } from './shared';
import { invalidateMaterials, REJECT_REASONS, splitSerials } from './utils';

const today = () => new Date().toISOString().slice(0, 10);

const lineSchema = z
  .object({
    poLineId: z.string(),
    balance: z.number(),
    tracking: z.string(),
    received: z.string().trim().regex(/^\d{1,7}$/, 'materials.validation.whole'),
    accepted: z.string().trim().regex(/^\d{1,7}$/, 'materials.validation.whole'),
    rejectReason: z.string(),
    batchNo: z.string().trim(),
    expiry: z.string(),
    mfgDate: z.string(),
    serials: z.string().trim(),
    acceptShort: z.boolean(),
  })
  .superRefine((l, ctx) => {
    const rec = Number(l.received);
    const acc = Number(l.accepted);
    if (acc > rec) ctx.addIssue({ code: 'custom', path: ['accepted'], message: 'materials.validation.acceptedOver' });
    if (rec > 0 && acc < rec && !l.rejectReason) ctx.addIssue({ code: 'custom', path: ['rejectReason'], message: 'materials.validation.rejectReason' });
    if (acc > 0 && l.tracking !== 'NONE' && l.tracking !== 'SERIAL' && !l.batchNo)
      ctx.addIssue({ code: 'custom', path: ['batchNo'], message: 'validation.required' });
    if (acc > 0 && l.tracking === 'BATCH_EXPIRY' && !l.expiry) ctx.addIssue({ code: 'custom', path: ['expiry'], message: 'validation.required' });
    if (acc > 0 && l.tracking === 'SERIAL' && splitSerials(l.serials).length !== acc)
      ctx.addIssue({ code: 'custom', path: ['serials'], message: 'materials.validation.serials' });
  });

const grnSchema = z
  .object({
    invoiceNo: z.string().trim().min(1, 'validation.required'),
    invoiceDate: z.string().min(1, 'validation.required'),
    irn: z.string().trim(),
    lines: z.array(lineSchema),
  })
  .refine((v) => v.lines.some((l) => Number(l.received) > 0), { path: ['lines'], message: 'materials.validation.oneLine' });
type GrnValues = z.input<typeof grnSchema>;

/** /procurement/pos/:id/grn: goods received against a PO, with QC (accept / reject with a reason) per line. */
export function GrnPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const q = useGetPurchaseOrder(id);
  if (q.isLoading) return <Skeleton className="h-64 w-full" />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  return (
    <div>
      <PageHeader title={t('materials.grn.title', { no: q.data.poNo })} description={t('materials.grn.text', { vendor: q.data.vendor.name })} />
      <MaterialsTabs />
      <GrnForm po={q.data} />
    </div>
  );
}

function GrnForm({ po }: { po: PurchaseOrder }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const open = po.lines.filter((l) => l.qty - l.receivedQty > 0);
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<GrnValues, unknown, z.output<typeof grnSchema>>({
    resolver: zodResolver(grnSchema),
    defaultValues: {
      invoiceNo: '',
      invoiceDate: today(),
      irn: '',
      lines: open.map((l) => {
        const left = String(l.qty - l.receivedQty);
        return {
          poLineId: l.id,
          balance: l.qty - l.receivedQty,
          tracking: l.item.tracking,
          received: left,
          accepted: left,
          rejectReason: '',
          batchNo: '',
          expiry: '',
          mfgDate: '',
          serials: '',
          acceptShort: false,
        };
      }),
    },
  });
  const { errors, isSubmitting } = form.formState;
  const watched = useWatch({ control: form.control, name: 'lines' });
  const err = (k: number, f: 'received' | 'accepted' | 'rejectReason' | 'batchNo' | 'expiry' | 'serials') => errors.lines?.[k]?.[f];
  const onSubmit = form.handleSubmit(async (v) => {
    setFormError(null);
    try {
      const res = await createPoGrn({
        poId: po.id,
        invoiceNo: v.invoiceNo,
        invoiceDate: v.invoiceDate,
        ...(v.irn ? { irn: v.irn } : {}),
        lines: v.lines
          .filter((l) => Number(l.received) > 0)
          .map((l) => ({
            poLineId: l.poLineId,
            receivedQty: Number(l.received),
            acceptedQty: Number(l.accepted),
            ...(l.rejectReason && Number(l.accepted) < Number(l.received) ? { rejectReason: l.rejectReason as (typeof REJECT_REASONS)[number] } : {}),
            ...(l.batchNo ? { batchNo: l.batchNo } : {}),
            ...(l.expiry ? { expiry: l.expiry } : {}),
            ...(l.mfgDate ? { mfgDate: l.mfgDate } : {}),
            ...(l.tracking === 'SERIAL' ? { serials: splitSerials(l.serials) } : {}),
            acceptShortShelfLife: l.acceptShort,
          })),
      });
      toast.success(t('materials.grn.saved', { no: res.grn.grnNo }));
      await invalidateMaterials(queryClient);
      void navigate(`/procurement/pos/${po.id}`);
    } catch (error) {
      setFormError(applyApiError(form, error, { fields: { invoiceNo: true } }));
    }
  });
  if (open.length === 0) return <p className="text-sm text-muted-foreground">{t('materials.grn.nothing')}</p>;
  return (
    <form onSubmit={(e) => void onSubmit(e)} noValidate className="max-w-5xl space-y-4">
      {formError && (
        <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          {formError}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <FormField id="grn-inv" label={t('materials.grn.challan')} error={errors.invoiceNo}>
          <Input id="grn-inv" className="h-11" autoFocus {...form.register('invoiceNo')} />
        </FormField>
        <FormField id="grn-date" label={t('materials.grn.challanDate')} error={errors.invoiceDate}>
          <Input id="grn-date" type="date" className="h-11" {...form.register('invoiceDate')} />
        </FormField>
        <FormField id="grn-irn" label={t('materials.grn.irn')}>
          <Input id="grn-irn" className="h-11" {...form.register('irn')} />
        </FormField>
      </div>
      {errors.lines?.message && (
        <p role="alert" className="text-sm text-destructive">
          {t(errors.lines.message)}
        </p>
      )}
      {open.map((l, k) => {
        const w = watched[k]!;
        const short = Number(w.accepted) < Number(w.received);
        return (
          <fieldset key={l.id} className="rounded-md border p-3">
            <legend className="px-1 text-sm font-medium">
              {l.item.name} · {t('materials.grn.due', { qty: l.qty - l.receivedQty, unit: l.item.unit })}
            </legend>
            <div className="grid gap-3 sm:grid-cols-4">
              <FormField id={`g-rec-${k}`} label={t('materials.grn.received')} error={err(k, 'received')}>
                <Input id={`g-rec-${k}`} className="h-11" inputMode="numeric" {...form.register(`lines.${k}.received`)} />
              </FormField>
              <FormField id={`g-acc-${k}`} label={t('materials.grn.accepted')} error={err(k, 'accepted')}>
                <Input id={`g-acc-${k}`} className="h-11" inputMode="numeric" {...form.register(`lines.${k}.accepted`)} />
              </FormField>
              {short && (
                <FormField id={`g-rej-${k}`} label={t('materials.grn.rejectReason')} error={err(k, 'rejectReason')}>
                  <NativeSelect id={`g-rej-${k}`} value={w.rejectReason} onChange={(v) => form.setValue(`lines.${k}.rejectReason`, v, { shouldValidate: true })}>
                    <option value="">—</option>
                    {REJECT_REASONS.map((r) => (
                      <option key={r} value={r}>
                        {t(`materials.reject.${r}`)}
                      </option>
                    ))}
                  </NativeSelect>
                </FormField>
              )}
            </div>
            {l.item.tracking !== 'NONE' && l.item.tracking !== 'SERIAL' && (
              <div className="mt-3 grid gap-3 sm:grid-cols-4">
                <FormField id={`g-batch-${k}`} label={t('materials.grn.batch')} error={err(k, 'batchNo')}>
                  <Input id={`g-batch-${k}`} className="h-11" {...form.register(`lines.${k}.batchNo`)} />
                </FormField>
                <FormField id={`g-mfg-${k}`} label={t('materials.grn.mfg')}>
                  <Input id={`g-mfg-${k}`} type="date" className="h-11" {...form.register(`lines.${k}.mfgDate`)} />
                </FormField>
                {l.item.tracking === 'BATCH_EXPIRY' && (
                  <FormField id={`g-exp-${k}`} label={t('materials.grn.expiry')} error={err(k, 'expiry')}>
                    <Input id={`g-exp-${k}`} type="date" className="h-11" {...form.register(`lines.${k}.expiry`)} />
                  </FormField>
                )}
                {l.item.tracking === 'BATCH_EXPIRY' && (
                  <label className="flex min-h-11 items-center gap-2 self-end text-sm">
                    <input type="checkbox" className="size-4" {...form.register(`lines.${k}.acceptShort`)} />
                    {t('materials.grn.acceptShort')}
                  </label>
                )}
              </div>
            )}
            {l.item.tracking === 'SERIAL' && (
              <div className="mt-3">
                <FormField id={`g-ser-${k}`} label={t('materials.grn.serials')} error={err(k, 'serials')} hint={t('materials.grn.serialsHint')}>
                  <textarea id={`g-ser-${k}`} rows={2} className="w-full rounded-md border px-3 py-2 text-sm" {...form.register(`lines.${k}.serials`)} />
                </FormField>
              </div>
            )}
          </fieldset>
        );
      })}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" className="min-h-11" onClick={() => void navigate(-1)}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" className="min-h-11" disabled={isSubmitting}>
          {isSubmitting ? t('common.saving') : t('materials.grn.save')}
        </Button>
      </div>
    </form>
  );
}
