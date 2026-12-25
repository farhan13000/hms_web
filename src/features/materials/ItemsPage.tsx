import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { createMaterialItem, updateMaterialItem, useListMaterialItems } from '@/api/generated/materials/materials';
import type { ListMaterialItemsCategory, MaterialItem } from '@/api/generated/model';
import { Can } from '@/auth/Can';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { RupeeInput } from '@/components/hms/RupeeInput';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { FormField } from '@/features/admin/masters/fields';
import { FormSheet, SheetForm } from '@/features/admin/masters/SheetForm';
import { applyApiError } from '@/lib/form-errors';
import { paiseToInput, parsePercentToBp, parseRupees, bpToPercentText } from '@/lib/rupees';
import { ListShell, MaterialsTabs, NativeSelect, Pager } from './shared';
import { CATEGORIES, TRACKING, invalidateMaterials } from './utils';

const PAGE = 20;

/** /procurement/items: the non-drug item master (consumables, implants, reagents, linen, equipment…). */
export function ItemsPage() {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'' | ListMaterialItemsCategory>('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<MaterialItem | 'new' | null>(null);
  const q = useListMaterialItems(
    { search: search.trim() || undefined, category: category || undefined, page, pageSize: PAGE },
    { query: { placeholderData: keepPreviousData } },
  );
  return (
    <div>
      <PageHeader
        title={t('materials.items.title')}
        description={t('materials.items.text')}
        actions={
          <Can permission="procurement.item.manage">
            <Button className="min-h-11" onClick={() => setOpen('new')}>
              <Plus aria-hidden />
              {t('materials.items.add')}
            </Button>
          </Can>
        }
      />
      <MaterialsTabs />
      <div className="mb-3 flex flex-wrap gap-2">
        <Input
          className="h-11 max-w-sm"
          aria-label={t('common.search')}
          placeholder={t('materials.items.search')}
          value={search}
          autoFocus
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <NativeSelect
          className="w-52"
          label={t('materials.items.category')}
          value={category}
          onChange={(v) => {
            setCategory(v as ListMaterialItemsCategory | '');
            setPage(1);
          }}
        >
          <option value="">{t('materials.items.allCategories')}</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {t(`materials.category.${c}`)}
            </option>
          ))}
        </NativeSelect>
      </div>
      <ListShell
        isLoading={q.isLoading}
        error={q.error}
        onRetry={() => void q.refetch()}
        count={q.data?.items.length}
        empty={t('materials.items.empty')}
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('materials.common.code')}</TableHead>
              <TableHead>{t('materials.common.name')}</TableHead>
              <TableHead>{t('materials.items.category')}</TableHead>
              <TableHead>{t('materials.items.tracking')}</TableHead>
              <TableHead className="text-right">{t('materials.items.levels')}</TableHead>
              <TableHead className="text-right">{t('common.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.data?.items.map((i) => (
              <TableRow key={i.id} className={i.isActive ? '' : 'opacity-60'}>
                <TableCell className="font-mono text-sm">{i.code}</TableCell>
                <TableCell>
                  <span className="font-medium">{i.name}</span>
                  {i.spec && <span className="text-sm text-muted-foreground"> · {i.spec}</span>}
                  {i.ved === 'V' && <span className="ml-2 rounded bg-red-50 px-1 text-xs text-red-800">V</span>}
                  {i.priceCap !== null && (
                    <span className="ml-2 text-xs text-muted-foreground">
                      {t('materials.items.capShort')} <Money paise={i.priceCap} />
                    </span>
                  )}
                </TableCell>
                <TableCell>{t(`materials.category.${i.category}`, { defaultValue: i.category })}</TableCell>
                <TableCell>{t(`materials.tracking.${i.tracking}`)}</TableCell>
                <TableCell className="text-right text-sm">
                  {i.reorderLevel} / {i.maxLevel}
                </TableCell>
                <TableCell className="text-right">
                  <Can permission="procurement.item.manage">
                    <Button variant="outline" className="min-h-11" onClick={() => setOpen(i)}>
                      {t('common.edit')}
                    </Button>
                  </Can>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pager page={page} pageSize={PAGE} total={q.data?.total ?? 0} onPage={setPage} />
      </ListShell>
      <FormSheet open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        {open && <ItemForm item={open === 'new' ? undefined : open} onDone={() => setOpen(null)} />}
      </FormSheet>
    </div>
  );
}

const num = z.string().trim().regex(/^\d{1,8}$/, 'materials.validation.whole');
const itemSchema = z.object({
  name: z.string().trim().min(2, 'materials.validation.name'),
  category: z.enum(CATEGORIES),
  spec: z.string().trim(),
  unit: z.string().trim().min(1, 'validation.required'),
  packSize: z.string().trim().regex(/^[1-9]\d{0,4}$/, 'materials.validation.whole'),
  gst: z
    .string()
    .trim()
    .refine((s) => parsePercentToBp(s) !== null, 'materials.validation.percent'),
  tracking: z.enum(TRACKING),
  ved: z.enum(['', 'V', 'E', 'D']),
  priceCap: z
    .string()
    .trim()
    .refine((s) => s === '' || parseRupees(s) !== null, 'materials.validation.amount'),
  reorderLevel: num,
  maxLevel: num,
  safetyStock: num,
});
type ItemValues = z.input<typeof itemSchema>;

