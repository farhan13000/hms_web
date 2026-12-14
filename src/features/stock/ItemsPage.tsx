import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { Pill } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type { z } from 'zod';
import type { ListStockItemsParams, StockItem } from '@/api/generated/model';
import { createStockItem, updateStockItem, useListStockItems } from '@/api/generated/stock/stock';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { FormField } from '@/features/admin/masters/fields';
import { MasterListPage } from '@/features/admin/masters/MasterListPage';
import { SheetForm } from '@/features/admin/masters/SheetForm';
import { NativeSelect } from '@/features/patients/fields';
import { applyApiError } from '@/lib/form-errors';
import { bpText } from '@/features/billing/utils';
import { invalidateStock } from './cache';
import { blank, GST_SLABS, itemSchema, SCHEDULES, type ItemValues } from './schemas';

const useItems = (params: ListStockItemsParams) =>
  useListStockItems(params, { query: { placeholderData: keepPreviousData } });

/** /stock/items: medicines and consumables the store keeps. Deactivated items cannot be sold or received. */
export function ItemsPage() {
  const { t } = useTranslation();
  const columns = useMemo<ColumnDef<StockItem>[]>(
    () => [
      {
        id: 'details',
        header: t('stock.items.details'),
        cell: ({ row }) => (
          <span className="text-sm text-muted-foreground">
            {[row.original.genericName, row.original.strength, row.original.form].filter(Boolean).join(' · ')}
          </span>
        ),
      },
      {
        id: 'schedule',
        header: t('stock.items.schedule'),
        cell: ({ row }) =>
          row.original.schedule === 'NONE' ? null : (
            <Badge variant="outline">{t(`stock.schedule.${row.original.schedule}`)}</Badge>
          ),
      },
      { id: 'gst', header: t('stock.items.gst'), cell: ({ row }) => bpText(row.original.gstRateBp) },
      {
        id: 'barcode',
        header: t('stock.items.barcode'),
        cell: ({ row }) => <span className="font-mono text-sm">{row.original.barcode}</span>,
      },
      { id: 'reorder', header: t('stock.items.reorderLevel'), cell: ({ row }) => row.original.reorderLevel },
    ],
    [t],
  );
  const labels = useMemo(
    () => ({
      details: t('stock.items.details'),
      schedule: t('stock.items.schedule'),
      gst: t('stock.items.gst'),
      barcode: t('stock.items.barcode'),
      reorder: t('stock.items.reorderLevel'),
    }),
    [t],
  );
  return (
    <MasterListPage<StockItem>
      kind="stockItems"
      icon={Pill}
      useList={useItems}
      columns={columns}
      columnLabels={labels}
      managePermission="stock.master"
      invalidate={invalidateStock}
      searchPlaceholder={t('stock.items.search')}
      setActive={(id, isActive) => updateStockItem(id, { isActive })}
      renderForm={(p) => <ItemForm {...p} />}
    />
  );
}

const text = (v: string | null | undefined) => v ?? '';

function ItemForm({ item, onDone }: { item?: StockItem; onDone: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<ItemValues, unknown, z.output<typeof itemSchema>>({
    resolver: zodResolver(itemSchema),
    defaultValues: {
      code: text(item?.code),
      name: text(item?.name),
      genericName: text(item?.genericName),
      form: text(item?.form),
      strength: text(item?.strength),
      manufacturer: text(item?.manufacturer),
      schedule: item?.schedule ?? 'NONE',
      hsn: text(item?.hsn ?? '3004'),
      gstRateBp: String(item?.gstRateBp ?? 1200),
      packSize: String(item?.packSize ?? 1),
      unit: item?.unit ?? 'tablet',
      barcode: text(item?.barcode),
      reorderLevel: String(item?.reorderLevel ?? 0),
    },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (v) => {
    setFormError(null);
    const edit = !!item;
    const body = {
      code: v.code,
      name: v.name,
      genericName: blank(v.genericName, edit),
      form: blank(v.form, edit),
      strength: blank(v.strength, edit),
      manufacturer: blank(v.manufacturer, edit),
      schedule: v.schedule,
      hsn: blank(v.hsn, edit),
      gstRateBp: Number(v.gstRateBp),
      packSize: Number(v.packSize),
      unit: v.unit,
      barcode: blank(v.barcode, edit),
      reorderLevel: Number(v.reorderLevel),
    };
    try {
      if (item) await updateStockItem(item.id, body);
      // a new item has no "cleared" fields: blank() gave undefined, never null
      else await createStockItem(body as Parameters<typeof createStockItem>[0]);
      toast.success(t(item ? 'masters.common.saved' : 'masters.common.created', { name: v.name }));
      await invalidateStock(queryClient);
      onDone();
    } catch (error) {
      setFormError(
        applyApiError(form, error, {
          codes: {
            CODE_EXISTS: ['code', 'masters.errors.codeExists'],
            BARCODE_EXISTS: ['barcode', 'stock.errors.barcodeExists'],
          },
          fields: Object.fromEntries(Object.keys(itemSchema.shape).map((k) => [k, true])),
        }),
      );
    }
  });

  const field = (
    name: keyof ItemValues,
    opts: { mono?: boolean; inputMode?: 'numeric'; autoFocus?: boolean } = {},
  ) => (
    <FormField id={`item-${name}`} label={t(`stock.items.${name}`)} error={errors[name]}>
      <Input
        id={`item-${name}`}
        className={opts.mono ? 'h-11 font-mono' : 'h-11'}
        inputMode={opts.inputMode}
        autoFocus={opts.autoFocus}
        aria-invalid={!!errors[name]}
        {...form.register(name)}
      />
    </FormField>
  );

  return (
    <SheetForm
      title={item ? t('masters.common.editTitle', { name: item.name }) : t('masters.stockItems.add')}
      description={t('masters.stockItems.formText')}
      formError={formError}
      submitting={isSubmitting}
      onSubmit={(e) => void onSubmit(e)}
      onCancel={onDone}
    >
      <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
        {field('code', { mono: true, autoFocus: true })}
        {field('name')}
      </div>
      {field('genericName')}
      <div className="grid gap-4 sm:grid-cols-2">
        {field('strength')}
        {field('form')}
      </div>
      {field('manufacturer')}
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="item-schedule" label={t('stock.items.schedule')} error={errors.schedule}>
          <NativeSelect
            id="item-schedule"
            options={SCHEDULES.map((s) => [s, t(`stock.schedule.${s}`)])}
            {...form.register('schedule')}
          />
        </FormField>
        <FormField id="item-gstRateBp" label={t('stock.items.gst')} error={errors.gstRateBp}>
          <NativeSelect
            id="item-gstRateBp"
            options={GST_SLABS.map((bp) => [String(bp), bpText(bp)])}
            {...form.register('gstRateBp')}
          />
        </FormField>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {field('hsn', { mono: true, inputMode: 'numeric' })}
        {field('barcode', { mono: true })}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {field('unit')}
        {field('packSize', { inputMode: 'numeric' })}
        {field('reorderLevel', { inputMode: 'numeric' })}
      </div>
    </SheetForm>
  );
}
