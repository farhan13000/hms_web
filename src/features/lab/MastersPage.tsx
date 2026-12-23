import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useId, useState } from 'react';
import { useForm, useWatch, type FieldValues, type Path, type UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  useAddLabRange,
  useCreateLabAnalyzer,
  useCreateLabPanel,
  useCreateLabQcMaterial,
  useCreateLabTest,
  useListLabAnalyzers,
  useListLabPanels,
  useListLabQcMaterials,
  useListLabTests,
  useUpdateLabAnalyzer,
  useUpdateLabPanel,
  useUpdateLabQcMaterial,
  useUpdateLabRange,
  useUpdateLabTest,
} from '@/api/generated/lab/lab';
import { useListServices } from '@/api/generated/masters-services/masters-services';
import type {
  CreateLabAnalyzerBodyDepartment,
  CreateLabTestBody,
  CreateLabTestBodyContainer,
  CreateLabTestBodyDepartment,
  CreateLabTestBodySampleType,
  LabAnalyzer,
  LabPanel,
  LabQcMaterial,
  LabTest,
} from '@/api/generated/model';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { FormField } from '@/features/admin/masters/fields';
import { FormDialog } from '@/features/ip-pharmacy/components';
import { NativeSelect } from '@/features/patients/fields';
import { cn } from '@/lib/utils';
import { LabNav } from './components';
import {
  analyzerSchema,
  panelSchema,
  qcMaterialSchema,
  rangeSchema,
  testSchema,
  type AnalyzerForm,
  type PanelForm,
  type QcMaterialForm,
  type RangeForm,
  type TestForm,
} from './schemas';
import { DEPARTMENTS, DRAW_ORDER, invalidateLab, labErrorText, materialLabel, referenceText } from './utils';

const SAMPLE_TYPES = [
  'WHOLE_BLOOD',
  'SERUM',
  'PLASMA',
  'URINE',
  'STOOL',
  'CSF',
  'FLUID',
  'SWAB',
  'OTHER',
] as const;
const TABS = ['tests', 'panels', 'analyzers', 'qc'] as const;
type Tab = (typeof TABS)[number];

/** "" → null, else the number ("6,5" is read as 6.5). The form has already checked it is a number. */
const num = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')));

/**
 * /lab/masters: the lab's master data: tests with their reference intervals, panels / profiles, analyzers and QC
 * materials. A test or panel is billed through the service it is linked to (its rate comes from the rate list).
 */
export function MastersPage() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<Tab>('tests');
  return (
    <div className="space-y-4">
      <PageHeader title={t('lab.masters.title')} description={t('lab.masters.description')} />
      <LabNav />
      <div role="tablist" aria-label={t('lab.masters.title')} className="flex flex-wrap gap-1 border-b">
        {TABS.map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={cn(
              'inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-medium',
              tab === k ? 'border-primary' : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {t(`lab.masters.tabs.${k}`)}
          </button>
        ))}
      </div>
      {tab === 'tests' && <TestsTab />}
      {tab === 'panels' && <PanelsTab />}
      {tab === 'analyzers' && <AnalyzersTab />}
      {tab === 'qc' && <QcMaterialsTab />}
    </div>
  );
}

/** A checkbox field bound to a boolean form value. */
function BoolField<T extends FieldValues>({
  form,
  name,
  label,
}: {
  form: UseFormReturn<T>;
  name: Path<T>;
  label: string;
}) {
  const id = useId();
  const checked = useWatch({ control: form.control, name }) as boolean;
  return (
    <label htmlFor={id} className="flex min-h-11 items-center gap-2 text-sm">
      <Checkbox
        id={id}
        className="size-5"
        checked={checked}
        onCheckedChange={(v) => form.setValue(name, (v === true) as never, { shouldDirty: true })}
      />
      {label}
    </label>
  );
}

