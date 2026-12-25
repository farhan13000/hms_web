import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQueryClient } from '@tanstack/react-query';
import { Plus, QrCode } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { z } from 'zod';
import { assetLabelsPdf, createAsset, useListAssets } from '@/api/generated/assets/assets';
import type { ListAssetsCriticality, ListAssetsStatus } from '@/api/generated/model';
import { Can } from '@/auth/Can';
import { DateText } from '@/components/hms/DateText';
import { PageHeader } from '@/components/hms/PageHeader';
import { RupeeInput } from '@/components/hms/RupeeInput';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { FormField } from '@/features/admin/masters/fields';
import { PrintPdfButton } from '@/features/billing/PrintButtons';
import { ListShell, NativeSelect, Pager } from '@/features/materials/shared';
import { applyApiError } from '@/lib/form-errors';
import { parseRupees } from '@/lib/rupees';
import { AssetBadge, AssetsTabs } from './shared';
import { ASSET_STATUSES, checklistLines, CRITICALITY, invalidateAssets } from './utils';

const PAGE = 25;
const MAX_LABELS = 60;

/** /assets: the equipment register. Tick rows to print QR labels (3 per row on A4). */
export function AssetsPage() {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'' | ListAssetsStatus>('');
  const [criticality, setCriticality] = useState<'' | ListAssetsCriticality>('');
  const [overdue, setOverdue] = useState(false);
  const [page, setPage] = useState(1);
  const [picked, setPicked] = useState<string[]>([]);
  const q = useListAssets(
    {
      search: search.trim().length >= 2 ? search.trim() : undefined,
      status: status || undefined,
      criticality: criticality || undefined,
      overdue: overdue ? 'true' : undefined,
      page,
      pageSize: PAGE,
    },
    { query: { placeholderData: keepPreviousData } },
  );
  const rows = q.data?.items ?? [];
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length < MAX_LABELS ? [...p, id] : p));
  const allPicked = rows.length > 0 && rows.every((r) => picked.includes(r.id));
  return (
    <div>
      <PageHeader
        title={t('assets.register.title')}
        description={t('assets.register.text')}
        actions={
          <div className="flex flex-wrap gap-2">
            {picked.length > 0 && (
              <PrintPdfButton
                load={() => assetLabelsPdf({ ids: picked.join(',') })}
                title={t('assets.register.labelsTitle')}
                label={t('assets.register.printLabels', { count: picked.length })}
              />
            )}
            <Can permission="assets.manage">
              <Button asChild className="min-h-11">
                <Link to="/assets/new">
                  <Plus aria-hidden />
                  {t('assets.register.add')}
                </Link>
              </Button>
            </Can>
          </div>
        }
      />
      <AssetsTabs />
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <div className="w-64">
          <label htmlFor="asset-search" className="text-sm font-medium">
            {t('assets.register.search')}
          </label>
          <Input
            id="asset-search"
            type="search"
            className="h-11"
            autoFocus
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <NativeSelect
          className="w-48"
          label={t('materials.common.status')}
          value={status}
          onChange={(v) => {
            setStatus(v as ListAssetsStatus | '');
            setPage(1);
          }}
        >
          <option value="">{t('materials.common.allStatuses')}</option>
          {ASSET_STATUSES.map((s) => (
            <option key={s} value={s}>
              {t(`assets.status.${s}`)}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          className="w-44"
          label={t('assets.f.criticality')}
          value={criticality}
          onChange={(v) => {
            setCriticality(v as ListAssetsCriticality | '');
            setPage(1);
          }}
        >
          <option value="">{t('materials.common.allStatuses')}</option>
          {CRITICALITY.map((c) => (
            <option key={c} value={c}>
              {t(`assets.criticality.${c}`)}
            </option>
          ))}
        </NativeSelect>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4"
            checked={overdue}
            onChange={(e) => {
              setOverdue(e.target.checked);
              setPage(1);
            }}
          />
          {t('assets.register.overdueOnly')}
        </label>
      </div>
      <ListShell isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} count={rows.length} empty={t('assets.register.empty')}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-12">
                <input
                  type="checkbox"
                  className="size-4"
                  aria-label={t('assets.register.pickAll')}
                  checked={allPicked}
                  onChange={() => setPicked((p) => (allPicked ? p.filter((x) => !rows.some((r) => r.id === x)) : [...new Set([...p, ...rows.map((r) => r.id)])].slice(0, MAX_LABELS)))}
                />
              </TableHead>
              <TableHead>{t('assets.f.tag')}</TableHead>
              <TableHead>{t('assets.f.name')}</TableHead>
              <TableHead>{t('assets.f.location')}</TableHead>
              <TableHead>{t('assets.f.criticality')}</TableHead>
              <TableHead>{t('assets.register.nextDue')}</TableHead>
              <TableHead>{t('materials.common.status')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((a) => (
              <TableRow key={a.id}>
                <TableCell>
                  <input type="checkbox" className="size-4" aria-label={t('assets.register.pick', { tag: a.tag })} checked={picked.includes(a.id)} onChange={() => toggle(a.id)} />
                </TableCell>
                <TableCell>
                  <Link className="font-mono underline underline-offset-2" to={`/assets/${a.id}`}>
                    {a.tag}
                  </Link>
                </TableCell>
                <TableCell>
                  {a.name}
                  <div className="text-xs text-muted-foreground">{[a.make, a.model, a.serialNo].filter(Boolean).join(' · ')}</div>
                </TableCell>
                <TableCell>{a.location ?? '—'}</TableCell>
                <TableCell>
                  <AssetBadge value={a.criticality} group="criticality" />
                </TableCell>
                <TableCell>
                  {a.nextDue ? <DateText value={a.nextDue} /> : '—'}
                  {a.overdue && <span className="ml-2 text-xs font-semibold text-red-700">{t('assets.register.overdue')}</span>}
                </TableCell>
                <TableCell>
                  <AssetBadge value={a.status} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pager page={page} pageSize={PAGE} total={q.data?.total ?? 0} onPage={setPage} />
      </ListShell>
      {picked.length > 0 && (
        <p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
          <QrCode aria-hidden className="size-4" />
          {t('assets.register.picked', { count: picked.length, max: MAX_LABELS })}
          <Button variant="link" className="min-h-11" onClick={() => setPicked([])}>
            {t('assets.register.clearPicked')}
          </Button>
        </p>
      )}
    </div>
  );
}

const planSchema = z.object({
  on: z.boolean(),
  months: z.string().trim(),
  nextDue: z.string(),
  checklist: z.string(),
});
const withPlan = (p: z.infer<typeof planSchema>) => !p.on || (/^[1-9]\d?$/.test(p.months) && Number(p.months) <= 60 && !!p.nextDue);

const assetSchema = z
  .object({
    name: z.string().trim().min(2, 'materials.validation.name'),
    assetType: z
      .string()
      .trim()
      .regex(/^[A-Za-z][A-Za-z0-9_]{1,39}$/, 'assets.validation.type'),
    make: z.string().trim(),
    model: z.string().trim(),
    serialNo: z.string().trim(),
    location: z.string().trim(),
    criticality: z.enum(CRITICALITY),
    cost: z
      .string()
      .trim()
      .refine((s) => !s || parseRupees(s) !== null, 'materials.validation.amount'),
    installedOn: z.string(),
    warrantyTo: z.string(),
    ppm: planSchema,
    cal: planSchema,
  })
  .refine((v) => withPlan(v.ppm), { path: ['ppm', 'months'], message: 'assets.validation.plan' })
  .refine((v) => withPlan(v.cal), { path: ['cal', 'months'], message: 'assets.validation.plan' });
type AssetValues = z.input<typeof assetSchema>;

/** /assets/new: add a device, with its PPM and calibration plans (critical devices should have both). */
export function AssetNewPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const blankPlan = { on: false, months: '6', nextDue: '', checklist: '' };
  const form = useForm<AssetValues, unknown, z.output<typeof assetSchema>>({
    resolver: zodResolver(assetSchema),
    defaultValues: {
      name: '',
      assetType: '',
      make: '',
      model: '',
      serialNo: '',
      location: '',
      criticality: 'NORMAL',
      cost: '',
      installedOn: '',
      warrantyTo: '',
      ppm: { ...blankPlan, on: true },
      cal: { ...blankPlan, months: '12' },
    },
  });
  const { errors, isSubmitting } = form.formState;
  const criticality = useWatch({ control: form.control, name: 'criticality' });
  const ppmOn = useWatch({ control: form.control, name: 'ppm.on' });
  const calOn = useWatch({ control: form.control, name: 'cal.on' });
  const onSubmit = form.handleSubmit(async (v) => {
    setFormError(null);
    const plans = (
      [
        ['PPM', v.ppm],
        ['CALIBRATION', v.cal],
      ] as const
    )
      .filter(([, p]) => p.on)
      .map(([kind, p]) => ({ kind, months: Number(p.months), nextDue: p.nextDue, checklist: checklistLines(p.checklist) }));
    const opt = (s: string) => (s ? s : undefined);
    try {
      const asset = await createAsset({
        name: v.name,
        assetType: v.assetType.toUpperCase(),
        make: opt(v.make),
        model: opt(v.model),
        serialNo: opt(v.serialNo),
        location: opt(v.location),
        criticality: v.criticality,
        cost: v.cost ? parseRupees(v.cost)! : undefined,
        installedOn: opt(v.installedOn),
        warrantyTo: opt(v.warrantyTo),
        plans,
      });
      await invalidateAssets(queryClient);
      void navigate(`/assets/${asset.id}`);
    } catch (error) {
      setFormError(applyApiError(form, error, { fields: { name: true, assetType: true, serialNo: true } }));
    }
  });
  const text = (name: 'name' | 'assetType' | 'make' | 'model' | 'serialNo' | 'location', extra: { autoFocus?: boolean; hint?: string; mono?: boolean } = {}) => (
    <FormField id={`asset-${name}`} label={t(`assets.f.${name}`)} error={errors[name]} hint={extra.hint}>
      <Input id={`asset-${name}`} className={extra.mono ? 'h-11 font-mono uppercase' : 'h-11'} autoFocus={extra.autoFocus} {...form.register(name)} />
    </FormField>
  );
  const plan = (key: 'ppm' | 'cal', on: boolean) => (
    <fieldset className="rounded-md border p-3">
      <legend className="px-1">
        <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
          <input type="checkbox" className="size-4" {...form.register(`${key}.on`)} />
          {t(`assets.plan.${key}`)}
        </label>
      </legend>
      {on && (
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField id={`${key}-months`} label={t('assets.plan.months')} error={errors[key]?.months}>
            <Input id={`${key}-months`} className="h-11" inputMode="numeric" {...form.register(`${key}.months`)} />
          </FormField>
          <FormField id={`${key}-due`} label={t('assets.plan.nextDue')}>
            <Input id={`${key}-due`} type="date" className="h-11" {...form.register(`${key}.nextDue`)} />
          </FormField>
          <div className="sm:col-span-2">
            <FormField id={`${key}-check`} label={t('assets.plan.checklist')} hint={t('assets.plan.checklistHint')}>
              <Textarea id={`${key}-check`} rows={3} {...form.register(`${key}.checklist`)} />
            </FormField>
          </div>
        </div>
      )}
    </fieldset>
  );
  return (
    <div>
      <PageHeader title={t('assets.register.add')} description={t('assets.register.addText')} />
      <AssetsTabs />
      <form onSubmit={(e) => void onSubmit(e)} noValidate className="max-w-3xl space-y-4">
        {formError && (
          <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
            {formError}
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          {text('name', { autoFocus: true })}
          {text('assetType', { hint: t('assets.f.assetTypeHint'), mono: true })}
          {text('make')}
          {text('model')}
          {text('serialNo')}
          {text('location')}
          <FormField id="asset-criticality" label={t('assets.f.criticality')}>
            <NativeSelect id="asset-criticality" value={criticality} onChange={(v) => form.setValue('criticality', v as AssetValues['criticality'])}>
              {CRITICALITY.map((c) => (
                <option key={c} value={c}>
                  {t(`assets.criticality.${c}`)}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField id="asset-cost" label={t('assets.f.cost')} error={errors.cost}>
            <RupeeInput id="asset-cost" {...form.register('cost')} />
          </FormField>
          <FormField id="asset-installed" label={t('assets.f.installedOn')}>
            <Input id="asset-installed" type="date" className="h-11" {...form.register('installedOn')} />
          </FormField>
          <FormField id="asset-warranty" label={t('assets.f.warrantyTo')}>
            <Input id="asset-warranty" type="date" className="h-11" {...form.register('warrantyTo')} />
          </FormField>
        </div>
        {plan('ppm', ppmOn)}
        {plan('cal', calOn)}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" className="min-h-11" onClick={() => void navigate(-1)}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" className="min-h-11" disabled={isSubmitting}>
            {isSubmitting ? t('common.saving') : t('assets.register.save')}
          </Button>
        </div>
      </form>
    </div>
  );
}
