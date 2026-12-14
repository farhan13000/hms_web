import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { Truck } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type { z } from 'zod';
import type { ListStockSuppliersParams, StockSupplier } from '@/api/generated/model';
import { createStockSupplier, updateStockSupplier, useListStockSuppliers } from '@/api/generated/stock/stock';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { FormField } from '@/features/admin/masters/fields';
import { MasterListPage } from '@/features/admin/masters/MasterListPage';
import { SheetForm } from '@/features/admin/masters/SheetForm';
import { applyApiError } from '@/lib/form-errors';
import { invalidateStock } from './cache';
import { blank, supplierSchema, type SupplierValues } from './schemas';

const useSuppliers = (params: ListStockSuppliersParams) =>
  useListStockSuppliers(params, { query: { placeholderData: keepPreviousData } });

/** /stock/suppliers: the distributors medicines are bought from (GSTIN and drug licence go on the GRN). */
export function SuppliersPage() {
  const { t } = useTranslation();
  const columns = useMemo<ColumnDef<StockSupplier>[]>(
    () => [
      {
        id: 'gstin',
        header: t('stock.suppliers.gstin'),
        cell: ({ row }) => <span className="font-mono text-sm">{row.original.gstin}</span>,
      },
      {
        id: 'licence',
        header: t('stock.suppliers.drugLicenceNo'),
        cell: ({ row }) => row.original.drugLicenceNo,
      },
      {
        id: 'contact',
        header: t('stock.suppliers.contact'),
        cell: ({ row }) => [row.original.contactName, row.original.phone].filter(Boolean).join(' · '),
      },
    ],
    [t],
  );
  const labels = useMemo(
    () => ({
      gstin: t('stock.suppliers.gstin'),
      licence: t('stock.suppliers.drugLicenceNo'),
      contact: t('stock.suppliers.contact'),
    }),
    [t],
  );
  return (
    <MasterListPage<StockSupplier>
      kind="suppliers"
      icon={Truck}
      useList={useSuppliers}
      columns={columns}
      columnLabels={labels}
      showCode={false}
      managePermission="stock.master"
      invalidate={invalidateStock}
      searchPlaceholder={t('stock.suppliers.search')}
      setActive={(id, isActive) => updateStockSupplier(id, { isActive })}
      renderForm={(p) => <SupplierForm {...p} />}
    />
  );
}

function SupplierForm({ item, onDone }: { item?: StockSupplier; onDone: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<SupplierValues, unknown, z.output<typeof supplierSchema>>({
    resolver: zodResolver(supplierSchema),
    defaultValues: {
      name: item?.name ?? '',
      gstin: item?.gstin ?? '',
      drugLicenceNo: item?.drugLicenceNo ?? '',
      contactName: item?.contactName ?? '',
      phone: item?.phone ?? '',
      email: item?.email ?? '',
      address: item?.address ?? '',
    },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (v) => {
    setFormError(null);
    const edit = !!item;
    const body = {
      name: v.name,
      gstin: blank(v.gstin, edit),
      drugLicenceNo: blank(v.drugLicenceNo, edit),
      contactName: blank(v.contactName, edit),
      phone: blank(v.phone, edit),
      email: blank(v.email, edit),
      address: blank(v.address, edit),
    };
    try {
      if (item) await updateStockSupplier(item.id, body);
      else await createStockSupplier(body as Parameters<typeof createStockSupplier>[0]);
      toast.success(t(item ? 'masters.common.saved' : 'masters.common.created', { name: v.name }));
      await invalidateStock(queryClient);
      onDone();
    } catch (error) {
      setFormError(
        applyApiError(form, error, {
          fields: Object.fromEntries(Object.keys(supplierSchema.shape).map((k) => [k, true])),
        }),
      );
    }
  });

  const field = (
    name: Exclude<keyof SupplierValues, 'address'>,
    opts: { mono?: boolean; autoFocus?: boolean } = {},
  ) => (
    <FormField id={`supplier-${name}`} label={t(`stock.suppliers.${name}`)} error={errors[name]}>
      <Input
        id={`supplier-${name}`}
        className={opts.mono ? 'h-11 font-mono uppercase' : 'h-11'}
        autoFocus={opts.autoFocus}
        aria-invalid={!!errors[name]}
        {...form.register(name)}
      />
    </FormField>
  );

  return (
    <SheetForm
      title={item ? t('masters.common.editTitle', { name: item.name }) : t('masters.suppliers.add')}
      description={t('masters.suppliers.formText')}
      formError={formError}
      submitting={isSubmitting}
      onSubmit={(e) => void onSubmit(e)}
      onCancel={onDone}
    >
      {field('name', { autoFocus: true })}
      <div className="grid gap-4 sm:grid-cols-2">
        {field('gstin', { mono: true })}
        {field('drugLicenceNo')}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {field('contactName')}
        <FormField id="supplier-phone" label={t('stock.suppliers.phone')} error={errors.phone}>
          <Input
            id="supplier-phone"
            className="h-11"
            inputMode="tel"
            aria-invalid={!!errors.phone}
            {...form.register('phone')}
          />
        </FormField>
      </div>
      {field('email')}
      <FormField id="supplier-address" label={t('stock.suppliers.address')} error={errors.address}>
        <Textarea
          id="supplier-address"
          rows={3}
          aria-invalid={!!errors.address}
          {...form.register('address')}
        />
      </FormField>
    </SheetForm>
  );
}
