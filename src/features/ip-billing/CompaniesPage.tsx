import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Building2, ChevronDown, ChevronRight, Pencil, Plus } from 'lucide-react';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import {
  useCreateBillingCorporate,
  useGetBillingCorporateOutstanding,
  useListBillingCorporates,
  useUpdateBillingCorporate,
} from '@/api/generated/billing-ip/billing-ip';
import type { BillingCorporate } from '@/api/generated/model';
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
import { FormField } from '@/features/admin/masters/fields';
import { FormDialog } from '@/features/ip-pharmacy/components';
import { applyApiError } from '@/lib/form-errors';
import { formatDate } from '@/lib/format';
import { paiseToInput, parseRupees } from '@/lib/rupees';
import { invalidateBilling } from './utils';

/**
 * /billing/companies: companies whose staff are treated on credit (corporate patients), their credit limit and days,
 * and what each still owes (spec W8 receivables, the corporate part).
 */
export function CompaniesPage() {
  const { t } = useTranslation();
  const canManage = usePermission('billing.corporate.manage');
  const list = useListBillingCorporates({ includeInactive: 'true' });
  const [editing, setEditing] = useState<BillingCorporate | 'new' | null>(null);
  const items = list.data?.items ?? [];
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('ipBilling.companies.title')}
        description={t('ipBilling.companies.description')}
        actions={
          canManage && (
            <Button className="min-h-11" onClick={() => setEditing('new')}>
              <Plus aria-hidden />
              {t('ipBilling.companies.add')}
            </Button>
          )
        }
      />
      {list.isPending ? (
        <Skeleton className="h-48 w-full" />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState icon={Building2} title={t('ipBilling.companies.none')} />
      ) : (
        <ul className="divide-y rounded-lg border">
          {items.map((c) => (
            <Company key={c.id} company={c} onEdit={canManage ? () => setEditing(c) : undefined} />
          ))}
        </ul>
      )}
      {editing && (
        <CompanyDialog company={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}

function Company({ company, onEdit }: { company: BillingCorporate; onEdit?: () => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <li className="px-3 py-2">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="ghost"
          className="min-h-11 flex-1 justify-start"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
          <span className="font-medium">{company.name}</span>
          <span className="font-mono text-sm text-muted-foreground">{company.code}</span>
        </Button>
        {!company.isActive && <StatusBadge tone="neutral">{t('ipBilling.inactive')}</StatusBadge>}
        <span className="text-sm">
          {t('ipBilling.companies.limit')} <Money paise={company.creditLimit} /> ·{' '}
          {t('ipBilling.companies.days', { count: company.creditDays })}
        </span>
        {onEdit && (
          <Button
            variant="outline"
            className="min-h-11"
            aria-label={t('ipBilling.companies.edit', { name: company.name })}
            onClick={onEdit}
          >
            <Pencil aria-hidden />
          </Button>
        )}
      </div>
      {open && <Outstanding id={company.id} />}
    </li>
  );
}

/** What the company still owes: its unpaid company bills, overdue ones marked. */
function Outstanding({ id }: { id: string }) {
  const { t } = useTranslation();
  const q = useGetBillingCorporateOutstanding(id);
  if (q.isPending) return <Skeleton className="mt-2 h-16 w-full" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const { total, items } = q.data;
  return (
    <div className="mt-2 space-y-2 rounded-md bg-muted/40 p-3 text-sm">
      <p className="font-medium">
        {t('ipBilling.companies.outstanding')} <Money paise={total} />
      </p>
      {items.length === 0 ? (
        <p className="text-muted-foreground">{t('ipBilling.companies.nothingDue')}</p>
      ) : (
        <ul className="divide-y">
          {items.map((i) => (
            <li key={i.invoice.id} className="flex flex-wrap items-center gap-3 py-1">
              <Link
                to={`/billing/bills/${i.invoice.id}`}
                className="min-h-11 content-center font-mono underline"
              >
                {i.invoice.invoiceNo ?? '—'}
              </Link>
              <span>{i.invoice.patient?.fullName}</span>
              <span className="text-muted-foreground">
                {t('ipBilling.companies.dueBy', { date: formatDate(i.dueDate) })}
              </span>
              {i.overdue && <StatusBadge tone="danger">{t('ipBilling.companies.overdue')}</StatusBadge>}
              <Money paise={i.due} className="ml-auto font-medium" />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const CompanySchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9-]{2,20}$/, 'ipBilling.companies.errors.code'),
  name: z.string().trim().min(2, 'ipBilling.companies.errors.name').max(200),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^$|^[0-9A-Z]{15}$/, 'ipBilling.companies.errors.gstin'),
  creditLimit: z.string().refine((v) => parseRupees(v) !== null, 'billing.pay.errors.amount'),
  creditDays: z
    .string()
    .trim()
    .regex(/^\d{1,3}$/, 'ipBilling.companies.errors.days'),
  isActive: z.boolean(),
});
type CompanyValues = z.infer<typeof CompanySchema>;

function CompanyDialog({ company, onClose }: { company: BillingCorporate | null; onClose: () => void }) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const create = useCreateBillingCorporate();
  const update = useUpdateBillingCorporate();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<CompanyValues>({
    resolver: zodResolver(CompanySchema),
    defaultValues: {
      code: company?.code ?? '',
      name: company?.name ?? '',
      gstin: company?.gstin ?? '',
      creditLimit: paiseToInput(company?.creditLimit ?? 0),
      creditDays: String(company?.creditDays ?? 30),
      isActive: company?.isActive ?? true,
    },
  });
  const { errors } = form.formState;
  const save = form.handleSubmit(async (v) => {
    setFormError(null);
    const body = {
      name: v.name,
      gstin: v.gstin || null,
      creditLimit: parseRupees(v.creditLimit)!,
      creditDays: Number(v.creditDays),
    };
    try {
      if (company) await update.mutateAsync({ id: company.id, data: { ...body, isActive: v.isActive } });
      else await create.mutateAsync({ data: { ...body, code: v.code.toUpperCase() } });
      toast.success(t('ipBilling.companies.saved'));
      void invalidateBilling(queryClient);
      onClose();
    } catch (error) {
      setFormError(
        applyApiError(form, error, {
          codes: { CODE_TAKEN: ['code', 'ipBilling.companies.errors.taken'] },
          fields: { name: true, gstin: true, creditLimit: true, creditDays: true },
        }),
      );
    }
  });
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={company ? t('ipBilling.companies.editTitle') : t('ipBilling.companies.add')}
      submitLabel={t('common.save')}
      pending={create.isPending || update.isPending}
      onSubmit={() => void save()}
    >
      <FormField id={`${id}-code`} label={t('ipBilling.companies.code')} error={errors.code}>
        <Input
          id={`${id}-code`}
          className="h-11"
          disabled={!!company}
          autoFocus={!company}
          {...form.register('code')}
        />
      </FormField>
      <FormField id={`${id}-name`} label={t('ipBilling.companies.name')} error={errors.name}>
        <Input id={`${id}-name`} className="h-11" autoFocus={!!company} {...form.register('name')} />
      </FormField>
      <FormField id={`${id}-gstin`} label={t('ipBilling.companies.gstin')} error={errors.gstin}>
        <Input id={`${id}-gstin`} className="h-11" {...form.register('gstin')} />
      </FormField>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id={`${id}-limit`} label={t('ipBilling.companies.limit')} error={errors.creditLimit}>
          <RupeeInput id={`${id}-limit`} {...form.register('creditLimit')} />
        </FormField>
        <FormField id={`${id}-days`} label={t('ipBilling.companies.creditDays')} error={errors.creditDays}>
          <Input id={`${id}-days`} className="h-11" inputMode="numeric" {...form.register('creditDays')} />
        </FormField>
      </div>
      {company && (
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" className="size-5" {...form.register('isActive')} />
          {t('ipBilling.companies.active')}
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
