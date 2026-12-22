// The forms of the patient account (W13): deposit, manual charge, package, company, deposit refund, finalise.
// Each form: React Hook Form + Zod, the submit button disabled while saving, API error codes shown on the field.
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { z } from 'zod';
import {
  useAddBillingIpCharge,
  useCollectBillingDeposit,
  useFinaliseBillingIpAccount,
  useListBillingCorporates,
  useListBillingPackages,
  useRequestBillingDepositRefund,
  useSetBillingIpPackage,
  useSetBillingIpPayer,
} from '@/api/generated/billing-ip/billing-ip';
import type { BillingIpAccount, BillingPayment, ServiceOption } from '@/api/generated/model';
import { Money } from '@/components/hms/Money';
import { RupeeInput } from '@/components/hms/RupeeInput';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { FormField } from '@/features/admin/masters/fields';
import { ServicePicker } from '@/features/billing/ServicePicker';
import { PAYMENT_MODES } from '@/features/billing/utils';
import { FormDialog } from '@/features/ip-pharmacy/components';
import { NativeSelect } from '@/features/patients/fields';
import { applyApiError } from '@/lib/form-errors';
import { paiseToInput, parseRupees } from '@/lib/rupees';
import { invalidateBilling, ipBillingErrorText, newKey, pendingItems, problemCode } from './utils';

type DialogProps = { account: BillingIpAccount; open: boolean; onClose: () => void };

// ---- deposit ----------------------------------------------------------------------------------------------------

const DepositSchema = z
  .object({ mode: z.enum(PAYMENT_MODES), amount: z.string(), reference: z.string().trim() })
  .superRefine((v, ctx) => {
    const paise = parseRupees(v.amount);
    if (paise === null || paise <= 0) {
      ctx.addIssue({ code: 'custom', path: ['amount'], message: 'billing.pay.errors.amount' });
    }
    if (v.mode === 'CARD' && !/^\d{4}$/.test(v.reference)) {
      ctx.addIssue({ code: 'custom', path: ['reference'], message: 'billing.pay.errors.last4' });
    }
    if ((v.mode === 'UPI' || v.mode === 'CHEQUE') && v.reference.length < 4) {
      ctx.addIssue({ code: 'custom', path: ['reference'], message: 'billing.pay.errors.reference' });
    }
  });
type DepositValues = z.infer<typeof DepositSchema>;

/**
 * Take a deposit on the account (spec W2 step 4). Needs the cashier's open shift; cash over the 269ST limit is
 * refused. The Idempotency-Key is made when the dialog opens, so a double click or a retry saves one deposit.
 */
export function DepositDialog({
  account,
  open,
  onClose,
  onSaved,
}: DialogProps & { onSaved: (payment: BillingPayment) => void }) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const collect = useCollectBillingDeposit();
  const [key, setKey] = useState(newKey);
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<DepositValues>({
    resolver: zodResolver(DepositSchema),
    defaultValues: { mode: 'CASH', amount: '', reference: '' },
  });
  const mode = useWatch({ control: form.control, name: 'mode' });
  const { errors } = form.formState;

  const save = form.handleSubmit(async (v) => {
    setFormError(null);
    try {
      const payment = await collect.mutateAsync({
        id: account.id,
        headers: { 'Idempotency-Key': key },
        data: {
          mode: v.mode,
          amount: parseRupees(v.amount)!,
          ...(v.mode === 'CASH' ? {} : { reference: v.reference }),
        },
      });
      toast.success(t('ipBilling.deposit.saved', { no: payment.receiptNo }));
      void invalidateBilling(queryClient);
      setKey(newKey());
      form.reset();
      onSaved(payment);
    } catch (error) {
      const code = problemCode(error);
      if (code === 'CASH_LIMIT_269ST') {
        form.setError('amount', { message: 'billing.pay.errors.cashLimit' }, { shouldFocus: true });
      } else if (code === 'SHIFT_NOT_OPEN' || code === 'NO_OPEN_SHIFT') {
        setFormError(t('billing.shift.notOpen'));
      } else {
        setFormError(applyApiError(form, error, { fields: { amount: true, reference: true } }));
      }
    }
  });

  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={t('ipBilling.deposit.title')}
      description={t('ipBilling.deposit.description')}
      submitLabel={t('ipBilling.deposit.save')}
      pending={collect.isPending}
      onSubmit={() => void save()}
    >
      <FormField id={`${id}-mode`} label={t('billing.pay.mode')} error={errors.mode}>
        <NativeSelect
          id={`${id}-mode`}
          {...form.register('mode')}
          options={PAYMENT_MODES.map((m) => [m, t(`billing.mode.${m}`)])}
        />
      </FormField>
      <FormField id={`${id}-amount`} label={t('ipBilling.deposit.amount')} error={errors.amount}>
        <RupeeInput
          id={`${id}-amount`}
          autoFocus
          aria-invalid={!!errors.amount}
          {...form.register('amount')}
        />
      </FormField>
      {mode !== 'CASH' && (
        <FormField
          id={`${id}-ref`}
          label={mode === 'CARD' ? t('billing.pay.last4') : t('billing.pay.reference')}
          error={errors.reference}
        >
          <Input id={`${id}-ref`} className="h-11" {...form.register('reference')} />
        </FormField>
      )}
      {formError && (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      )}
    </FormDialog>
  );
}

