import { zodResolver } from '@hookform/resolvers/zod';
import { Plus, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { useCollectBillingPayment } from '@/api/generated/billing/billing';
import type { BillingPayment } from '@/api/generated/model';
import { problemOf } from '@/api/problem';
import { Money } from '@/components/hms/Money';
import { RupeeInput } from '@/components/hms/RupeeInput';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FormField } from '@/features/admin/masters/fields';
import { NativeSelect } from '@/features/patients/fields';
import { applyApiError } from '@/lib/form-errors';
import { paiseToInput, parseRupees } from '@/lib/rupees';
import { newKey, PAYMENT_MODES, type PaymentMode } from './utils';

const Row = z
  .object({
    /** Idempotency-Key of this row: kept until the payment is saved, so a retry can never pay twice. */
    key: z.string(),
    mode: z.enum(PAYMENT_MODES),
    amount: z.string(),
    reference: z.string().trim(),
  })
  .superRefine((r, ctx) => {
    const paise = parseRupees(r.amount);
    if (paise === null || paise <= 0) {
      ctx.addIssue({ code: 'custom', path: ['amount'], message: 'billing.pay.errors.amount' });
    }
    if (r.mode === 'CARD' && !/^\d{4}$/.test(r.reference)) {
      ctx.addIssue({ code: 'custom', path: ['reference'], message: 'billing.pay.errors.last4' });
    }
    if ((r.mode === 'UPI' || r.mode === 'CHEQUE') && r.reference.length < 4) {
      ctx.addIssue({ code: 'custom', path: ['reference'], message: 'billing.pay.errors.reference' });
    }
  });

const schemaFor = (due: number) =>
  z.object({ rows: z.array(Row).min(1) }).superRefine((v, ctx) => {
    const total = v.rows.reduce((sum, r) => sum + (parseRupees(r.amount) ?? 0), 0);
    if (total > due) {
      ctx.addIssue({
        code: 'custom',
        path: ['rows', v.rows.length - 1, 'amount'],
        message: 'billing.pay.errors.moreThanDue',
      });
    }
  });
type Values = { rows: z.infer<typeof Row>[] };

const emptyRow = (mode: PaymentMode, amount: number) => ({
  key: newKey(),
  mode,
  amount: amount > 0 ? paiseToInput(amount) : '',
  reference: '',
});

/**
 * Take payment for a final bill (spec W1 note 4). One row per mode: a split payment is several rows, saved one after
 * another, each a payment with its own receipt. Every row carries its own Idempotency-Key made when the row appears;
 * a double click, a retry after a network error or a second tab all send the same key, so the API saves one payment.
 */
