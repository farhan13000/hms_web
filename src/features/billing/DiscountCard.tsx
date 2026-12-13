import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { z } from 'zod';
import { useApplyBillingDiscount } from '@/api/generated/billing/billing';
import type { BillingInvoice } from '@/api/generated/model';
import { problemOf } from '@/api/problem';
import { ConfirmDialog } from '@/components/hms/ConfirmDialog';
import { RupeeInput } from '@/components/hms/RupeeInput';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FormField } from '@/features/admin/masters/fields';
import { NativeSelect } from '@/features/patients/fields';
import { applyApiError } from '@/lib/form-errors';
import { paiseToInput, parseRupees } from '@/lib/rupees';
import { bpText, DISCOUNT_REASONS } from './utils';

const amount = z
  .string()
  .trim()
  .refine((s) => s === '' || parseRupees(s) !== null, 'billing.pay.errors.amount');
const Schema = z.object({
  bill: amount,
  lines: z.array(z.object({ lineId: z.string(), amount })),
  reason: z.enum(DISCOUNT_REASONS),
  note: z.string().trim().max(500),
});
type Values = z.infer<typeof Schema>;
type Body = {
  amount: number;
  lines: { lineId: string; amount: number }[];
  reason: Values['reason'];
  note?: string;
};

const paise = (s: string) => (s.trim() === '' ? 0 : (parseRupees(s) ?? 0));

/** What the bill has now: each line's own discount, and the bill share (the rest of each line's discount). */
function current(invoice: BillingInvoice): Values {
  const billShare = invoice.lines.reduce((sum, l) => sum + l.discount - l.lineDiscount, 0);
  return {
    bill: billShare ? paiseToInput(billShare) : '',
    lines: invoice.lines.map((l) => ({
      lineId: l.id,
      amount: l.lineDiscount ? paiseToInput(l.lineDiscount) : '',
    })),
    reason: invoice.discount?.reason ?? 'HARDSHIP',
    note: invoice.discount?.note ?? '',
  };
}

/**
 * Line and bill discounts (spec W6), sent together. Within the user's limit the API applies them at once; above it
 * answers 403 APPROVAL_LIMIT with the percentages, and the user can send the same discount for approval (202).
 * Render with key={…} so it starts again from the bill after every change.
 */
export function DiscountCard({ invoice, onSaved }: { invoice: BillingInvoice; onSaved: () => void }) {
  const { t } = useTranslation();
  const form = useForm<Values>({ resolver: zodResolver(Schema), defaultValues: current(invoice) });
  const apply = useApplyBillingDiscount();
  const [formError, setFormError] = useState<string | null>(null);
  const [overLimit, setOverLimit] = useState<{ body: Body; bp: number; limit: number } | null>(null);
  const { errors, isSubmitting } = form.formState;

  const send = async (body: Body, requestApproval: boolean) => {
    setFormError(null);
    try {
      await apply.mutateAsync({ id: invoice.id, data: { ...body, requestApproval } });
      toast.success(requestApproval ? t('billing.discount.sent') : t('billing.discount.applied'));
      setOverLimit(null);
      onSaved();
    } catch (error) {
      const p = problemOf(error);
      if (p?.code === 'APPROVAL_LIMIT' && !requestApproval) {
        const extra = p as unknown as { basisPoints?: number; limitBasisPoints?: number };
        setOverLimit({ body, bp: extra.basisPoints ?? 0, limit: extra.limitBasisPoints ?? 0 });
        return;
      }
      setOverLimit(null);
      // 422 DISCOUNT_EXCEEDS_LINE / _TOTAL / LINE_NOT_FOUND point at the field in errors[]
      const fields = (p?.errors ?? []).map((e) => e.path.replace(/^body\./, ''));
      const line = fields.find((f) => /^lines\.\d+\.amount$/.test(f));
      if (p?.code === 'DISCOUNT_EXCEEDS_LINE' && line) {
        const index = Number(line.split('.')[1]);
        const sent = body.lines[index];
        const formIndex = form.getValues('lines').findIndex((l) => l.lineId === sent?.lineId);
        form.setError(`lines.${formIndex}.amount`, { message: 'billing.discount.errors.moreThanLine' });
      } else if (p?.code === 'DISCOUNT_EXCEEDS_TOTAL') {
        form.setError('bill', { message: 'billing.discount.errors.moreThanBill' });
      } else {
        setFormError(applyApiError(form, error));
      }
    }
  };

  const submit = form.handleSubmit((v) =>
    send(
      {
        amount: paise(v.bill),
        lines: v.lines
          .map((l) => ({ lineId: l.lineId, amount: paise(l.amount) }))
          .filter((l) => l.amount > 0),
        reason: v.reason,
        ...(v.note ? { note: v.note } : {}),
      },
      false,
    ),
  );

  return (
    <form
      aria-label={t('billing.discount.title')}
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="space-y-2">
        {invoice.lines.map((l, i) => (
          <FormField
            key={l.id}
            id={`disc-line-${i}`}
            label={t('billing.discount.onLine', { name: l.description })}
            error={errors.lines?.[i]?.amount}
          >
            <RupeeInput
              id={`disc-line-${i}`}
              placeholder="0"
              aria-invalid={!!errors.lines?.[i]?.amount}
              {...form.register(`lines.${i}.amount`)}
            />
          </FormField>
        ))}
      </div>
      <FormField
        id="disc-bill"
        label={t('billing.discount.onBill')}
        error={errors.bill}
        hint={t('billing.discount.billHint')}
      >
        <RupeeInput id="disc-bill" placeholder="0" aria-invalid={!!errors.bill} {...form.register('bill')} />
      </FormField>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id="disc-reason" label={t('billing.discount.reason')}>
          <NativeSelect
            id="disc-reason"
            options={DISCOUNT_REASONS.map((r) => [r, t(`billing.discount.reasons.${r}`)])}
            {...form.register('reason')}
          />
        </FormField>
        <FormField id="disc-note" label={t('billing.discount.note')} error={errors.note}>
          <Input id="disc-note" className="h-11" autoComplete="off" {...form.register('note')} />
        </FormField>
      </div>
      {formError && (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      )}
      <Button type="submit" variant="outline" className="min-h-11" disabled={isSubmitting}>
        {isSubmitting ? t('common.saving') : t('billing.discount.apply')}
      </Button>
      <ConfirmDialog
        open={!!overLimit}
        onOpenChange={(open) => !open && setOverLimit(null)}
        title={t('billing.discount.overTitle')}
        description={
          overLimit &&
          t('billing.discount.overText', { asked: bpText(overLimit.bp), limit: bpText(overLimit.limit) })
        }
        confirmLabel={t('billing.discount.sendForApproval')}
        pending={apply.isPending}
        onConfirm={() => overLimit && void send(overLimit.body, true)}
      />
    </form>
  );
}
