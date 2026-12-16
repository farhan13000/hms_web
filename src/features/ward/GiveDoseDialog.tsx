import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { z } from 'zod';
import type { NursingMarDose, NursingMarOrdersItem } from '@/api/generated/model';
import { useAdministerNursingDose, useGiveNursingPrnDose } from '@/api/generated/nursing/nursing';
import { StatusBadge } from '@/components/hms/StatusBadge';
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
import { PasswordInput } from '@/components/hms/PasswordInput';
import { FormField } from '@/features/admin/masters/fields';
import { formatDateTime } from '@/lib/format';
import { invalidateNursing, isLate, problemCode, wardErrorText } from './utils';

/** What the nurse is about to give: a scheduled dose, or an as-needed (SOS) dose of a PRN order. */
export type GiveTarget = {
  order: NursingMarOrdersItem;
  dose: NursingMarDose | null;
  wristbandCode: string;
  drugCode: string;
};

const MISMATCH = new Set(['PATIENT_MISMATCH', 'DRUG_MISMATCH', 'DOSE_MISMATCH', 'WITNESS_INVALID']);

/**
 * The last step at the bedside: both scans matched, the dose is shown big; Enter records it. A late dose asks for
 * the reason, a high-risk drug for a second nurse (their username + password). If the API still finds a mismatch
 * (wrong patient, drug or dose) it is shown in red and nothing is recorded.
 */