// ---- manual charge ----------------------------------------------------------------------------------------------

const ChargeSchema = z.object({
  qty: z
    .string()
    .trim()
    .regex(/^[1-9]\d{0,2}$/, 'ipBilling.charge.errors.qty'),
  note: z.string().trim().max(200),
});
type ChargeValues = z.infer<typeof ChargeSchema>;

/** Add a service from the rate list to the running bill (spec W3 step 5 "add manual charge"). */
export function AddChargeDialog({ account, open, onClose }: DialogProps) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const add = useAddBillingIpCharge();
  const [service, setService] = useState<ServiceOption | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<ChargeValues>({
    resolver: zodResolver(ChargeSchema),
    defaultValues: { qty: '1', note: '' },
  });
  const { errors } = form.formState;

  const close = () => {
    setService(null);
    setFormError(null);
    form.reset();
    onClose();
  };
  const save = form.handleSubmit(async (v) => {
    if (!service) {
      setFormError(t('ipBilling.charge.errors.service'));
      return;
    }
    setFormError(null);
    try {
      await add.mutateAsync({
        id: account.id,
        data: { serviceId: service.id, qty: Number(v.qty), ...(v.note ? { note: v.note } : {}) },
      });
      toast.success(t('ipBilling.charge.saved', { name: service.name }));
      void invalidateBilling(queryClient);
      close();
    } catch (error) {
      setFormError(ipBillingErrorText(t, error));
    }
  });

  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => !next && close()}
      title={t('ipBilling.charge.title')}
      submitLabel={t('ipBilling.charge.save')}
      pending={add.isPending}
      onSubmit={() => void save()}
    >
      {service ? (
        <p className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2">
          <span className="font-medium">{service.name}</span>
          <Money paise={service.rate} />
          <button
            type="button"
            className="min-h-11 text-sm text-billing underline-offset-4 hover:underline"
            onClick={() => setService(null)}
          >
            {t('ipBilling.charge.change')}
          </button>
        </p>
      ) : (
        <ServicePicker onPick={setService} />
      )}
      <FormField id={`${id}-qty`} label={t('ipBilling.charge.qty')} error={errors.qty}>
        <Input id={`${id}-qty`} className="h-11 w-28" inputMode="numeric" {...form.register('qty')} />
      </FormField>
      <FormField id={`${id}-note`} label={t('ipBilling.charge.note')} error={errors.note}>
        <Input id={`${id}-note`} className="h-11" {...form.register('note')} />
      </FormField>
      {formError && (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      )}
    </FormDialog>
  );
}

// ---- package and company ----------------------------------------------------------------------------------------

/**
 * Apply or remove a package / set or remove the company. Either change cancels a draft bill (the API does it), so the
 * desk makes the bill again afterwards.
 */
