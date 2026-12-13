import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import {
  getGetCurrentBillingShiftQueryKey,
  useCloseBillingShift,
  useOpenBillingShift,
} from '@/api/generated/billing/billing';
import type { BillingShift } from '@/api/generated/model';
import { problemOf } from '@/api/problem';
import { Money } from '@/components/hms/Money';
import { RupeeInput } from '@/components/hms/RupeeInput';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { FormField } from '@/features/admin/masters/fields';
import { applyApiError } from '@/lib/form-errors';
import { formatPaise } from '@/lib/format';
import { parseRupees } from '@/lib/rupees';
import { DENOMINATIONS, denominationTotal, noteKey, PAYMENT_MODES } from './utils';

const rupees = z
  .string()
  .trim()
  .refine((s) => s === '' || parseRupees(s) !== null, 'billing.pay.errors.amount');
const paise = (s: string) => (s.trim() === '' ? 0 : (parseRupees(s) ?? 0));

/** Opening cash in the drawer; the shift starts at once. */
export function OpenShiftForm({ onOpened }: { onOpened?: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const open = useOpenBillingShift();
  const form = useForm<{ openingCash: string }>({
    resolver: zodResolver(z.object({ openingCash: rupees })),
    defaultValues: { openingCash: '' },
  });
  const [formError, setFormError] = useState<string | null>(null);
  const submit = form.handleSubmit(async (v) => {
    setFormError(null);
    try {
      await open.mutateAsync({ data: { openingCash: paise(v.openingCash) } });
      await queryClient.invalidateQueries({ queryKey: getGetCurrentBillingShiftQueryKey() });
      onOpened?.();
    } catch (error) {
      if (problemOf(error)?.code === 'SHIFT_ALREADY_OPEN') {
        await queryClient.invalidateQueries({ queryKey: getGetCurrentBillingShiftQueryKey() });
        onOpened?.();
        return;
      }
      setFormError(applyApiError(form, error, { fields: { openingCash: true } }));
    }
  });
  return (
    <form
      aria-label={t('billing.shift.open')}
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="w-48">
        <FormField
          id="opening-cash"
          label={t('billing.shift.openingCash')}
          error={form.formState.errors.openingCash}
        >
          <RupeeInput id="opening-cash" autoFocus placeholder="0" {...form.register('openingCash')} />
        </FormField>
      </div>
      <Button type="submit" className="min-h-11" disabled={form.formState.isSubmitting}>
        {form.formState.isSubmitting ? t('common.saving') : t('billing.shift.open')}
      </Button>
      {formError && (
        <p role="alert" className="w-full text-sm text-destructive">
          {formError}
        </p>
      )}
    </form>
  );
}

const CloseSchema = z.object({
  notes: z.record(z.string(), z.string()),
  UPI: rupees,
  CARD: rupees,
  CHEQUE: rupees,
  reason: z.string().trim().max(500),
});
type CloseValues = z.infer<typeof CloseSchema>;

/**
 * Close the shift (spec W7): count the cash by notes and coins (the helper adds it up), enter the settled UPI /
 * card / cheque totals, see the difference against what the system expects per mode. A difference needs a reason;
 * the shift then waits for approval by someone else.
 */
export function CloseShiftForm({
  shift,
  onClosed,
}: {
  shift: BillingShift;
  onClosed: (s: BillingShift) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const close = useCloseBillingShift();
  const form = useForm<CloseValues>({
    resolver: zodResolver(CloseSchema),
    defaultValues: { notes: {}, UPI: '', CARD: '', CHEQUE: '', reason: '' },
  });
  const watched = useWatch({ control: form.control });
  const counted = {
    CASH: denominationTotal(watched.notes ?? {}),
    UPI: paise(watched.UPI ?? ''),
    CARD: paise(watched.CARD ?? ''),
    CHEQUE: paise(watched.CHEQUE ?? ''),
  };
  // A preview only; the API computes the difference that is stored.
  const difference = PAYMENT_MODES.reduce((sum, m) => sum + counted[m] - shift.expected[m], 0);
  const [formError, setFormError] = useState<string | null>(null);
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async (v) => {
    setFormError(null);
    if (difference !== 0 && v.reason.trim().length < 5) {
      form.setError('reason', { message: 'billing.shift.reasonNeeded' }, { shouldFocus: true });
      return;
    }
    try {
      const closed = await close.mutateAsync({
        data: { counted, ...(difference !== 0 ? { reason: v.reason.trim() } : {}) },
      });
      onClosed(closed);
    } catch (error) {
      if (problemOf(error)?.code === 'DIFFERENCE_REASON_REQUIRED') {
        form.setError('reason', { message: 'billing.shift.reasonNeeded' }, { shouldFocus: true });
        return;
      }
      setFormError(applyApiError(form, error));
    }
  });

  return (
    <form
      aria-label={t('billing.shift.close')}
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <fieldset className="space-y-2">
        <legend className="font-medium">{t('billing.shift.cashCount')}</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {DENOMINATIONS.map((d) => (
            <label key={d} className="flex items-center gap-2">
              <span className="w-16 text-right tabular-nums">{formatPaise(d).replace('.00', '')}</span>
              <span aria-hidden>×</span>
              <Input
                type="number"
                min={0}
                inputMode="numeric"
                className="h-11 w-24"
                aria-label={t('billing.shift.countOf', { note: formatPaise(d).replace('.00', '') })}
                {...form.register(`notes.${noteKey(d)}`)}
              />
            </label>
          ))}
        </div>
        <p className="text-sm">
          {t('billing.shift.cashCounted')}: <Money paise={counted.CASH} className="font-semibold" />
        </p>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-3">
        {(['UPI', 'CARD', 'CHEQUE'] as const).map((m) => (
          <FormField
            key={m}
            id={`${id}-${m}`}
            label={t('billing.shift.settled', { mode: t(`billing.mode.${m}`) })}
            error={errors[m]}
          >
            <RupeeInput id={`${id}-${m}`} placeholder="0" {...form.register(m)} />
          </FormField>
        ))}
      </div>
      <ShiftModeTable expected={shift.expected} counted={counted} />
      <p className="font-medium" data-testid="shift-difference">
        {t('billing.shift.difference')}:{' '}
        <Money paise={difference} className={difference ? 'text-destructive' : undefined} />
      </p>
      {difference !== 0 && (
        <FormField id={`${id}-reason`} label={t('billing.shift.reason')} error={errors.reason}>
          <Textarea id={`${id}-reason`} aria-invalid={!!errors.reason} {...form.register('reason')} />
        </FormField>
      )}
      {formError && (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      )}
      <Button type="submit" className="min-h-11" disabled={isSubmitting}>
        {isSubmitting ? t('common.saving') : t('billing.shift.close')}
      </Button>
    </form>
  );
}

/** Expected (system) against counted, per mode. */
export function ShiftModeTable({
  expected,
  counted,
}: {
  expected: Record<(typeof PAYMENT_MODES)[number], number>;
  counted?: Record<(typeof PAYMENT_MODES)[number], number> | null;
}) {
  const { t } = useTranslation();
  return (
    <table className="w-full text-sm" aria-label={t('billing.shift.byMode')}>
      <thead>
        <tr className="text-left text-muted-foreground">
          <th className="py-1 font-normal">{t('billing.pay.mode')}</th>
          <th className="py-1 text-right font-normal">{t('billing.shift.expected')}</th>
          {counted && <th className="py-1 text-right font-normal">{t('billing.shift.counted')}</th>}
        </tr>
      </thead>
      <tbody>
        {PAYMENT_MODES.map((m) => (
          <tr key={m} className="border-t">
            <td className="py-1">{t(`billing.mode.${m}`)}</td>
            <td className="py-1 text-right">
              <Money paise={expected[m]} />
            </td>
            {counted && (
              <td className="py-1 text-right">
                <Money paise={counted[m]} />
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
