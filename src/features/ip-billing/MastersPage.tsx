import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Package, Plus, Tags, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { z } from 'zod';
import {
  useCreateBillingPackage,
  useCreateBillingTariff,
  useListBillingCorporates,
  useListBillingPackages,
  useListBillingTariffs,
  useUpdateBillingPackage,
  useUpdateBillingTariff,
} from '@/api/generated/billing-ip/billing-ip';
import { BillingTariffBedCategory, type ServiceOption } from '@/api/generated/model';
import { usePermission } from '@/auth/usePermission';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { RupeeInput } from '@/components/hms/RupeeInput';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { FormField } from '@/features/admin/masters/fields';
import { ServicePicker } from '@/features/billing/ServicePicker';
import { FormDialog } from '@/features/ip-pharmacy/components';
import { NativeSelect } from '@/features/patients/fields';
import { applyApiError } from '@/lib/form-errors';
import { formatDate } from '@/lib/format';
import { parseRupees } from '@/lib/rupees';
import { invalidateBilling, ipBillingErrorText } from './utils';

const BED_CATEGORIES = Object.values(BillingTariffBedCategory);
type BedCategory = (typeof BED_CATEGORIES)[number];

/** /billing/ip/masters: inpatient tariffs (rate per service, bed category, company, dates) and treatment packages. */
export function MastersPage() {
  const { t } = useTranslation();
  return (
    <div className="space-y-4">
      <PageHeader title={t('ipBilling.masters.title')} description={t('ipBilling.masters.description')} />
      <Tabs defaultValue="tariffs">
        <TabsList>
          <TabsTrigger value="tariffs" className="min-h-11">
            {t('ipBilling.masters.tariffs')}
          </TabsTrigger>
          <TabsTrigger value="packages" className="min-h-11">
            {t('ipBilling.masters.packages')}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="tariffs">
          <Tariffs />
        </TabsContent>
        <TabsContent value="packages">
          <Packages />
        </TabsContent>
      </Tabs>
    </div>
  );
}

const bedLabel = (t: (k: string) => string, c: string | null) =>
  c ? t(`ipBilling.bed.${c}`) : t('ipBilling.masters.anyBed');

// ---- tariffs ----------------------------------------------------------------------------------------------------