export function GiveDoseDialog({
  target,
  admissionId,
  windowMinutes,
  onClose,
  onGiven,
}: {
  target: GiveTarget | null;
  admissionId: string;
  windowMinutes: number;
  onClose: () => void;
  onGiven: () => void;
}) {
  return (
    <Dialog open={!!target} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        {target && (
          <GiveForm
            key={`${target.order.orderId}-${target.dose?.id ?? 'prn'}`}
            target={target}
            admissionId={admissionId}
            windowMinutes={windowMinutes}
            onClose={onClose}
            onGiven={onGiven}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function GiveForm({
  target,
  admissionId,
  windowMinutes,
  onClose,
  onGiven,
}: {
  target: GiveTarget;
  admissionId: string;
  windowMinutes: number;
  onClose: () => void;
  onGiven: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const { order, dose } = target;
  const prn = dose === null;
  const [needReason, setNeedReason] = useState(prn || (!!dose && isLate(dose.scheduledAt, windowMinutes)));
  const [needWitness, setNeedWitness] = useState(order.highRisk);
  const [blocked, setBlocked] = useState<string | null>(null);
  const administer = useAdministerNursingDose();
  const givePrn = useGiveNursingPrnDose();
  const pending = administer.isPending || givePrn.isPending;

  const schema = useMemo(
    () =>
      z
        .object({
          doseGiven: z
            .string()
            .trim()
            .refine((v) => Number(v) > 0, 'ward.give.doseRequired'),
          reason: z.string().trim().max(500),
          witnessUsername: z.string().trim(),
          witnessPassword: z.string(),
        })
        .superRefine((v, ctx) => {
          if (needReason && v.reason.length < 3)
            ctx.addIssue({ code: 'custom', path: ['reason'], message: 'ward.give.reasonRequired' });
          if (needWitness && !v.witnessUsername)
            ctx.addIssue({ code: 'custom', path: ['witnessUsername'], message: 'ward.give.witnessRequired' });
          if (needWitness && !v.witnessPassword)
            ctx.addIssue({ code: 'custom', path: ['witnessPassword'], message: 'ward.give.witnessRequired' });
        }),
    [needReason, needWitness],
  );
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      doseGiven: String(dose?.dose ?? order.dose),
      reason: '',
      witnessUsername: '',
      witnessPassword: '',
    },
  });
  const errors = form.formState.errors;

  const onError = (err: unknown) => {
    const code = problemCode(err);
    if (code === 'LATE_REASON_REQUIRED') {
      setNeedReason(true);
      form.setError('reason', { message: 'ward.give.lateReason' }, { shouldFocus: true });
    } else if (code === 'WITNESS_REQUIRED') {
      setNeedWitness(true);
      form.setError('witnessUsername', { message: 'ward.give.witnessRequired' }, { shouldFocus: true });
    } else if (code && MISMATCH.has(code)) {
      setBlocked(wardErrorText(t, err));
    } else {
      toast.error(wardErrorText(t, err));
    }
  };
  const done = () => {
    toast.success(t('ward.give.done', { drug: order.drugName }));
    void invalidateNursing(queryClient);
    onGiven();
  };

  const submit = form.handleSubmit((v) => {
    setBlocked(null);
    const witness =
      needWitness && v.witnessUsername
        ? { username: v.witnessUsername, password: v.witnessPassword }
        : undefined;
    const common = {
      wristbandCode: target.wristbandCode,
      drugCode: target.drugCode,
      doseGiven: Number(v.doseGiven),
      ...(witness ? { witness } : {}),
    };
    if (dose) {
      administer.mutate(
        { id: dose.id, data: { ...common, ...(v.reason ? { reason: v.reason } : {}) } },
        { onSuccess: done, onError },
      );
    } else {
      givePrn.mutate(
        { admissionId, data: { ...common, orderId: order.orderId, reason: v.reason } },
        { onSuccess: done, onError },
      );
    }
  });

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.stopPropagation();
        void submit(e);
      }}
    >
      <DialogHeader>
        <DialogTitle>{prn ? t('ward.give.prnTitle') : t('ward.give.title')}</DialogTitle>
        <DialogDescription>{t('ward.give.description')}</DialogDescription>
      </DialogHeader>
      <div className="space-y-1 rounded-lg border bg-muted/30 p-3">
        <p className="text-xl font-semibold">{order.drugName}</p>
        <p className="text-muted-foreground">
          {order.genericName} · {order.route} · {order.frequency}
        </p>
        <p className="text-2xl font-bold">
          {dose?.dose ?? order.dose} {order.doseUnit}
        </p>
        {dose && (
          <p className="text-sm">{t('ward.give.dueAt', { time: formatDateTime(dose.scheduledAt) })}</p>
        )}
        <div className="flex flex-wrap gap-2 pt-1">
          {order.highRisk && <StatusBadge tone="danger">{t('ward.mar.highRisk')}</StatusBadge>}
          {dose && isLate(dose.scheduledAt, windowMinutes) && (
            <StatusBadge tone="warning">{t('ward.mar.late')}</StatusBadge>
          )}
        </div>
      </div>
      {blocked && (
        <p role="alert" className="flex items-start gap-2 rounded-md bg-red-600 p-3 font-medium text-white">
          <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden />
          {blocked}
        </p>
      )}
      <FormField
        id={`${id}-dose`}
        label={t('ward.give.dose', { unit: order.doseUnit })}
        error={errors.doseGiven}
      >
        <Input
          id={`${id}-dose`}
          inputMode="decimal"
          className="h-11 text-lg"
          {...form.register('doseGiven')}
        />
      </FormField>
      {needReason && (
        <FormField
          id={`${id}-reason`}
          label={prn ? t('ward.give.prnReason') : t('ward.give.lateReasonLabel')}
          error={errors.reason}
        >
          <Textarea id={`${id}-reason`} rows={2} autoFocus {...form.register('reason')} />
        </FormField>
      )}
      {needWitness && (
        <fieldset className="space-y-3 rounded-lg border border-red-300 p-3">
          <legend className="px-1 text-sm font-semibold text-red-800">{t('ward.give.witness')}</legend>
          <FormField id={`${id}-wu`} label={t('ward.give.witnessUsername')} error={errors.witnessUsername}>
            <Input
              id={`${id}-wu`}
              autoComplete="off"
              className="h-11"
              autoFocus={!needReason}
              {...form.register('witnessUsername')}
            />
          </FormField>
          <FormField id={`${id}-wp`} label={t('ward.give.witnessPassword')} error={errors.witnessPassword}>
            <PasswordInput
              id={`${id}-wp`}
              autoComplete="off"
              className="h-11"
              {...form.register('witnessPassword')}
            />
          </FormField>
        </fieldset>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" className="min-h-11" onClick={onClose} disabled={pending}>
          {t('common.cancel')}
        </Button>
        <Button
          type="submit"
          className="min-h-11 bg-emerald-700 text-base hover:bg-emerald-800"
          disabled={pending}
          autoFocus={!needReason && !needWitness}
        >
          {pending ? t('common.saving') : t('ward.give.confirm')}
        </Button>
      </DialogFooter>
    </form>
  );
}