export function PackageDialog({ account, open, onClose }: DialogProps) {
  const { t } = useTranslation();
  const packages = useListBillingPackages({}, { query: { enabled: open } });
  const set = useSetBillingIpPackage();
  return (
    <ChoiceDialog
      open={open}
      onClose={onClose}
      title={t('ipBilling.package.title')}
      label={t('ipBilling.package.label')}
      noneLabel={t('ipBilling.package.none')}
      current={account.package?.id ?? ''}
      options={(packages.data?.items ?? []).map((p) => [p.id, `${p.name} · ${formatAmount(p.amount)}`])}
      loading={packages.isPending}
      pending={set.isPending}
      hasDraft={account.invoices.some((i) => i.status === 'DRAFT')}
      save={(value) =>
        set.mutateAsync({ id: account.id, data: { packageId: value || null } }).then(() => undefined)
      }
      savedText={t('ipBilling.package.saved')}
    />
  );
}

export function PayerDialog({ account, open, onClose }: DialogProps) {
  const { t } = useTranslation();
  const companies = useListBillingCorporates({}, { query: { enabled: open } });
  const set = useSetBillingIpPayer();
  return (
    <ChoiceDialog
      open={open}
      onClose={onClose}
      title={t('ipBilling.payer.title')}
      label={t('ipBilling.payer.label')}
      noneLabel={t('ipBilling.payer.none')}
      current={account.corporate?.id ?? ''}
      options={(companies.data?.items ?? []).map((c) => [c.id, `${c.name} (${c.code})`])}
      loading={companies.isPending}
      pending={set.isPending}
      hasDraft={account.invoices.some((i) => i.status === 'DRAFT')}
      save={(value) =>
        set.mutateAsync({ id: account.id, data: { corporateId: value || null } }).then(() => undefined)
      }
      savedText={t('ipBilling.payer.saved')}
    />
  );
}

/** "₹12,000" without paise, for option labels (a <select> cannot hold the <Money> element). */
const formatAmount = (paise: number) => `₹${paiseToInput(paise)}`;

function ChoiceDialog({
  open,
  onClose,
  title,
  label,
  noneLabel,
  current,
  options,
  loading,
  pending,
  hasDraft,
  save,
  savedText,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  label: string;
  noneLabel: string;
  current: string;
  options: [string, string][];
  loading: boolean;
  pending: boolean;
  hasDraft: boolean;
  save: (value: string) => Promise<void>;
  savedText: string;
}) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const [value, setValue] = useState(current);
  const [error, setError] = useState<string | null>(null);
  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={title}
      submitLabel={t('common.save')}
      pending={pending}
      onSubmit={() => {
        setError(null);
        save(value).then(
          () => {
            toast.success(savedText);
            void invalidateBilling(queryClient);
            onClose();
          },
          (err: unknown) => setError(ipBillingErrorText(t, err)),
        );
      }}
    >
      <FormField id={`${id}-choice`} label={label}>
        <NativeSelect
          id={`${id}-choice`}
          value={value}
          disabled={loading}
          onChange={(e) => setValue(e.target.value)}
          emptyLabel={noneLabel}
          options={options}
        />
      </FormField>
      {hasDraft && <p className="text-sm text-amber-800">{t('ipBilling.draftWillGo')}</p>}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </FormDialog>
  );
}

// ---- deposit refund ---------------------------------------------------------------------------------------------

const RefundSchema = (max: number) =>
  z
    .object({ amount: z.string(), reason: z.string().trim().min(3, 'ipBilling.errors.reasonMin') })
    .superRefine((v, ctx) => {
      const paise = parseRupees(v.amount);
      if (paise === null || paise <= 0) {
        ctx.addIssue({ code: 'custom', path: ['amount'], message: 'billing.pay.errors.amount' });
      } else if (paise > max) {
        ctx.addIssue({ code: 'custom', path: ['amount'], message: 'ipBilling.refund.errors.tooMuch' });
      }
    });
type RefundValues = { amount: string; reason: string };

/**
 * Ask to refund what is left of the deposits (spec W5 "refund / payable"). The refund then goes through the usual
 * approval (billing.refund.approve) and is paid out by a cashier, like any refund.
 */
