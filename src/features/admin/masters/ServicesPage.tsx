import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ListChecks } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type { z } from 'zod';
import { useListDepartmentOptions } from '@/api/generated/masters-departments/masters-departments';
import {
  activateService,
  createService,
  deactivateService,
  updateService,
  useListServiceCategoryOptions,
  useListServices,
} from '@/api/generated/masters-services/masters-services';
import type { ListServicesParams, Service } from '@/api/generated/model';
import { Money } from '@/components/hms/Money';
import { RupeeInput } from '@/components/hms/RupeeInput';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { applyApiError } from '@/lib/form-errors';
import { formatGst, GST_RATES_BP } from '@/lib/gst';
import { paiseToInput, parseRupees } from '@/lib/rupees';
import { invalidateMasters } from './cache';
import { CodeAndName, FormField, OptionSelect } from './fields';
import { MasterListPage } from './MasterListPage';
import { serviceSchema } from './schemas';
import { SheetForm } from './SheetForm';

type Values = z.input<typeof serviceSchema>;

const useServices = (params: ListServicesParams) =>
  useListServices(params, { query: { placeholderData: keepPreviousData } });

/** Admin > Services: the hospital's rate list (consultations, tests, procedures, room charges, ...). */
export function ServicesPage({ headerActions }: { headerActions?: ReactNode }) {
  const { t } = useTranslation();
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const categories = useListServiceCategoryOptions({ limit: 50 });
  const columns = useMemo<ColumnDef<Service>[]>(
    () => [
      {
        id: 'category',
        header: t('masters.services.category'),
        cell: ({ row }) => row.original.category.name,
      },
      {
        id: 'department',
        header: t('masters.services.department'),
        cell: ({ row }) => row.original.department?.name ?? <span className="text-muted-foreground">—</span>,
      },
      {
        id: 'rate',
        header: t('masters.services.rate'),
        cell: ({ row }) => <Money paise={row.original.rate} />,
      },
      { id: 'gst', header: t('masters.services.gst'), cell: ({ row }) => formatGst(row.original.gstRateBp) },
    ],
    [t],
  );
  const labels = useMemo(
    () => ({
      category: t('masters.services.category'),
      department: t('masters.services.department'),
      rate: t('masters.services.rate'),
      gst: t('masters.services.gst'),
    }),
    [t],
  );

  return (
    <MasterListPage<Service, ListServicesParams>
      kind="services"
      icon={ListChecks}
      useList={useServices}
      filters={{ categoryId: categoryId ?? undefined }}
      filtering={!!categoryId}
      columns={columns}
      columnLabels={labels}
      headerActions={headerActions}
      toolbar={
        <OptionSelect
          value={categoryId}
          onChange={setCategoryId}
          options={categories.data}
          noneLabel={t('masters.services.allCategories')}
          ariaLabel={t('masters.services.category')}
          className="min-h-11 w-56"
        />
      }
      setActive={(id, to) => (to ? activateService(id) : deactivateService(id))}
      renderForm={(p) => <ServiceForm {...p} />}
    />
  );
}

