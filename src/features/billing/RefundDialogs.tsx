import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { z } from 'zod';
import {
  useDecideBillingRefund,
  usePayBillingRefund,
  useRequestBillingRefund,
} from '@/api/generated/billing/billing';
import type { BillingPayment, BillingRefund } from '@/api/generated/model';
import { problemOf } from '@/api/problem';
import { Money } from '@/components/hms/Money';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { RupeeInput } from '@/components/hms/RupeeInput';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { FormField } from '@/features/admin/masters/fields';
import { applyApiError } from '@/lib/form-errors';
import { paiseToInput, parseRupees } from '@/lib/rupees';
import { newKey } from './utils';

const sameUser = (t: (k: string) => string, error: unknown) =>
  problemOf(error)?.code === 'SAME_USER' ? t('billing.refund.sameUser') : null;

/** Ask for a refund on one payment (never more than it can still give back). Another user decides. */
export function RequestRefundDialog({
  payment,
  open,
  onOpenChange,
  onDone,
}: {
  payment: BillingPayment;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const request = useRequestBillingRefund();
  const [key, setKey] = useState(newKey);
  const schema = z.object({
    amount: z
      .string()
      .refine((s) => (parseRupees(s) ?? 0) > 0, 'billing.pay.errors.amount')
      .refine((s) => (parseRupees(s) ?? 0) <= payment.refundable, 'billing.refund.errors.moreThanPaid'),
    reason: z.string().trim().min(5, 'billing.refund.errors.reason'),
  });
  type V = z.infer<typeof schema>;
  const form = useForm<V>({
    resolver: zodResolver(schema),
    defaultValues: { amount: paiseToInput(payment.refundable), reason: '' },
  });
  const [formError, setFormError] = useState<string | null>(null);
  const { errors, isSubmitting } = form.formState;
  const close = (next: boolean) => {
    if (isSubmitting) return;
    if (!next) {
      form.reset();
      setFormError(null);
    }
    onOpenChange(next);
  };
  const submit = form.handleSubmit(async (v) => {
    setFormError(null);
    try {
      await request.mutateAsync({
        headers: { 'Idempotency-Key': key },
        data: { paymentId: payment.id, amount: parseRupees(v.amount)!, reason: v.reason },
      });
      toast.success(t('billing.refund.requested'));
      setKey(newKey());
      close(false);
      onDone();
    } catch (error) {
      setFormError(
        applyApiError(form, error, {
          codes: { REFUND_EXCEEDS_PAID: ['amount', 'billing.refund.errors.moreThanPaid'] },
          fields: { amount: true, reason: true },
        }),
      );
    }
  });
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('billing.refund.ask', { no: payment.receiptNo })}</DialogTitle>
            <DialogDescription>
              {t('billing.refund.refundable')}: <Money paise={payment.refundable} /> ·{' '}
              {t(`billing.mode.${payment.mode}`)}
            </DialogDescription>
          </DialogHeader>
          <FormField id="refund-amount" label={t('billing.pay.amount')} error={errors.amount}>
            <RupeeInput
              id="refund-amount"
              autoFocus
              aria-invalid={!!errors.amount}
              {...form.register('amount')}
            />
          </FormField>
          <FormField id="refund-reason" label={t('reason.label')} error={errors.reason}>
            <Textarea id="refund-reason" aria-invalid={!!errors.reason} {...form.register('reason')} />
          </FormField>
          {formError && (
            <p role="alert" className="text-sm text-destructive">
              {formError}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              disabled={isSubmitting}
              onClick={() => close(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="min-h-11" disabled={isSubmitting}>
              {isSubmitting ? t('common.saving') : t('billing.refund.send')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Approve / reject / pay out a refund, by what the user may do and the refund's status. */
export function RefundActions({
  refund,
  canDecide,
  canPay,
  onDone,
}: {
  refund: BillingRefund;
  canDecide: boolean;
  canPay: boolean;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const decide = useDecideBillingRefund();
  const [rejecting, setRejecting] = useState(false);
  const [paying, setPaying] = useState(false);

  const run = async (approve: boolean, note?: string) => {
    try {
      await decide.mutateAsync({ id: refund.id, data: { approve, ...(note ? { note } : {}) } });
      toast.success(approve ? t('billing.refund.approved') : t('billing.refund.rejected'));
      setRejecting(false);
      onDone();
    } catch (error) {
      toast.error(sameUser(t, error) ?? applyApiError({ setError: () => undefined }, error));
    }
  };

  return (
    <div className="flex flex-wrap gap-2">
      {canDecide && refund.status === 'REQUESTED' && (
        <>
          <Button size="sm" className="min-h-10" disabled={decide.isPending} onClick={() => void run(true)}>
            {t('billing.approve')}
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="min-h-10"
            disabled={decide.isPending}
            onClick={() => setRejecting(true)}
          >
            {t('billing.reject')}
          </Button>
          <ReasonDialog
            open={rejecting}
            onOpenChange={setRejecting}
            title={t('billing.refund.rejectTitle')}
            confirmLabel={t('billing.reject')}
            pending={decide.isPending}
            onConfirm={(note) => void run(false, note)}
          />
        </>
      )}
      {canPay && refund.status === 'APPROVED' && (
        <>
          <Button size="sm" className="min-h-10" onClick={() => setPaying(true)}>
            {t('billing.refund.payOut')}
          </Button>
          <PayRefundDialog refund={refund} open={paying} onOpenChange={setPaying} onDone={onDone} />
        </>
      )}
    </div>
  );
}

/** Pay an approved refund out of the open shift; non-cash needs the transfer reference. */
function PayRefundDialog({
  refund,
  open,
  onOpenChange,
  onDone,
}: {
  refund: BillingRefund;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const pay = usePayBillingRefund();
  const [key] = useState(newKey);
  const cash = refund.mode === 'CASH';
  const schema = z.object({
    reference: cash ? z.string() : z.string().trim().min(4, 'billing.pay.errors.reference'),
  });
  const form = useForm<{ reference: string }>({
    resolver: zodResolver(schema),
    defaultValues: { reference: '' },
  });
  const [formError, setFormError] = useState<string | null>(null);
  const { errors, isSubmitting } = form.formState;
  const submit = form.handleSubmit(async (v) => {
    setFormError(null);
    try {
      await pay.mutateAsync({
        id: refund.id,
        headers: { 'Idempotency-Key': key },
        data: cash ? {} : { reference: v.reference },
      });
      toast.success(t('billing.refund.paid'));
      onOpenChange(false);
      onDone();
    } catch (error) {
      const code = problemOf(error)?.code;
      setFormError(code === 'SHIFT_NOT_OPEN' ? t('billing.shift.notOpen') : applyApiError(form, error));
    }
  });
  return (
    <Dialog open={open} onOpenChange={(next) => !isSubmitting && onOpenChange(next)}>
      <DialogContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('billing.refund.payOut')}</DialogTitle>
            <DialogDescription>
              <Money paise={refund.amount} /> · {t(`billing.mode.${refund.mode}`)}
            </DialogDescription>
          </DialogHeader>
          {!cash && (
            <FormField id="refund-ref" label={t('billing.pay.reference')} error={errors.reference}>
              <Input
                id="refund-ref"
                className="h-11"
                autoFocus
                autoComplete="off"
                {...form.register('reference')}
              />
            </FormField>
          )}
          {formError && (
            <p role="alert" className="text-sm text-destructive">
              {formError}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              disabled={isSubmitting}
              onClick={() => onOpenChange(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="min-h-11" autoFocus={cash} disabled={isSubmitting}>
              {isSubmitting ? t('common.saving') : t('billing.refund.payOut')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