export function DepositRefundDialog({ account, open, onClose }: DialogProps) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const request = useRequestBillingDepositRefund();
  const [key, setKey] = useState(newKey);
  const left = account.summary.depositsLeft;
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<RefundValues>({
    resolver: zodResolver(RefundSchema(left)),
    defaultValues: {
      amount: left > 0 ? paiseToInput(left) : '',
      reason: t('ipBilling.refund.defaultReason'),
    },
  });
  const { errors } = form.formState;
  const save = form.handleSubmit(async (v) => {
    setFormError(null);
    try {
      await request.mutateAsync({
        id: account.id,
        headers: { 'Idempotency-Key': key },
        data: { amount: parseRupees(v.amount)!, reason: v.reason },
      });
      toast.success(t('ipBilling.refund.asked'));
      void invalidateBilling(queryClient);
      setKey(newKey());
      onClose();
    } catch (error) {
      if (problemCode(error) === 'REFUND_EXCEEDS_PAID') {
        form.setError('amount', { message: 'ipBilling.refund.errors.tooMuch' }, { shouldFocus: true });
      } else setFormError(ipBillingErrorText(t, error));
    }
  });
  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={t('ipBilling.refund.title')}
      description={
        <>
          {t('ipBilling.refund.left')} <Money paise={left} />
        </>
      }
      submitLabel={t('ipBilling.refund.save')}
      pending={request.isPending}
      onSubmit={() => void save()}
    >
      <FormField id={`${id}-amount`} label={t('ipBilling.refund.amount')} error={errors.amount}>
        <RupeeInput id={`${id}-amount`} autoFocus {...form.register('amount')} />
      </FormField>
      <FormField id={`${id}-reason`} label={t('ipBilling.refund.reason')} error={errors.reason}>
        <Textarea id={`${id}-reason`} {...form.register('reason')} />
      </FormField>
      {formError && (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      )}
    </FormDialog>
  );
}

// ---- finalise ---------------------------------------------------------------------------------------------------

/**
 * Finalise the bill(s): numbers them (IPB/…) and sets the deposits against the patient's bill. When the company's
 * share goes past its credit limit the API answers 422 CREDIT_LIMIT; a user with billing.credit.approve may go on
 * with a reason (kept on the account), others must ask one.
 */
export function FinaliseDialog({
  account,
  open,
  onClose,
  canOverride,
  onPending,
}: DialogProps & { canOverride: boolean; onPending: (items: string[]) => void }) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const finalise = useFinaliseBillingIpAccount();
  const [key, setKey] = useState(newKey);
  const [overLimit, setOverLimit] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const submit = () => {
    if (overLimit && reason.trim().length < 3) {
      setError(t('ipBilling.errors.reasonMin'));
      return;
    }
    setError(null);
    finalise
      .mutateAsync({
        id: account.id,
        headers: { 'Idempotency-Key': key },
        data: overLimit ? { creditOverrideReason: reason.trim() } : {},
      })
      .then(
        (done) => {
          toast.success(
            done.status === 'SETTLED' ? t('ipBilling.finalise.settled') : t('ipBilling.finalise.saved'),
          );
          void invalidateBilling(queryClient);
          onClose();
        },
        (err: unknown) => {
          const code = problemCode(err);
          // a refused attempt saved nothing: the next one is a new request with its own key
          setKey(newKey());
          if (code === 'CREDIT_LIMIT') {
            if (canOverride) setOverLimit(true);
            setError(t(canOverride ? 'ipBilling.finalise.overLimit' : 'ipBilling.finalise.overLimitAsk'));
          } else if (code === 'DISCHARGE_CHECKLIST_PENDING') {
            onPending(pendingItems(err));
            onClose();
          } else setError(ipBillingErrorText(t, err));
        },
      );
  };
  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={t('ipBilling.finalise.title')}
      description={t('ipBilling.finalise.description')}
      submitLabel={t('ipBilling.finalise.save')}
      pending={finalise.isPending}
      onSubmit={submit}
    >
      {overLimit && (
        <FormField id={`${id}-reason`} label={t('ipBilling.finalise.reason')}>
          <Textarea
            id={`${id}-reason`}
            autoFocus
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </FormField>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </FormDialog>
  );
}
