import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, ShieldCheck } from 'lucide-react';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { z } from 'zod';
import {
  useCreateInsurancePayer,
  useListInsurancePayers,
  useUpdateInsurancePayer,
} from '@/api/generated/insurance/insurance';
import type { InsurancePayer } from '@/api/generated/model';
import { usePermission } from '@/auth/usePermission';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { FormField } from '@/features/admin/masters/fields';
import { FormDialog } from '@/features/ip-pharmacy/components';
import { NativeSelect } from '@/features/patients/fields';
import { applyApiError } from '@/lib/form-errors';
import { bpToPercentText, parsePercentToBp } from '@/lib/rupees';
import { InsuranceNav } from './InsuranceNav';
import { CHANNELS, PAYER_TYPES } from './schemas';
import { docLabel, invalidateInsurance, parseDocList } from './utils';

/** /billing/insurance/payers: insurers, TPAs and government schemes, with what each asks for (spec "payer master"). */
export function PayersPage() {
  const { t } = useTranslation();
  const canManage = usePermission('insurance.payer.manage');
  const list = useListInsurancePayers({ includeInactive: 'true' });
  const [editing, setEditing] = useState<InsurancePayer | 'new' | null>(null);
  const items = list.data ?? [];
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('insurance.payers.title')}
        description={t('insurance.payers.description')}
        actions={
          canManage && (
            <Button className="min-h-11" onClick={() => setEditing('new')}>
              <Plus aria-hidden />
              {t('insurance.payers.add')}
            </Button>
          )
        }
      />
      <InsuranceNav />
      {list.isPending ? (
        <Skeleton className="h-48 w-full" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState icon={ShieldCheck} title={t('insurance.payers.none')} />
      ) : (
        <ul className="divide-y rounded-lg border">
          {items.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
              <span className="min-w-48 flex-1">
                <span className="font-medium">{p.name}</span>{' '}
                <span className="font-mono text-sm text-muted-foreground">{p.code}</span>
              </span>
              <StatusBadge tone="info">{t(`insurance.payerType.${p.type}`)}</StatusBadge>
              {!p.isActive && <StatusBadge tone="neutral">{t('insurance.inactive')}</StatusBadge>}
              <span className="text-sm text-muted-foreground">
                {t(`insurance.channel.${p.channel}`)} ·{' '}
                {t('insurance.payers.claimDaysShort', { count: p.claimDays })} ·{' '}
                {t('insurance.payers.tdsShort', { pct: bpToPercentText(p.tdsBp) })}
              </span>
              {canManage && (
                <Button
                  variant="outline"
                  className="min-h-11"
                  aria-label={t('insurance.payers.edit', { name: p.name })}
                  onClick={() => setEditing(p)}
                >
                  <Pencil aria-hidden />
                </Button>
              )}
              {(p.preauthDocs.length > 0 || p.claimDocs.length > 0) && (
                <p className="basis-full text-xs text-muted-foreground">
                  {p.preauthDocs.length > 0 &&
                    `${t('insurance.payers.preauthDocs')}: ${p.preauthDocs.map((k) => docLabel(t, k)).join(', ')}. `}
                  {p.claimDocs.length > 0 &&
                    `${t('insurance.payers.claimDocs')}: ${p.claimDocs.map((k) => docLabel(t, k)).join(', ')}.`}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing && <PayerDialog payer={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

const PayerSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,29}$/, 'insurance.payers.errors.code'),
  name: z.string().trim().min(2, 'insurance.payers.errors.name').max(120),
  type: z.enum(PAYER_TYPES),
  channel: z.enum(CHANNELS),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^$|^[0-9A-Z]{15}$/, 'ipBilling.companies.errors.gstin'),
  claimDays: z
    .string()
    .trim()
    .regex(/^\d{1,3}$/, 'insurance.payers.errors.days')
    .refine((v) => Number(v) >= 1 && Number(v) <= 365, 'insurance.payers.errors.days'),
  tds: z.string().refine((v) => parsePercentToBp(v) !== null, 'insurance.errors.percent'),
  preauthDocs: z.string(),
  claimDocs: z.string(),
  isActive: z.boolean(),
});
type PayerValues = z.infer<typeof PayerSchema>;

function PayerDialog({ payer, onClose }: { payer: InsurancePayer | null; onClose: () => void }) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const create = useCreateInsurancePayer();
  const update = useUpdateInsurancePayer();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<PayerValues>({
    resolver: zodResolver(PayerSchema),
    defaultValues: {
      code: payer?.code ?? '',
      name: payer?.name ?? '',
      type: payer?.type ?? 'INSURER',
      channel: payer?.channel ?? 'PORTAL',
      gstin: payer?.gstin ?? '',
      claimDays: String(payer?.claimDays ?? 30),
      tds: bpToPercentText(payer?.tdsBp ?? 1000),
      preauthDocs: (payer?.preauthDocs ?? []).join(', '),
      claimDocs: (payer?.claimDocs ?? []).join(', '),
      isActive: payer?.isActive ?? true,
    },
  });
  const { errors } = form.formState;
  const save = form.handleSubmit(async (v) => {
    setFormError(null);
    const body = {
      name: v.name,
      channel: v.channel,
      gstin: v.gstin || null,
      claimDays: Number(v.claimDays),
      tdsBp: parsePercentToBp(v.tds)!,
      preauthDocs: parseDocList(v.preauthDocs),
      claimDocs: parseDocList(v.claimDocs),
    };
    try {
      if (payer) await update.mutateAsync({ id: payer.id, data: { ...body, isActive: v.isActive } });
      else await create.mutateAsync({ data: { ...body, code: v.code.toUpperCase(), type: v.type } });
      toast.success(t('insurance.payers.saved'));
      void invalidateInsurance(queryClient);
      onClose();
    } catch (error) {
      setFormError(
        applyApiError(form, error, {
          codes: { CODE_TAKEN: ['code', 'insurance.errors.CODE_TAKEN'] },
          fields: { name: true, gstin: true, claimDays: true },
        }),
      );
    }
  });
  return (
    <FormDialog
      open
      wide
      onOpenChange={(o) => !o && onClose()}
      title={payer ? t('insurance.payers.editTitle') : t('insurance.payers.add')}
      submitLabel={t('common.save')}
      pending={create.isPending || update.isPending}
      onSubmit={() => void save()}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id={`${id}-code`} label={t('insurance.payers.code')} error={errors.code}>
          <Input
            id={`${id}-code`}
            className="h-11"
            disabled={!!payer}
            autoFocus={!payer}
            {...form.register('code')}
          />
        </FormField>
        <FormField id={`${id}-name`} label={t('insurance.payers.name')} error={errors.name}>
          <Input id={`${id}-name`} className="h-11" autoFocus={!!payer} {...form.register('name')} />
        </FormField>
        <FormField id={`${id}-type`} label={t('insurance.payers.type')}>
          <NativeSelect
            id={`${id}-type`}
            disabled={!!payer}
            options={PAYER_TYPES.map((v) => [v, t(`insurance.payerType.${v}`)])}
            {...form.register('type')}
          />
        </FormField>
        <FormField id={`${id}-channel`} label={t('insurance.payers.channel')}>
          <NativeSelect
            id={`${id}-channel`}
            options={CHANNELS.map((v) => [v, t(`insurance.channel.${v}`)])}
            {...form.register('channel')}
          />
        </FormField>
        <FormField id={`${id}-days`} label={t('insurance.payers.claimDays')} error={errors.claimDays}>
          <Input id={`${id}-days`} className="h-11" inputMode="numeric" {...form.register('claimDays')} />
        </FormField>
        <FormField id={`${id}-tds`} label={t('insurance.payers.tds')} error={errors.tds}>
          <Input id={`${id}-tds`} className="h-11" inputMode="decimal" {...form.register('tds')} />
        </FormField>
        <FormField id={`${id}-gstin`} label={t('ipBilling.companies.gstin')} error={errors.gstin}>
          <Input id={`${id}-gstin`} className="h-11" {...form.register('gstin')} />
        </FormField>
      </div>
      <FormField
        id={`${id}-pdocs`}
        label={t('insurance.payers.preauthDocs')}
        hint={t('insurance.payers.docsHint')}
      >
        <Textarea id={`${id}-pdocs`} rows={2} {...form.register('preauthDocs')} />
      </FormField>
      <FormField
        id={`${id}-cdocs`}
        label={t('insurance.payers.claimDocs')}
        hint={t('insurance.payers.docsHint')}
      >
        <Textarea id={`${id}-cdocs`} rows={2} {...form.register('claimDocs')} />
      </FormField>
      {payer && (
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" className="size-5" {...form.register('isActive')} />
          {t('insurance.payers.active')}
        </label>
      )}
      {formError && (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      )}
    </FormDialog>
  );
}