function ItemForm({ item, onDone }: { item?: MaterialItem; onDone: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<ItemValues, unknown, z.output<typeof itemSchema>>({
    resolver: zodResolver(itemSchema),
    defaultValues: {
      name: item?.name ?? '',
      category: (item?.category && item.category !== 'DRUG' ? item.category : 'SURGICAL') as ItemValues['category'],
      spec: item?.spec ?? '',
      unit: item?.unit ?? 'piece',
      packSize: String(item?.packSize ?? 1),
      gst: bpToPercentText(item?.gstRateBp ?? 1200),
      tracking: item?.tracking ?? 'BATCH_EXPIRY',
      ved: item?.ved ?? '',
      priceCap: item?.priceCap != null ? paiseToInput(item.priceCap) : '',
      reorderLevel: String(item?.reorderLevel ?? 0),
      maxLevel: String(item?.maxLevel ?? 0),
      safetyStock: String(item?.safetyStock ?? 0),
    },
  });
  const { errors, isSubmitting } = form.formState;
  const wCategory = useWatch({ control: form.control, name: 'category' });
  const wTracking = useWatch({ control: form.control, name: 'tracking' });
  const wVed = useWatch({ control: form.control, name: 'ved' });
  const onSubmit = form.handleSubmit(async (v) => {
    setFormError(null);
    const body = {
      name: v.name,
      spec: v.spec || null,
      unit: v.unit,
      packSize: Number(v.packSize),
      gstRateBp: parsePercentToBp(v.gst)!,
      tracking: v.tracking,
      ved: v.ved || undefined,
      priceCap: v.priceCap ? parseRupees(v.priceCap) : null,
      reorderLevel: Number(v.reorderLevel),
      maxLevel: Number(v.maxLevel),
      safetyStock: Number(v.safetyStock),
    };
    try {
      if (item) await updateMaterialItem(item.id, body);
      else
        await createMaterialItem({
          ...body,
          category: v.category,
          spec: body.spec ?? undefined,
          priceCap: body.priceCap ?? undefined,
        });
      await invalidateMaterials(queryClient);
      onDone();
    } catch (error) {
      setFormError(
        applyApiError(form, error, {
          codes: { DUPLICATE_ITEM: ['name', 'materials.errors.DUPLICATE_ITEM'] },
          fields: { name: true, unit: true, packSize: true },
        }),
      );
    }
  });
  const text = (name: keyof ItemValues, opts: { autoFocus?: boolean; inputMode?: 'numeric' | 'decimal' } = {}) => (
    <FormField id={`item-${name}`} label={t(`materials.items.f.${name}`)} error={errors[name]}>
      <Input
        id={`item-${name}`}
        className="h-11"
        autoFocus={opts.autoFocus}
        inputMode={opts.inputMode}
        aria-invalid={!!errors[name]}
        {...form.register(name)}
      />
    </FormField>
  );
  return (
    <SheetForm
      title={item ? t('materials.items.editTitle', { name: item.name }) : t('materials.items.add')}
      formError={formError}
      submitting={isSubmitting}
      onSubmit={(e) => void onSubmit(e)}
      onCancel={onDone}
    >
      {text('name', { autoFocus: true })}
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="item-category" label={t('materials.items.category')}>
          <NativeSelect
            id="item-category"
            disabled={!!item}
            value={wCategory}
            onChange={(x) => form.setValue('category', x as ItemValues['category'])}
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(`materials.category.${c}`)}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        {text('spec')}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {text('unit')}
        {text('packSize', { inputMode: 'numeric' })}
        {text('gst', { inputMode: 'decimal' })}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="item-tracking" label={t('materials.items.tracking')}>
          <NativeSelect id="item-tracking" value={wTracking} onChange={(x) => form.setValue('tracking', x as ItemValues['tracking'])}>
            {TRACKING.map((c) => (
              <option key={c} value={c}>
                {t(`materials.tracking.${c}`)}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField id="item-ved" label={t('materials.items.f.ved')}>
          <NativeSelect id="item-ved" value={wVed} onChange={(x) => form.setValue('ved', x as ItemValues['ved'])}>
            <option value="">—</option>
            <option value="V">{t('materials.items.vedV')}</option>
            <option value="E">{t('materials.items.vedE')}</option>
            <option value="D">{t('materials.items.vedD')}</option>
          </NativeSelect>
        </FormField>
      </div>
      <FormField id="item-priceCap" label={t('materials.items.f.priceCap')} error={errors.priceCap}>
        <RupeeInput id="item-priceCap" aria-invalid={!!errors.priceCap} {...form.register('priceCap')} />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-3">
        {text('reorderLevel', { inputMode: 'numeric' })}
        {text('maxLevel', { inputMode: 'numeric' })}
        {text('safetyStock', { inputMode: 'numeric' })}
      </div>
    </SheetForm>
  );
}