export function PaymentForm({
  invoiceId,
  due,
  onPaid,
}: {
  invoiceId: string;
  due: number;
  onPaid: (payments: BillingPayment[]) => void;
}) {
  const { t } = useTranslation();
  const form = useForm<Values>({
    resolver: zodResolver(schemaFor(due)),
    defaultValues: { rows: [emptyRow('CASH', due)] },
  });
  const rows = useFieldArray({ control: form.control, name: 'rows' });
  const watched = useWatch({ control: form.control, name: 'rows' });
  const collect = useCollectBillingPayment();
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState<BillingPayment[]>([]);
  const busy = useRef(false); // a second Enter before React re-renders the disabled button

  const entered = watched.reduce((sum, r) => sum + (parseRupees(r.amount) ?? 0), 0);
  const left = due - entered;
  const { errors, isSubmitting } = form.formState;

  const save = async (values: Values) => {
    setFormError(null);
    const done: BillingPayment[] = [...saved];
    try {
      // Rows are saved in order and each saved row leaves the form (it is always row 0 by then), so after an error
      // only the unsaved rows remain, still with their keys: pressing Collect again retries exactly those.
      for (const row of values.rows) {
        const payment = await collect.mutateAsync({
          headers: { 'Idempotency-Key': row.key },
          data: {
            invoiceId,
            mode: row.mode,
            amount: parseRupees(row.amount)!,
            ...(row.mode === 'CASH' ? {} : { reference: row.reference }),
          },
        });
        done.push(payment);
        setSaved([...done]);
        rows.remove(0);
      }
      onPaid(done);
    } catch (error) {
      const code = problemOf(error)?.code;
      const message =
        code === 'CASH_LIMIT_269ST'
          ? t('billing.pay.errors.cashLimit')
          : code === 'PAYMENT_EXCEEDS_DUE'
            ? t('billing.pay.errors.moreThanDue')
            : code === 'SHIFT_NOT_OPEN'
              ? t('billing.shift.notOpen')
              : applyApiError(form, error);
      setFormError(message);
      if (done.length) onPaid(done); // the bill changed: the parent reloads it
    }
  };

  return (
    <form
      aria-label={t('billing.pay.title')}
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (busy.current) return;
        busy.current = true;
        void form
          .handleSubmit(save)()
          .finally(() => {
            busy.current = false;
          });
      }}
    >
      {rows.fields.map((field, i) => {
        const mode = watched[i]?.mode ?? 'CASH';
        const rowErrors = errors.rows?.[i];
        return (
          <fieldset
            key={field.id}
            className="grid gap-3 rounded-md border p-3 sm:grid-cols-[9rem_1fr_1fr_auto]"
            aria-label={t('billing.pay.row', { n: i + 1 })}
          >
            <FormField id={`pay-mode-${i}`} label={t('billing.pay.mode')}>
              <NativeSelect
                id={`pay-mode-${i}`}
                options={PAYMENT_MODES.map((m) => [m, t(`billing.mode.${m}`)])}
                {...form.register(`rows.${i}.mode`)}
              />
            </FormField>
            <FormField id={`pay-amount-${i}`} label={t('billing.pay.amount')} error={rowErrors?.amount}>
              <RupeeInput
                id={`pay-amount-${i}`}
                autoFocus={i === 0}
                aria-invalid={!!rowErrors?.amount}
                {...form.register(`rows.${i}.amount`)}
              />
            </FormField>
            {mode === 'CASH' ? (
              <div />
            ) : (
              <FormField
                id={`pay-ref-${i}`}
                label={mode === 'CARD' ? t('billing.pay.last4') : t('billing.pay.reference')}
                error={rowErrors?.reference}
              >
                <Input
                  id={`pay-ref-${i}`}
                  className="h-11"
                  autoComplete="off"
                  inputMode={mode === 'CARD' ? 'numeric' : 'text'}
                  maxLength={mode === 'CARD' ? 4 : 100}
                  aria-invalid={!!rowErrors?.reference}
                  {...form.register(`rows.${i}.reference`)}
                />
              </FormField>
            )}
            {rows.fields.length > 1 && (
              <Button
                type="button"
                variant="ghost"
                className="min-h-11 self-end"
                aria-label={t('billing.pay.removeRow', { n: i + 1 })}
                disabled={isSubmitting}
                onClick={() => rows.remove(i)}
              >
                <Trash2 aria-hidden />
              </Button>
            )}
          </fieldset>
        );
      })}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          disabled={isSubmitting || left <= 0}
          onClick={() => rows.append(emptyRow('UPI', left))}
        >
          <Plus aria-hidden />
          {t('billing.pay.split')}
        </Button>
        <p className="text-sm" data-testid="pay-left">
          {t('billing.pay.left')}: <Money paise={left} className="font-semibold" />
        </p>
      </div>
      {formError && (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      )}
      <Button type="submit" className="min-h-12 w-full text-base" disabled={isSubmitting}>
        {isSubmitting ? (
          t('common.saving')
        ) : (
          <>
            {t('billing.pay.collect')} <Money paise={entered} />
          </>
        )}
      </Button>
    </form>
  );
}