/** Picks the billing service (rate list entry) a test or panel is charged under; typing narrows the list. */
function ServicePicker({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const services = useListServices({ search: search || undefined, active: 'true', pageSize: 50 });
  const items = services.data?.items ?? [];
  return (
    <div className="flex gap-2">
      <Input
        type="search"
        className="h-11 w-40"
        aria-label={t('lab.masters.serviceSearch')}
        placeholder={t('lab.masters.serviceSearch')}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <NativeSelect
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        emptyLabel={t('lab.masters.noService')}
        options={items.map((s) => [s.id, `${s.code} · ${s.name}`])}
      />
    </div>
  );
}

function TestsTab() {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<LabTest | 'new' | null>(null);
  const tests = useListLabTests({ includeInactive: 'true', ...(search ? { search } : {}) });
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap justify-between gap-2">
        <Input
          type="search"
          className="h-11 max-w-sm"
          aria-label={t('lab.search')}
          placeholder={t('lab.search')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Button className="min-h-11" onClick={() => setEditing('new')}>
          <Plus aria-hidden />
          {t('lab.masters.newTest')}
        </Button>
      </div>
      {tests.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : tests.isError ? (
        <ErrorState error={tests.error} onRetry={() => void tests.refetch()} />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('lab.masters.code')}</TableHead>
              <TableHead>{t('lab.masters.name')}</TableHead>
              <TableHead>{t('lab.department.label')}</TableHead>
              <TableHead>{t('lab.masters.tube')}</TableHead>
              <TableHead>{t('lab.masters.ranges')}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {tests.data.map((x) => (
              <TableRow key={x.id} className={cn(!x.isActive && 'text-muted-foreground')}>
                <TableCell className="font-mono">{x.code}</TableCell>
                <TableCell>
                  {x.name} {x.unit && <span className="text-xs text-muted-foreground">({x.unit})</span>}
                  {!x.isActive && <StatusBadge tone="neutral">{t('lab.masters.inactive')}</StatusBadge>}
                </TableCell>
                <TableCell>{t(`lab.department.${x.department}`)}</TableCell>
                <TableCell>{t(`lab.container.${x.container}`)}</TableCell>
                <TableCell className="text-xs">
                  {x.ranges
                    .filter((r) => r.isActive)
                    .map((r) => `${r.sex} ${referenceText(r.low, r.high, r.text)}`)
                    .join('; ')}
                </TableCell>
                <TableCell className="text-right">
                  <Button variant="outline" className="min-h-11" onClick={() => setEditing(x)}>
                    {t('lab.masters.edit')}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {editing && <TestDialog test={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </section>
  );
}

const testDefaults = (x: LabTest | null): TestForm => ({
  code: x?.code ?? '',
  name: x?.name ?? '',
  department: x?.department ?? '',
  sampleType: x?.sampleType ?? '',
  container: x?.container ?? '',
  unit: x?.unit ?? '',
  resultType: x?.resultType ?? 'NUMERIC',
  options: x?.options.join(', ') ?? '',
  formula: x?.formula ?? '',
  decimals: String(x?.decimals ?? 1),
  amrLow: x?.amrLow === null || x?.amrLow === undefined ? '' : String(x.amrLow),
  amrHigh: x?.amrHigh === null || x?.amrHigh === undefined ? '' : String(x.amrHigh),
  tatStatMin: String(x?.tatStatMin ?? 60),
  tatRoutineMin: String(x?.tatRoutineMin ?? 240),
  serviceId: x?.service?.id ?? '',
  autoVerify: x?.autoVerify ?? false,
  nablScope: x?.nablScope ?? false,
  isActive: x?.isActive ?? true,
});

function TestDialog({ test, onClose }: { test: LabTest | null; onClose: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const id = useId();
  const create = useCreateLabTest();
  const update = useUpdateLabTest();
  const form = useForm<TestForm>({ resolver: zodResolver(testSchema), defaultValues: testDefaults(test) });
  const { errors } = form.formState;
  const resultType = useWatch({ control: form.control, name: 'resultType' });
  const serviceId = useWatch({ control: form.control, name: 'serviceId' });
  const [error, setError] = useState<string>();
  const submit = form.handleSubmit((v) => {
    const body = {
      name: v.name,
      department: v.department as CreateLabTestBodyDepartment,
      sampleType: v.sampleType as CreateLabTestBodySampleType,
      container: v.container as CreateLabTestBodyContainer,
      unit: v.unit || null,
      resultType: v.resultType,
      options:
        v.resultType === 'OPTION'
          ? v.options
              .split(',')
              .map((o) => o.trim())
              .filter(Boolean)
          : [],
      formula: v.resultType === 'FORMULA' ? v.formula || null : null,
      decimals: Number(v.decimals),
      amrLow: num(v.amrLow),
      amrHigh: num(v.amrHigh),
      tatStatMin: Number(v.tatStatMin),
      tatRoutineMin: Number(v.tatRoutineMin),
      serviceId: v.serviceId || null,
      autoVerify: v.autoVerify,
      nablScope: v.nablScope,
    } satisfies Omit<CreateLabTestBody, 'code'>;
    const done = {
      onSuccess: () => {
        toast.success(t('lab.masters.saved'));
        void invalidateLab(queryClient);
        onClose();
      },
      onError: (e: unknown) => setError(labErrorText(t, e)),
    };
    if (test) update.mutate({ id: test.id, data: { ...body, isActive: v.isActive } }, done);
    else create.mutate({ data: { ...body, code: v.code } }, done);
  });
  return (
    <FormDialog
      open
      wide
      onOpenChange={(v) => !v && onClose()}
      title={test ? t('lab.masters.editTest', { code: test.code }) : t('lab.masters.newTest')}
      submitLabel={t('common.save')}
      pending={create.isPending || update.isPending}
      onSubmit={() => void submit()}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <FormField id={`${id}-code`} label={t('lab.masters.code')} error={errors.code}>
          <Input
            id={`${id}-code`}
            className="h-11 font-mono"
            disabled={!!test}
            autoFocus={!test}
            {...form.register('code')}
          />
        </FormField>
        <div className="sm:col-span-2">
          <FormField id={`${id}-name`} label={t('lab.masters.name')} error={errors.name}>
            <Input id={`${id}-name`} className="h-11" {...form.register('name')} />
          </FormField>
        </div>
        <FormField id={`${id}-dep`} label={t('lab.department.label')} error={errors.department}>
          <NativeSelect
            id={`${id}-dep`}
            emptyLabel={t('lab.choose')}
            options={DEPARTMENTS.map((d) => [d, t(`lab.department.${d}`)])}
            {...form.register('department')}
          />
        </FormField>
        <FormField id={`${id}-st`} label={t('lab.masters.sampleType')} error={errors.sampleType}>
          <NativeSelect
            id={`${id}-st`}
            emptyLabel={t('lab.choose')}
            options={SAMPLE_TYPES.map((s) => [s, t(`lab.sampleType.${s}`)])}
            {...form.register('sampleType')}
          />
        </FormField>
        <FormField id={`${id}-ct`} label={t('lab.masters.tube')} error={errors.container}>
          <NativeSelect
            id={`${id}-ct`}
            emptyLabel={t('lab.choose')}
            options={DRAW_ORDER.map((c) => [c, t(`lab.container.${c}`)])}
            {...form.register('container')}
          />
        </FormField>
        <FormField id={`${id}-rt`} label={t('lab.masters.resultType')} error={errors.resultType}>
          <NativeSelect
            id={`${id}-rt`}
            options={(['NUMERIC', 'TEXT', 'OPTION', 'FORMULA'] as const).map((r) => [
              r,
              t(`lab.resultType.${r}`),
            ])}
            {...form.register('resultType')}
          />
        </FormField>
        <FormField id={`${id}-unit`} label={t('lab.bench.unit')} error={errors.unit}>
          <Input id={`${id}-unit`} className="h-11" {...form.register('unit')} />
        </FormField>
        <FormField id={`${id}-dec`} label={t('lab.masters.decimals')} error={errors.decimals}>
          <Input id={`${id}-dec`} className="h-11" inputMode="numeric" {...form.register('decimals')} />
        </FormField>
        {resultType === 'OPTION' && (
          <div className="sm:col-span-3">
            <FormField
              id={`${id}-opt`}
              label={t('lab.masters.options')}
              hint={t('lab.masters.optionsHint')}
              error={errors.options}
            >
              <Input id={`${id}-opt`} className="h-11" {...form.register('options')} />
            </FormField>
          </div>
        )}
        {resultType === 'FORMULA' && (
          <div className="sm:col-span-3">
            <FormField
              id={`${id}-f`}
              label={t('lab.masters.formula')}
              hint={t('lab.masters.formulaHint')}
              error={errors.formula}
            >
              <Input id={`${id}-f`} className="h-11 font-mono" {...form.register('formula')} />
            </FormField>
          </div>
        )}
        <FormField id={`${id}-al`} label={t('lab.masters.amrLow')} error={errors.amrLow}>
          <Input id={`${id}-al`} className="h-11" inputMode="decimal" {...form.register('amrLow')} />
        </FormField>
        <FormField id={`${id}-ah`} label={t('lab.masters.amrHigh')} error={errors.amrHigh}>
          <Input id={`${id}-ah`} className="h-11" inputMode="decimal" {...form.register('amrHigh')} />
        </FormField>
        <div />
        <FormField id={`${id}-ts`} label={t('lab.masters.tatStat')} error={errors.tatStatMin}>
          <Input id={`${id}-ts`} className="h-11" inputMode="numeric" {...form.register('tatStatMin')} />
        </FormField>
        <FormField id={`${id}-tr`} label={t('lab.masters.tatRoutine')} error={errors.tatRoutineMin}>
          <Input id={`${id}-tr`} className="h-11" inputMode="numeric" {...form.register('tatRoutineMin')} />
        </FormField>
        <div />
        <div className="sm:col-span-3">
          <FormField
            id={`${id}-svc`}
            label={t('lab.masters.service')}
            hint={test?.service ? `${test.service.code} · ${test.service.name}` : undefined}
          >
            <ServicePicker
              id={`${id}-svc`}
              value={serviceId}
              onChange={(v) => form.setValue('serviceId', v)}
            />
          </FormField>
        </div>
      </div>
      <div className="flex flex-wrap gap-4">
        <BoolField form={form} name="autoVerify" label={t('lab.masters.autoVerify')} />
        <BoolField form={form} name="nablScope" label={t('lab.masters.nabl')} />
        {test && <BoolField form={form} name="isActive" label={t('lab.masters.active')} />}
      </div>
      {test && <RangesEditor test={test} />}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </FormDialog>
  );
}

const RANGE_EMPTY: RangeForm = {
  sex: 'ANY',
  ageFrom: '',
  ageTo: '',
  low: '',
  high: '',
  criticalLow: '',
  criticalHigh: '',
  text: '',
};
const ageText = (days: number | null) => (days === null ? '' : String(Math.round((days / 365.25) * 10) / 10));

/** The test's reference intervals: active ones listed (each can be retired), a row to add a new one. */
function RangesEditor({ test }: { test: LabTest }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const id = useId();
  const add = useAddLabRange();
  const retire = useUpdateLabRange();
  const form = useForm<RangeForm>({ resolver: zodResolver(rangeSchema), defaultValues: RANGE_EMPTY });
  const { errors } = form.formState;
  const save = form.handleSubmit((v) => {
    const years = (s: string) => (num(s) === null ? null : Math.round(num(s)! * 365.25));
    add.mutate(
      {
        id: test.id,
        data: {
          sex: v.sex,
          ageFromDays: years(v.ageFrom),
          ageToDays: years(v.ageTo),
          low: num(v.low),
          high: num(v.high),
          criticalLow: num(v.criticalLow),
          criticalHigh: num(v.criticalHigh),
          text: v.text || null,
        },
      },
      {
        onSuccess: () => {
          toast.success(t('lab.masters.rangeAdded'));
          form.reset(RANGE_EMPTY);
          void invalidateLab(queryClient);
        },
        onError: (e) => toast.error(labErrorText(t, e)),
      },
    );
  });
  const active = test.ranges.filter((r) => r.isActive);
  return (
    <fieldset className="space-y-2 rounded-md border p-3">
      <legend className="px-1 text-sm font-semibold">{t('lab.masters.ranges')}</legend>
      {active.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('lab.masters.noRanges')}</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {active.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {t(`lab.sex.${r.sex}`)} ·{' '}
                {t('lab.masters.ageBand', {
                  from: ageText(r.ageFromDays) || '0',
                  to: ageText(r.ageToDays) || '∞',
                })}{' '}
                · {referenceText(r.low, r.high, r.text)}
                {(r.criticalLow !== null || r.criticalHigh !== null) &&
                  ` · ${t('lab.masters.critical')}: ${r.criticalLow ?? '–'} / ${r.criticalHigh ?? '–'}`}
                {r.condition && ` · ${t(`lab.condition.${r.condition}`)}`}
              </span>
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                disabled={retire.isPending}
                onClick={() =>
                  retire.mutate(
                    { id: r.id, data: { isActive: false } },
                    {
                      onSuccess: () => void invalidateLab(queryClient),
                      onError: (e) => toast.error(labErrorText(t, e)),
                    },
                  )
                }
              >
                {t('lab.masters.retire')}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="grid gap-2 sm:grid-cols-4">
        <FormField id={`${id}-sex`} label={t('lab.masters.sex')}>
          <NativeSelect
            id={`${id}-sex`}
            options={(['ANY', 'M', 'F'] as const).map((s) => [s, t(`lab.sex.${s}`)])}
            {...form.register('sex')}
          />
        </FormField>
        <FormField id={`${id}-af`} label={t('lab.masters.ageFrom')} error={errors.ageFrom}>
          <Input id={`${id}-af`} className="h-11" inputMode="decimal" {...form.register('ageFrom')} />
        </FormField>
        <FormField id={`${id}-at`} label={t('lab.masters.ageTo')} error={errors.ageTo}>
          <Input id={`${id}-at`} className="h-11" inputMode="decimal" {...form.register('ageTo')} />
        </FormField>
        <FormField id={`${id}-tx`} label={t('lab.masters.rangeText')} error={errors.text}>
          <Input id={`${id}-tx`} className="h-11" {...form.register('text')} />
        </FormField>
        <FormField id={`${id}-lo`} label={t('lab.masters.low')} error={errors.low}>
          <Input id={`${id}-lo`} className="h-11" inputMode="decimal" {...form.register('low')} />
        </FormField>
        <FormField id={`${id}-hi`} label={t('lab.masters.high')} error={errors.high}>
          <Input id={`${id}-hi`} className="h-11" inputMode="decimal" {...form.register('high')} />
        </FormField>
        <FormField id={`${id}-cl`} label={t('lab.masters.criticalLow')} error={errors.criticalLow}>
          <Input id={`${id}-cl`} className="h-11" inputMode="decimal" {...form.register('criticalLow')} />
        </FormField>
        <FormField id={`${id}-ch`} label={t('lab.masters.criticalHigh')} error={errors.criticalHigh}>
          <Input id={`${id}-ch`} className="h-11" inputMode="decimal" {...form.register('criticalHigh')} />
        </FormField>
      </div>
      <Button
        type="button"
        variant="outline"
        className="min-h-11"
        disabled={add.isPending}
        onClick={() => void save()}
      >
        <Plus aria-hidden />
        {t('lab.masters.addRange')}
      </Button>
    </fieldset>
  );
}

function PanelsTab() {
  const { t } = useTranslation();
  const panels = useListLabPanels({ includeInactive: 'true' });
  const [editing, setEditing] = useState<LabPanel | 'new' | null>(null);
  return (
    <section className="space-y-3">
      <div className="flex justify-end">
        <Button className="min-h-11" onClick={() => setEditing('new')}>
          <Plus aria-hidden />
          {t('lab.masters.newPanel')}
        </Button>
      </div>
      {panels.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : panels.isError ? (
        <ErrorState error={panels.error} onRetry={() => void panels.refetch()} />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('lab.masters.code')}</TableHead>
              <TableHead>{t('lab.masters.name')}</TableHead>
              <TableHead>{t('lab.order.tests')}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {panels.data.map((p) => (
              <TableRow key={p.id} className={cn(!p.isActive && 'text-muted-foreground')}>
                <TableCell className="font-mono">{p.code}</TableCell>
                <TableCell>
                  {p.name} · {t(`lab.panelType.${p.type}`)}
                  {!p.isActive && <StatusBadge tone="neutral">{t('lab.masters.inactive')}</StatusBadge>}
                </TableCell>
                <TableCell className="text-xs">{p.tests.map((x) => x.code).join(', ')}</TableCell>
                <TableCell className="text-right">
                  <Button variant="outline" className="min-h-11" onClick={() => setEditing(p)}>
                    {t('lab.masters.edit')}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {editing && <PanelDialog panel={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </section>
  );
}

function PanelDialog({ panel, onClose }: { panel: LabPanel | null; onClose: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const id = useId();
  const tests = useListLabTests();
  const create = useCreateLabPanel();
  const update = useUpdateLabPanel();
  const [error, setError] = useState<string>();
  const form = useForm<PanelForm>({
    resolver: zodResolver(panelSchema),
    defaultValues: {
      code: panel?.code ?? '',
      name: panel?.name ?? '',
      type: panel?.type ?? 'PANEL',
      serviceId: panel?.service?.id ?? '',
      testIds: panel?.tests.map((x) => x.id) ?? [],
      isActive: panel?.isActive ?? true,
    },
  });
  const { errors } = form.formState;
  const testIds = useWatch({ control: form.control, name: 'testIds' });
  const serviceId = useWatch({ control: form.control, name: 'serviceId' });
  const submit = form.handleSubmit((v) => {
    const done = {
      onSuccess: () => {
        toast.success(t('lab.masters.saved'));
        void invalidateLab(queryClient);
        onClose();
      },
      onError: (e: unknown) => setError(labErrorText(t, e)),
    };
    if (panel)
      update.mutate(
        {
          id: panel.id,
          data: { name: v.name, serviceId: v.serviceId || null, testIds: v.testIds, isActive: v.isActive },
        },
        done,
      );
    else
      create.mutate(
        {
          data: {
            code: v.code,
            name: v.name,
            type: v.type,
            serviceId: v.serviceId || null,
            testIds: v.testIds,
          },
        },
        done,
      );
  });
  const toggle = (testId: string, on: boolean) =>
    form.setValue('testIds', on ? [...testIds, testId] : testIds.filter((x) => x !== testId), {
      shouldValidate: true,
    });
  return (
    <FormDialog
      open
      wide
      onOpenChange={(v) => !v && onClose()}
      title={panel ? t('lab.masters.editPanel', { code: panel.code }) : t('lab.masters.newPanel')}
      submitLabel={t('common.save')}
      pending={create.isPending || update.isPending}
      onSubmit={() => void submit()}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <FormField id={`${id}-code`} label={t('lab.masters.code')} error={errors.code}>
          <Input id={`${id}-code`} className="h-11 font-mono" disabled={!!panel} {...form.register('code')} />
        </FormField>
        <FormField id={`${id}-name`} label={t('lab.masters.name')} error={errors.name}>
          <Input id={`${id}-name`} className="h-11" {...form.register('name')} />
        </FormField>
        <FormField id={`${id}-type`} label={t('lab.masters.panelType')}>
          <NativeSelect
            id={`${id}-type`}
            disabled={!!panel}
            options={(['PANEL', 'PROFILE'] as const).map((p) => [p, t(`lab.panelType.${p}`)])}
            {...form.register('type')}
          />
        </FormField>
        <div className="sm:col-span-3">
          <FormField id={`${id}-svc`} label={t('lab.masters.service')}>
            <ServicePicker
              id={`${id}-svc`}
              value={serviceId}
              onChange={(v) => form.setValue('serviceId', v)}
            />
          </FormField>
        </div>
      </div>
      <fieldset className="space-y-1">
        <legend className="text-sm font-semibold">{t('lab.order.tests')}</legend>
        {errors.testIds && <p className="text-sm text-destructive">{t('lab.errors.form.tests')}</p>}
        <div className="grid max-h-60 gap-1 overflow-y-auto sm:grid-cols-3">
          {(tests.data ?? []).map((x) => (
            <label key={x.id} className="flex min-h-11 items-center gap-2 text-sm">
              <Checkbox
                className="size-5"
                checked={testIds.includes(x.id)}
                onCheckedChange={(v) => toggle(x.id, v === true)}
              />
              {x.code} · {x.name}
            </label>
          ))}
        </div>
      </fieldset>
      {panel && <BoolField form={form} name="isActive" label={t('lab.masters.active')} />}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </FormDialog>
  );
}

function AnalyzersTab() {
  const { t } = useTranslation();
  const analyzers = useListLabAnalyzers();
  const [editing, setEditing] = useState<LabAnalyzer | 'new' | null>(null);
  return (
    <section className="space-y-3">
      <div className="flex justify-end">
        <Button className="min-h-11" onClick={() => setEditing('new')}>
          <Plus aria-hidden />
          {t('lab.masters.newAnalyzer')}
        </Button>
      </div>
      {analyzers.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : analyzers.isError ? (
        <ErrorState error={analyzers.error} onRetry={() => void analyzers.refetch()} />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('lab.masters.code')}</TableHead>
              <TableHead>{t('lab.masters.name')}</TableHead>
              <TableHead>{t('lab.department.label')}</TableHead>
              <TableHead>{t('lab.masters.status')}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {analyzers.data.map((a) => (
              <TableRow key={a.id} className={cn(!a.isActive && 'text-muted-foreground')}>
                <TableCell className="font-mono">{a.code}</TableCell>
                <TableCell>{a.name}</TableCell>
                <TableCell>{t(`lab.department.${a.department}`)}</TableCell>
                <TableCell>
                  <StatusBadge tone={a.status === 'ONLINE' ? 'success' : 'warning'}>
                    {t(`lab.analyzerStatus.${a.status}`)}
                  </StatusBadge>
                  {a.qcLocks.length > 0 && (
                    <StatusBadge tone="danger">
                      {t('lab.masters.qcLocks', { count: a.qcLocks.length })}
                    </StatusBadge>
                  )}
                </TableCell>
                <TableCell className="text-right">
                  <Button variant="outline" className="min-h-11" onClick={() => setEditing(a)}>
                    {t('lab.masters.edit')}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {editing && (
        <AnalyzerDialog analyzer={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
    </section>
  );
}

function AnalyzerDialog({ analyzer, onClose }: { analyzer: LabAnalyzer | null; onClose: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const id = useId();
  const create = useCreateLabAnalyzer();
  const update = useUpdateLabAnalyzer();
  const [error, setError] = useState<string>();
  const form = useForm<AnalyzerForm>({
    resolver: zodResolver(analyzerSchema),
    defaultValues: {
      code: analyzer?.code ?? '',
      name: analyzer?.name ?? '',
      department: analyzer?.department ?? '',
      status: analyzer?.status ?? 'ONLINE',
      isActive: analyzer?.isActive ?? true,
    },
  });
  const { errors } = form.formState;
  const submit = form.handleSubmit((v) => {
    const done = {
      onSuccess: () => {
        toast.success(t('lab.masters.saved'));
        void invalidateLab(queryClient);
        onClose();
      },
      onError: (e: unknown) => setError(labErrorText(t, e)),
    };
    if (analyzer)
      update.mutate(
        { id: analyzer.id, data: { name: v.name, status: v.status, isActive: v.isActive } },
        done,
      );
    else
      create.mutate(
        { data: { code: v.code, name: v.name, department: v.department as CreateLabAnalyzerBodyDepartment } },
        done,
      );
  });
  return (
    <FormDialog
      open
      onOpenChange={(v) => !v && onClose()}
      title={analyzer ? t('lab.masters.editAnalyzer', { code: analyzer.code }) : t('lab.masters.newAnalyzer')}
      submitLabel={t('common.save')}
      pending={create.isPending || update.isPending}
      onSubmit={() => void submit()}
    >
      <FormField id={`${id}-code`} label={t('lab.masters.code')} error={errors.code}>
        <Input
          id={`${id}-code`}
          className="h-11 font-mono"
          disabled={!!analyzer}
          {...form.register('code')}
        />
      </FormField>
      <FormField id={`${id}-name`} label={t('lab.masters.name')} error={errors.name}>
        <Input id={`${id}-name`} className="h-11" {...form.register('name')} />
      </FormField>
      <FormField id={`${id}-dep`} label={t('lab.department.label')} error={errors.department}>
        <NativeSelect
          id={`${id}-dep`}
          disabled={!!analyzer}
          emptyLabel={t('lab.choose')}
          options={DEPARTMENTS.map((d) => [d, t(`lab.department.${d}`)])}
          {...form.register('department')}
        />
      </FormField>
      {analyzer && (
        <>
          <FormField id={`${id}-st`} label={t('lab.masters.status')}>
            <NativeSelect
              id={`${id}-st`}
              options={(['ONLINE', 'OFFLINE', 'SERVICE'] as const).map((s) => [
                s,
                t(`lab.analyzerStatus.${s}`),
              ])}
              {...form.register('status')}
            />
          </FormField>
          <BoolField form={form} name="isActive" label={t('lab.masters.active')} />
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </FormDialog>
  );
}

function QcMaterialsTab() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const materials = useListLabQcMaterials({ includeInactive: 'true' });
  const update = useUpdateLabQcMaterial();
  const [adding, setAdding] = useState(false);
  return (
    <section className="space-y-3">
      <div className="flex justify-end">
        <Button className="min-h-11" onClick={() => setAdding(true)}>
          <Plus aria-hidden />
          {t('lab.masters.newMaterial')}
        </Button>
      </div>
      {materials.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : materials.isError ? (
        <ErrorState error={materials.error} onRetry={() => void materials.refetch()} />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('lab.qc.material')}</TableHead>
              <TableHead>{t('lab.masters.meanSd')}</TableHead>
              <TableHead>{t('lab.masters.expiry')}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {materials.data.map((m: LabQcMaterial) => (
              <TableRow key={m.id} className={cn(!m.isActive && 'text-muted-foreground')}>
                <TableCell>{materialLabel(m)}</TableCell>
                <TableCell className="font-mono">
                  {m.mean} ± {m.sd}
                </TableCell>
                <TableCell>{m.expiry ?? '—'}</TableCell>
                <TableCell className="text-right">
                  <Button
                    variant="outline"
                    className="min-h-11"
                    disabled={update.isPending}
                    onClick={() =>
                      update.mutate(
                        { id: m.id, data: { isActive: !m.isActive } },
                        {
                          onSuccess: () => void invalidateLab(queryClient),
                          onError: (e) => toast.error(labErrorText(t, e)),
                        },
                      )
                    }
                  >
                    {m.isActive ? t('lab.masters.retire') : t('lab.masters.reactivate')}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {adding && <QcMaterialDialog onClose={() => setAdding(false)} />}
    </section>
  );
}

function QcMaterialDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const id = useId();
  const analyzers = useListLabAnalyzers();
  const tests = useListLabTests();
  const create = useCreateLabQcMaterial();
  const [error, setError] = useState<string>();
  const form = useForm<QcMaterialForm>({
    resolver: zodResolver(qcMaterialSchema),
    defaultValues: { analyzerId: '', testId: '', lot: '', level: '1', expiry: '', mean: '', sd: '' },
  });
  const { errors } = form.formState;
  const submit = form.handleSubmit((v) =>
    create.mutate(
      {
        data: {
          analyzerId: v.analyzerId,
          testId: v.testId,
          lot: v.lot,
          level: Number(v.level),
          expiry: v.expiry || null,
          mean: Number(v.mean),
          sd: Number(v.sd),
        },
      },
      {
        onSuccess: () => {
          toast.success(t('lab.masters.saved'));
          void invalidateLab(queryClient);
          onClose();
        },
        onError: (e) => setError(labErrorText(t, e)),
      },
    ),
  );
  return (
    <FormDialog
      open
      onOpenChange={(v) => !v && onClose()}
      title={t('lab.masters.newMaterial')}
      submitLabel={t('common.save')}
      pending={create.isPending}
      onSubmit={() => void submit()}
    >
      <FormField id={`${id}-an`} label={t('lab.masters.analyzer')} error={errors.analyzerId}>
        <NativeSelect
          id={`${id}-an`}
          emptyLabel={t('lab.choose')}
          options={(analyzers.data ?? [])
            .filter((a) => a.isActive)
            .map((a) => [a.id, `${a.code} · ${a.name}`])}
          {...form.register('analyzerId')}
        />
      </FormField>
      <FormField id={`${id}-te`} label={t('lab.bench.test')} error={errors.testId}>
        <NativeSelect
          id={`${id}-te`}
          emptyLabel={t('lab.choose')}
          options={(tests.data ?? [])
            .filter((x) => x.resultType === 'NUMERIC')
            .map((x) => [x.id, `${x.code} · ${x.name}`])}
          {...form.register('testId')}
        />
      </FormField>
      <div className="grid gap-3 sm:grid-cols-3">
        <FormField id={`${id}-lot`} label={t('lab.masters.lot')} error={errors.lot}>
          <Input id={`${id}-lot`} className="h-11" {...form.register('lot')} />
        </FormField>
        <FormField id={`${id}-lv`} label={t('lab.masters.level')}>
          <NativeSelect
            id={`${id}-lv`}
            options={[
              ['1', '1'],
              ['2', '2'],
              ['3', '3'],
            ]}
            {...form.register('level')}
          />
        </FormField>
        <FormField id={`${id}-ex`} label={t('lab.masters.expiry')} error={errors.expiry}>
          <Input id={`${id}-ex`} type="date" className="h-11" {...form.register('expiry')} />
        </FormField>
        <FormField id={`${id}-mean`} label={t('lab.masters.mean')} error={errors.mean}>
          <Input id={`${id}-mean`} className="h-11" inputMode="decimal" {...form.register('mean')} />
        </FormField>
        <FormField id={`${id}-sd`} label={t('lab.masters.sd')} error={errors.sd}>
          <Input id={`${id}-sd`} className="h-11" inputMode="decimal" {...form.register('sd')} />
        </FormField>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </FormDialog>
  );
}