function Tariffs() {
  const { t } = useTranslation();
  const canManage = usePermission('billing.tariff.manage');
  const queryClient = useQueryClient();
  const list = useListBillingTariffs({ includeInactive: 'true' });
  const update = useUpdateBillingTariff();
  const [adding, setAdding] = useState(false);
  const items = list.data?.items ?? [];
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">{t('ipBilling.masters.tariffHint')}</p>
      {canManage && (
        <Button className="min-h-11" onClick={() => setAdding(true)}>
          <Plus aria-hidden />
          {t('ipBilling.masters.addTariff')}
        </Button>
      )}
      {list.isPending ? (
        <Skeleton className="h-32 w-full" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState icon={Tags} title={t('ipBilling.masters.noTariffs')} />
      ) : (
        <ul className="divide-y rounded-lg border">
          {items.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{r.service.name}</span>
                <span className="block text-muted-foreground">
                  {bedLabel(t, r.bedCategory)} · {r.corporate?.name ?? t('ipBilling.masters.anyPayer')} ·{' '}
                  {formatDate(r.effectiveFrom)} –{' '}
                  {r.effectiveTo ? formatDate(r.effectiveTo) : t('ipBilling.masters.open')}
                </span>
              </span>
              {!r.isActive && <StatusBadge tone="neutral">{t('ipBilling.inactive')}</StatusBadge>}
              <Money paise={r.rate} className="font-medium" />
              {canManage && r.isActive && (
                <Button
                  variant="outline"
                  className="min-h-11"
                  disabled={update.isPending}
                  onClick={() =>
                    update.mutateAsync({ id: r.id, data: { isActive: false } }).then(
                      () => void invalidateBilling(queryClient),
                      (err: unknown) => toast.error(ipBillingErrorText(t, err)),
                    )
                  }
                >
                  {t('ipBilling.masters.deactivate')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {adding && <TariffDialog onClose={() => setAdding(false)} />}
    </div>
  );
}

const TariffSchema = z
  .object({
    bedCategory: z.string(),
    corporateId: z.string(),
    rate: z.string(),
    effectiveFrom: z.iso.date('ipBilling.masters.errors.date'),
    effectiveTo: z.union([z.literal(''), z.iso.date('ipBilling.masters.errors.date')]),
  })
  .superRefine((v, ctx) => {
    const p = parseRupees(v.rate);
    if (p === null || p <= 0)
      ctx.addIssue({ code: 'custom', path: ['rate'], message: 'billing.pay.errors.amount' });
    if (v.effectiveTo && v.effectiveTo < v.effectiveFrom) {
      ctx.addIssue({ code: 'custom', path: ['effectiveTo'], message: 'ipBilling.masters.errors.dates' });
    }
  });
type TariffValues = z.infer<typeof TariffSchema>;

const todayIso = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

function TariffDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const create = useCreateBillingTariff();
  const companies = useListBillingCorporates({});
  const [service, setService] = useState<ServiceOption | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<TariffValues>({
    resolver: zodResolver(TariffSchema),
    defaultValues: { bedCategory: '', corporateId: '', rate: '', effectiveFrom: todayIso(), effectiveTo: '' },
  });
  const { errors } = form.formState;
  const save = form.handleSubmit(async (v) => {
    if (!service) {
      setFormError(t('ipBilling.charge.errors.service'));
      return;
    }
    setFormError(null);
    try {
      await create.mutateAsync({
        data: {
          serviceId: service.id,
          bedCategory: (v.bedCategory || null) as BedCategory | null,
          corporateId: v.corporateId || null,
          rate: parseRupees(v.rate)!,
          effectiveFrom: v.effectiveFrom,
          effectiveTo: v.effectiveTo || null,
        },
      });
      toast.success(t('ipBilling.masters.saved'));
      void invalidateBilling(queryClient);
      onClose();
    } catch (error) {
      setFormError(
        applyApiError(form, error, {
          codes: { INVALID_DATES: ['effectiveTo', 'ipBilling.masters.errors.dates'] },
          fields: { rate: true, effectiveFrom: true, effectiveTo: true },
        }),
      );
    }
  });
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('ipBilling.masters.addTariff')}
      submitLabel={t('common.save')}
      pending={create.isPending}
      onSubmit={() => void save()}
    >
      {service ? (
        <p className="flex items-center justify-between gap-2 rounded-md border px-3 py-2">
          <span className="font-medium">{service.name}</span>
          <span className="text-sm text-muted-foreground">
            {t('ipBilling.masters.listRate')} <Money paise={service.rate} />
          </span>
          <button type="button" className="min-h-11 text-sm underline" onClick={() => setService(null)}>
            {t('ipBilling.charge.change')}
          </button>
        </p>
      ) : (
        <ServicePicker onPick={setService} />
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id={`${id}-bed`} label={t('ipBilling.masters.bedCategory')}>
          <NativeSelect
            id={`${id}-bed`}
            {...form.register('bedCategory')}
            emptyLabel={t('ipBilling.masters.anyBed')}
            options={BED_CATEGORIES.map((c) => [c, t(`ipBilling.bed.${c}`)])}
          />
        </FormField>
        <FormField id={`${id}-company`} label={t('ipBilling.masters.company')}>
          <NativeSelect
            id={`${id}-company`}
            {...form.register('corporateId')}
            emptyLabel={t('ipBilling.masters.anyPayer')}
            options={(companies.data?.items ?? []).map((c) => [c.id, c.name])}
          />
        </FormField>
        <FormField id={`${id}-rate`} label={t('ipBilling.masters.rate')} error={errors.rate}>
          <RupeeInput id={`${id}-rate`} {...form.register('rate')} />
        </FormField>
        <span />
        <FormField id={`${id}-from`} label={t('ipBilling.masters.from')} error={errors.effectiveFrom}>
          <Input id={`${id}-from`} type="date" className="h-11" {...form.register('effectiveFrom')} />
        </FormField>
        <FormField id={`${id}-to`} label={t('ipBilling.masters.to')} error={errors.effectiveTo}>
          <Input id={`${id}-to`} type="date" className="h-11" {...form.register('effectiveTo')} />
        </FormField>
      </div>
      {formError && (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      )}
    </FormDialog>
  );
}

// ---- packages ---------------------------------------------------------------------------------------------------

function Packages() {
  const { t } = useTranslation();
  const canManage = usePermission('billing.package.manage');
  const queryClient = useQueryClient();
  const list = useListBillingPackages({ includeInactive: 'true' });
  const update = useUpdateBillingPackage();
  const [adding, setAdding] = useState(false);
  const items = list.data?.items ?? [];
  return (
    <div className="space-y-3">
      {canManage && (
        <Button className="min-h-11" onClick={() => setAdding(true)}>
          <Plus aria-hidden />
          {t('ipBilling.masters.addPackage')}
        </Button>
      )}
      {list.isPending ? (
        <Skeleton className="h-32 w-full" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState icon={Package} title={t('ipBilling.masters.noPackages')} />
      ) : (
        <ul className="divide-y rounded-lg border">
          {items.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1">
                <span className="block font-medium">
                  {p.name} <span className="font-mono text-muted-foreground">{p.code}</span>
                </span>
                <span className="block text-muted-foreground">
                  {t('ipBilling.masters.stay', { count: p.stayDays })} · {bedLabel(t, p.bedCategory)} ·{' '}
                  {t('ipBilling.masters.inclusions', { count: p.inclusions.length })}
                </span>
              </span>
              {!p.isActive && <StatusBadge tone="neutral">{t('ipBilling.inactive')}</StatusBadge>}
              <Money paise={p.amount} className="font-medium" />
              {canManage && p.isActive && (
                <Button
                  variant="outline"
                  className="min-h-11"
                  disabled={update.isPending}
                  onClick={() =>
                    update.mutateAsync({ id: p.id, data: { isActive: false } }).then(
                      () => void invalidateBilling(queryClient),
                      (err: unknown) => toast.error(ipBillingErrorText(t, err)),
                    )
                  }
                >
                  {t('ipBilling.masters.deactivate')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {adding && <PackageDialog onClose={() => setAdding(false)} />}
    </div>
  );
}

const PackageSchema = z
  .object({
    code: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9-]{2,20}$/, 'ipBilling.companies.errors.code'),
    name: z.string().trim().min(2, 'ipBilling.companies.errors.name').max(200),
    amount: z.string(),
    stayDays: z
      .string()
      .trim()
      .regex(/^[1-9]\d{0,2}$/, 'ipBilling.masters.errors.days'),
    bedCategory: z.string(),
  })
  .superRefine((v, ctx) => {
    const p = parseRupees(v.amount);
    if (p === null || p <= 0)
      ctx.addIssue({ code: 'custom', path: ['amount'], message: 'billing.pay.errors.amount' });
  });
type PackageValues = z.infer<typeof PackageSchema>;
type Inclusion = { service: ServiceOption; qty: string };

/**
 * A package: one price for the stay, the services it covers (each up to a number of units; a blank number means
 * any number) and the stay length. Bed and nursing days of the stay are covered when the package says so through
 * the "Room & nursing" inclusion.
 */
function PackageDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const create = useCreateBillingPackage();
  const [inclusions, setInclusions] = useState<Inclusion[]>([]);
  const [roomAndNursing, setRoomAndNursing] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<PackageValues>({
    resolver: zodResolver(PackageSchema),
    defaultValues: { code: '', name: '', amount: '', stayDays: '3', bedCategory: '' },
  });
  const { errors } = form.formState;
  const save = form.handleSubmit(async (v) => {
    if (inclusions.some((i) => i.qty && !/^[1-9]\d{0,3}$/.test(i.qty))) {
      setFormError(t('ipBilling.charge.errors.qty'));
      return;
    }
    setFormError(null);
    try {
      await create.mutateAsync({
        data: {
          code: v.code.toUpperCase(),
          name: v.name,
          amount: parseRupees(v.amount)!,
          stayDays: Number(v.stayDays),
          bedCategory: (v.bedCategory || null) as BedCategory | null,
          inclusions: [
            ...(roomAndNursing ? [{ kind: 'SOURCE' as const, ref: 'IPD_DAILY' }] : []),
            ...inclusions.map((i) => ({
              kind: 'SERVICE' as const,
              ref: i.service.id,
              ...(i.qty ? { qty: Number(i.qty) } : {}),
            })),
          ],
        },
      });
      toast.success(t('ipBilling.masters.saved'));
      void invalidateBilling(queryClient);
      onClose();
    } catch (error) {
      setFormError(
        applyApiError(form, error, {
          codes: { CODE_TAKEN: ['code', 'ipBilling.companies.errors.taken'] },
          fields: { name: true, amount: true, stayDays: true },
        }),
      );
    }
  });
  return (
    <FormDialog
      open
      wide
      onOpenChange={(o) => !o && onClose()}
      title={t('ipBilling.masters.addPackage')}
      submitLabel={t('common.save')}
      pending={create.isPending}
      onSubmit={() => void save()}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id={`${id}-code`} label={t('ipBilling.companies.code')} error={errors.code}>
          <Input id={`${id}-code`} className="h-11" autoFocus {...form.register('code')} />
        </FormField>
        <FormField id={`${id}-name`} label={t('ipBilling.companies.name')} error={errors.name}>
          <Input id={`${id}-name`} className="h-11" {...form.register('name')} />
        </FormField>
        <FormField id={`${id}-amount`} label={t('ipBilling.masters.price')} error={errors.amount}>
          <RupeeInput id={`${id}-amount`} {...form.register('amount')} />
        </FormField>
        <FormField id={`${id}-days`} label={t('ipBilling.masters.stayDays')} error={errors.stayDays}>
          <Input id={`${id}-days`} className="h-11" inputMode="numeric" {...form.register('stayDays')} />
        </FormField>
        <FormField id={`${id}-bed`} label={t('ipBilling.masters.bedCategory')}>
          <NativeSelect
            id={`${id}-bed`}
            {...form.register('bedCategory')}
            emptyLabel={t('ipBilling.masters.anyBed')}
            options={BED_CATEGORIES.map((c) => [c, t(`ipBilling.bed.${c}`)])}
          />
        </FormField>
      </div>
      <label className="flex min-h-11 items-center gap-2">
        <input
          type="checkbox"
          className="size-5"
          checked={roomAndNursing}
          onChange={(e) => setRoomAndNursing(e.target.checked)}
        />
        {t('ipBilling.masters.roomAndNursing')}
      </label>
      <fieldset className="space-y-2">
        <legend className="font-medium">{t('ipBilling.masters.covers')}</legend>
        <ServicePicker
          onPick={(s) =>
            setInclusions((list) =>
              list.some((i) => i.service.id === s.id) ? list : [...list, { service: s, qty: '' }],
            )
          }
        />
        <ul className="divide-y rounded-md border">
          {inclusions.map((inc, n) => (
            <li key={inc.service.id} className="flex items-center gap-3 px-3 py-1">
              <span className="flex-1">{inc.service.name}</span>
              <Input
                aria-label={t('ipBilling.masters.unitsFor', { name: inc.service.name })}
                className="h-11 w-24"
                inputMode="numeric"
                placeholder={t('ipBilling.masters.anyUnits')}
                value={inc.qty}
                onChange={(e) =>
                  setInclusions((list) => list.map((x, i) => (i === n ? { ...x, qty: e.target.value } : x)))
                }
              />
              <Button
                type="button"
                variant="ghost"
                className="min-h-11"
                aria-label={t('ipBilling.masters.removeInclusion', { name: inc.service.name })}
                onClick={() => setInclusions((list) => list.filter((_, i) => i !== n))}
              >
                <Trash2 aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      </fieldset>
      {formError && (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      )}
    </FormDialog>
  );
}