function ServiceForm({ item, onDone }: { item?: Service; onDone: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const categories = useListServiceCategoryOptions({ limit: 50 });
  const departments = useListDepartmentOptions({ limit: 50 });
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<Values, unknown, z.output<typeof serviceSchema>>({
    resolver: zodResolver(serviceSchema),
    defaultValues: {
      code: item?.code ?? '',
      name: item?.name ?? '',
      categoryId: item?.category.id ?? '',
      departmentId: item?.department?.id ?? null,
      rate: item ? paiseToInput(item.rate) : '',
      gstRateBp: item?.gstRateBp ?? 0,
      hsnSac: item?.hsnSac ?? '',
    },
  });
  const { errors, isSubmitting } = form.formState;
  // A rate saved outside the usual slabs (e.g. by an import) stays selectable.
  const gstRates: number[] = [...GST_RATES_BP];
  if (item && !gstRates.includes(item.gstRateBp)) gstRates.push(item.gstRateBp);

  const onSubmit = form.handleSubmit(async (v) => {
    const body = { ...v, rate: parseRupees(v.rate)! }; // checked by rupeesSchema
    setFormError(null);
    try {
      if (item) await updateService(item.id, body);
      else await createService(body);
      toast.success(t(item ? 'masters.common.saved' : 'masters.common.created', { name: v.name }));
      await invalidateMasters(queryClient);
      onDone();
    } catch (error) {
      setFormError(
        applyApiError(form, error, {
          codes: {
            CODE_EXISTS: ['code', 'masters.errors.codeExists'],
            UNKNOWN_CATEGORY: ['categoryId', 'masters.errors.categoryGone'],
            CATEGORY_INACTIVE: ['categoryId', 'masters.errors.categoryInactive'],
            UNKNOWN_DEPARTMENT: ['departmentId', 'masters.errors.departmentGone'],
            DEPARTMENT_INACTIVE: ['departmentId', 'masters.errors.departmentInactive'],
          },
          fields: {
            code: true,
            name: true,
            categoryId: true,
            departmentId: true,
            rate: 'masters.errors.rupees',
            gstRateBp: true,
            hsnSac: 'masters.errors.hsnSac',
          },
        }),
      );
    }
  });

  return (
    <SheetForm
      title={item ? t('masters.common.editTitle', { name: item.name }) : t('masters.services.add')}
      description={t('masters.services.formText')}
      formError={formError}
      submitting={isSubmitting}
      onSubmit={(e) => void onSubmit(e)}
      onCancel={onDone}
    >
      <CodeAndName code={form.register('code')} name={form.register('name')} errors={errors} />
      <FormField id="service-category" label={t('masters.services.category')} error={errors.categoryId}>
        <Controller
          control={form.control}
          name="categoryId"
          render={({ field }) => (
            <OptionSelect
              id="service-category"
              value={field.value || null}
              onChange={(v) => field.onChange(v ?? '')}
              options={categories.data}
              current={item?.category}
              placeholder={t('masters.services.chooseCategory')}
              invalid={!!errors.categoryId}
            />
          )}
        />
      </FormField>
      <FormField
        id="service-department"
        label={t('masters.services.department')}
        error={errors.departmentId}
        hint={t('masters.services.departmentHint')}
      >
        <Controller
          control={form.control}
          name="departmentId"
          render={({ field }) => (
            <OptionSelect
              id="service-department"
              value={field.value}
              onChange={field.onChange}
              options={departments.data}
              current={item?.department}
              noneLabel={t('masters.services.noDepartment')}
            />
          )}
        />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="service-rate" label={t('masters.services.rate')} error={errors.rate}>
          <RupeeInput id="service-rate" aria-invalid={!!errors.rate} {...form.register('rate')} />
        </FormField>
        <FormField
          id="service-gst"
          label={t('masters.services.gst')}
          error={errors.gstRateBp}
          hint={t('masters.services.gstHint')}
        >
          <Controller
            control={form.control}
            name="gstRateBp"
            render={({ field }) => (
              <Select value={String(field.value)} onValueChange={(v) => field.onChange(Number(v))}>
                <SelectTrigger id="service-gst" className="min-h-11 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {gstRates.map((bp) => (
                    <SelectItem key={bp} value={String(bp)}>
                      {bp === 0 ? t('masters.services.gstExempt') : formatGst(bp)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        </FormField>
      </div>
      <FormField
        id="service-hsn"
        label={t('masters.services.hsnSac')}
        error={errors.hsnSac}
        hint={t('masters.services.hsnSacHint')}
      >
        <Input
          id="service-hsn"
          inputMode="numeric"
          maxLength={8}
          className="h-11 w-40"
          aria-invalid={!!errors.hsnSac}
          {...form.register('hsnSac')}
        />
      </FormField>
    </SheetForm>
  );
}
