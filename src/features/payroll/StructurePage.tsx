import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Pencil, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { z } from 'zod';
import {
  createPayComponent,
  createPayTemplate,
  previewPaySlip,
  updatePayComponent,
  updatePayTemplate,
  useListPayComponents,
  useListPayTemplates,
} from '@/api/generated/payroll/payroll';
import type { PayComponent, PayPreview, PayTemplate } from '@/api/generated/model';
import { Can } from '@/auth/Can';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { RupeeInput } from '@/components/hms/RupeeInput';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { FormField } from '@/features/admin/masters/fields';
import { applyApiError, errorText } from '@/lib/form-errors';
import { parseRupees } from '@/lib/rupees';
import { ListShell, NativeSelect, PayrollTabs } from './shared';
import { usePayrollAction } from './usePayrollAction';
import { invalidatePayroll, payrollErrorText } from './utils';

/** /payroll/structure: pay components as formulas and the templates that order them (spec F8, BR-13). */
export function StructurePage() {
  const { t } = useTranslation();
  return (
    <div className="space-y-6">
      <PageHeader title={t('payroll.structure.title')} description={t('payroll.structure.text')} />
      <PayrollTabs />
      <Components />
      <Templates />
      <Preview />
    </div>
  );
}

// ---- components ----------------------------------------------------------------------------------------------------

function Components() {
  const { t } = useTranslation();
  const q = useListPayComponents();
  const [editing, setEditing] = useState<PayComponent | 'new' | null>(null);
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{t('payroll.structure.components')}</h2>
        <Can permission="payroll.structure">
          <Button variant="outline" className="min-h-11" onClick={() => setEditing('new')}>
            <Plus aria-hidden />
            {t('payroll.structure.newComponent')}
          </Button>
        </Can>
      </div>
      <ListShell isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} count={q.data?.length} empty={t('payroll.structure.noComponents')}>
        <Table aria-label={t('payroll.structure.components')}>
          <TableHeader>
            <TableRow>
              <TableHead>{t('payroll.structure.code')}</TableHead>
              <TableHead>{t('payroll.structure.name')}</TableHead>
              <TableHead>{t('payroll.structure.kind')}</TableHead>
              <TableHead>{t('payroll.structure.formula')}</TableHead>
              <TableHead>{t('payroll.structure.flags')}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.data?.map((c) => (
              <TableRow key={c.id} className={c.isActive ? '' : 'opacity-60'}>
                <TableCell className="font-mono">{c.code}</TableCell>
                <TableCell>{c.name}</TableCell>
                <TableCell>{t(`payroll.kind.${c.kind}`)}</TableCell>
                <TableCell className="font-mono text-xs">{c.formula}</TableCell>
                <TableCell className="text-xs text-muted-foreground">
                  {[c.isWage && t('payroll.structure.isWage'), !c.prorate && t('payroll.structure.noProrate'), !c.esiWage && t('payroll.structure.noEsi'), !c.taxable && t('payroll.structure.notTaxable'), c.taxTag === 'HRA' && 'HRA', !c.isActive && t('payroll.structure.inactive')]
                    .filter(Boolean)
                    .join(' · ')}
                </TableCell>
                <TableCell className="text-right">
                  <Can permission="payroll.structure">
                    <Button variant="ghost" size="icon" className="size-11" aria-label={t('payroll.structure.editComponent', { code: c.code })} onClick={() => setEditing(c)}>
                      <Pencil aria-hidden />
                    </Button>
                  </Can>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </ListShell>
      {editing && <ComponentDialog component={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </section>
  );
}

const componentSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z][A-Z0-9_]{0,19}$/, 'payroll.validation.code'),
  name: z.string().trim().min(1, 'validation.required'),
  kind: z.enum(['EARNING', 'DEDUCTION']),
  formula: z.string().trim().min(1, 'validation.required'),
  prorate: z.boolean(),
  isWage: z.boolean(),
  esiWage: z.boolean(),
  taxable: z.boolean(),
  hra: z.boolean(),
  sortOrder: z.coerce.number().int().min(0).max(999),
  isActive: z.boolean(),
});

/** New or edit a component. A broken formula comes back as FORMULA_INVALID with the reason under the field. */
function ComponentDialog({ component, onClose }: { component: PayComponent | null; onClose: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [top, setTop] = useState<string | null>(null);
  const form = useForm<z.input<typeof componentSchema>, unknown, z.output<typeof componentSchema>>({
    resolver: zodResolver(componentSchema),
    defaultValues: {
      code: component?.code ?? '',
      name: component?.name ?? '',
      kind: component?.kind ?? 'EARNING',
      formula: component?.formula ?? '',
      prorate: component?.prorate ?? true,
      isWage: component?.isWage ?? false,
      esiWage: component?.esiWage ?? true,
      taxable: component?.taxable ?? true,
      hra: component?.taxTag === 'HRA',
      sortOrder: component?.sortOrder ?? 0,
      isActive: component?.isActive ?? true,
    },
  });
  const errors = form.formState.errors;
  const submit = form.handleSubmit(async ({ hra, isActive, code, ...v }) => {
    setTop(null);
    const body = { ...v, taxTag: hra ? ('HRA' as const) : ('NONE' as const) };
    try {
      if (component) await updatePayComponent(component.id, { ...body, isActive });
      else await createPayComponent({ ...body, code });
      toast.success(t('payroll.structure.componentSaved'));
      await invalidatePayroll(queryClient);
      onClose();
    } catch (err) {
      // the API's own reason ("unknown name BASICC") is the most useful text for a formula
      const message = applyApiError(form, err, {
        codes: { FORMULA_INVALID: ['formula', payrollErrorText(t, err)], CODE_EXISTS: ['code', 'payroll.validation.codeExists'] },
        fields: { formula: true, code: true, name: true },
      });
      if (message) setTop(message);
    }
  });
  const check = (name: 'prorate' | 'isWage' | 'esiWage' | 'taxable' | 'hra' | 'isActive', label: string) => (
    <label className="flex min-h-11 items-center gap-2 text-sm">
      <input type="checkbox" className="size-4" {...form.register(name)} />
      {label}
    </label>
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl">
        <form onSubmit={(e) => void submit(e)} noValidate className="space-y-3">
          <DialogHeader>
            <DialogTitle>{component ? t('payroll.structure.editComponent', { code: component.code }) : t('payroll.structure.newComponent')}</DialogTitle>
            <DialogDescription>{t('payroll.structure.formulaHelp')}</DialogDescription>
          </DialogHeader>
          {top && (
            <p role="alert" className="text-sm text-destructive">
              {top}
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            <FormField id="pc-code" label={t('payroll.structure.code')} error={errors.code}>
              <Input id="pc-code" className="h-11 font-mono uppercase" disabled={!!component} autoFocus={!component} aria-invalid={!!errors.code} {...form.register('code')} />
            </FormField>
            <div className="sm:col-span-2">
              <FormField id="pc-name" label={t('payroll.structure.name')} error={errors.name}>
                <Input id="pc-name" className="h-11" autoFocus={!!component} aria-invalid={!!errors.name} {...form.register('name')} />
              </FormField>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField id="pc-kind" label={t('payroll.structure.kind')}>
              <select id="pc-kind" className="h-11 w-full rounded-md border bg-background px-2 text-sm" {...form.register('kind')}>
                <option value="EARNING">{t('payroll.kind.EARNING')}</option>
                <option value="DEDUCTION">{t('payroll.kind.DEDUCTION')}</option>
              </select>
            </FormField>
            <FormField id="pc-order" label={t('payroll.structure.sortOrder')}>
              <Input id="pc-order" type="number" className="h-11" {...form.register('sortOrder')} />
            </FormField>
          </div>
          <FormField id="pc-formula" label={t('payroll.structure.formula')} error={errors.formula} hint={t('payroll.structure.formulaHint')}>
            <Textarea id="pc-formula" rows={2} className="font-mono" aria-invalid={!!errors.formula} {...form.register('formula')} />
          </FormField>
          <div className="grid gap-x-4 sm:grid-cols-2">
            {check('prorate', t('payroll.structure.prorate'))}
            {check('isWage', t('payroll.structure.isWageLong'))}
            {check('esiWage', t('payroll.structure.esiWage'))}
            {check('taxable', t('payroll.structure.taxable'))}
            {check('hra', t('payroll.structure.hra'))}
            {component && check('isActive', t('payroll.structure.active'))}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="min-h-11" disabled={form.formState.isSubmitting}>
              {t('payroll.common.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---- templates -----------------------------------------------------------------------------------------------------

function Templates() {
  const { t } = useTranslation();
  const q = useListPayTemplates();
  const [editing, setEditing] = useState<PayTemplate | 'new' | null>(null);
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{t('payroll.structure.templates')}</h2>
        <Can permission="payroll.structure">
          <Button variant="outline" className="min-h-11" onClick={() => setEditing('new')}>
            <Plus aria-hidden />
            {t('payroll.structure.newTemplate')}
          </Button>
        </Can>
      </div>
      <ListShell isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} count={q.data?.length} empty={t('payroll.structure.noTemplates')}>
        <ul className="space-y-2">
          {q.data?.map((tpl) => (
            <li key={tpl.id} className="flex flex-wrap items-center gap-2 rounded-md border p-3">
              <span className="font-mono font-medium">{tpl.code}</span>
              <span>{tpl.name}</span>
              <span className="font-mono text-xs text-muted-foreground">{tpl.components.join(' → ')}</span>
              {!tpl.isActive && <span className="text-xs text-muted-foreground">{t('payroll.structure.inactive')}</span>}
              <Can permission="payroll.structure">
                <Button variant="ghost" size="icon" className="ml-auto size-11" aria-label={t('payroll.structure.editTemplate', { code: tpl.code })} onClick={() => setEditing(tpl)}>
                  <Pencil aria-hidden />
                </Button>
              </Can>
            </li>
          ))}
        </ul>
      </ListShell>
      {editing && <TemplateDialog template={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </section>
  );
}

const templateSchema = z.object({
  code: componentSchema.shape.code,
  name: z.string().trim().min(1, 'validation.required').max(100),
  components: z.array(z.string()).min(1, 'payroll.validation.components'),
  isActive: z.boolean(),
});

/** Pick components and put them in order: a formula may only use components above it (the API checks). */
function TemplateDialog({ template, onClose }: { template: PayTemplate | null; onClose: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const components = useListPayComponents().data ?? [];
  const [pick, setPick] = useState('');
  const [top, setTop] = useState<string | null>(null);
  const form = useForm<z.input<typeof templateSchema>, unknown, z.output<typeof templateSchema>>({
    resolver: zodResolver(templateSchema),
    defaultValues: { code: template?.code ?? '', name: template?.name ?? '', components: template?.components ?? [], isActive: template?.isActive ?? true },
  });
  const errors = form.formState.errors;
  const order = useWatch({ control: form.control, name: 'components' });
  const setOrder = (next: string[]) => form.setValue('components', next, { shouldValidate: form.formState.isSubmitted });
  const move = (i: number, by: -1 | 1) => {
    const next = [...order];
    const [x] = next.splice(i, 1);
    if (x) next.splice(i + by, 0, x);
    setOrder(next);
  };
  const available = components.filter((c) => c.isActive && !order.includes(c.code));
  const submit = form.handleSubmit(async (v) => {
    setTop(null);
    try {
      if (template) await updatePayTemplate(template.id, { name: v.name, components: v.components, isActive: v.isActive });
      else await createPayTemplate({ code: v.code, name: v.name, components: v.components });
      toast.success(t('payroll.structure.templateSaved'));
      await invalidatePayroll(queryClient);
      onClose();
    } catch (err) {
      // a formula that reads a component placed below it comes back as FORMULA_INVALID with the reason
      const message = applyApiError(form, err, {
        codes: { FORMULA_INVALID: ['components', payrollErrorText(t, err)], CODE_EXISTS: ['code', 'payroll.validation.codeExists'] },
        fields: { code: true, name: true, components: true },
      });
      if (message) setTop(message);
    }
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl">
        <form className="space-y-3" noValidate onSubmit={(e) => void submit(e)}>
          <DialogHeader>
            <DialogTitle>{template ? t('payroll.structure.editTemplate', { code: template.code }) : t('payroll.structure.newTemplate')}</DialogTitle>
            <DialogDescription>{t('payroll.structure.orderHelp')}</DialogDescription>
          </DialogHeader>
          {top && (
            <p role="alert" className="text-sm text-destructive">
              {top}
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            <FormField id="pt-code" label={t('payroll.structure.code')} error={errors.code}>
              <Input id="pt-code" className="h-11 font-mono uppercase" disabled={!!template} autoFocus={!template} aria-invalid={!!errors.code} {...form.register('code')} />
            </FormField>
            <div className="sm:col-span-2">
              <FormField id="pt-name" label={t('payroll.structure.name')} error={errors.name}>
                <Input id="pt-name" className="h-11" aria-invalid={!!errors.name} {...form.register('name')} />
              </FormField>
            </div>
          </div>
          <ol aria-label={t('payroll.structure.order')} aria-describedby={errors.components ? 'pt-order-error' : undefined} className="space-y-1">
            {order.map((c, i) => (
              <li key={c} className="flex min-h-11 items-center gap-1 rounded-md border px-2">
                <span className="w-6 text-right text-xs text-muted-foreground">{i + 1}</span>
                <span className="font-mono">{c}</span>
                <span className="truncate text-xs text-muted-foreground">{components.find((x) => x.code === c)?.formula}</span>
                <span className="ml-auto flex">
                  <Button type="button" variant="ghost" size="icon" className="size-11" disabled={i === 0} aria-label={t('payroll.structure.up', { code: c })} onClick={() => move(i, -1)}>
                    <ArrowUp aria-hidden />
                  </Button>
                  <Button type="button" variant="ghost" size="icon" className="size-11" disabled={i === order.length - 1} aria-label={t('payroll.structure.down', { code: c })} onClick={() => move(i, 1)}>
                    <ArrowDown aria-hidden />
                  </Button>
                  <Button type="button" variant="ghost" size="icon" className="size-11" aria-label={t('payroll.structure.remove', { code: c })} onClick={() => setOrder(order.filter((x) => x !== c))}>
                    <X aria-hidden />
                  </Button>
                </span>
              </li>
            ))}
          </ol>
          {errors.components?.message && (
            <p id="pt-order-error" className="text-sm text-destructive">
              {errorText(errors.components.message)}
            </p>
          )}
          <div className="flex gap-2">
            <NativeSelect label={t('payroll.structure.addComponent')} value={pick} onChange={setPick}>
              <option value="">{t('payroll.structure.addComponent')}</option>
              {available.map((c) => (
                <option key={c.id} value={c.code}>
                  {c.code} · {c.name}
                </option>
              ))}
            </NativeSelect>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              disabled={!pick}
              onClick={() => {
                setOrder([...order, pick]);
                setPick('');
              }}
            >
              {t('payroll.structure.add')}
            </Button>
          </div>
          {template && (
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" className="size-4" {...form.register('isActive')} />
              {t('payroll.structure.active')}
            </label>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="min-h-11" disabled={form.formState.isSubmitting}>
              {t('payroll.common.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---- preview -------------------------------------------------------------------------------------------------------

/** What a CTC gives on a template: the slip for a full month (spec F8 "preview"). */
function Preview() {
  const { t } = useTranslation();
  const templates = (useListPayTemplates().data ?? []).filter((x) => x.isActive);
  const { busy, run } = usePayrollAction();
  const [templateId, setTemplateId] = useState('');
  const [ctc, setCtc] = useState('');
  const [regime, setRegime] = useState<'NEW' | 'OLD'>('NEW');
  const [result, setResult] = useState<PayPreview | null>(null);
  const monthly = parseRupees(ctc);
  const chosen = templateId || templates[0]?.id || '';
  return (
    <section className="space-y-3 rounded-md border p-4">
      <h2 className="text-lg font-semibold">{t('payroll.structure.preview')}</h2>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!chosen || !monthly) return;
          void run(() => previewPaySlip({ templateId: chosen, ctcAnnual: monthly * 12, amounts: {}, regime })).then((r) => r && setResult(r));
        }}
      >
        <div className="space-y-1">
          <label htmlFor="pv-template" className="text-sm font-medium">
            {t('payroll.structure.template')}
          </label>
          <NativeSelect id="pv-template" value={chosen} onChange={setTemplateId} className="w-56">
            {templates.map((x) => (
              <option key={x.id} value={x.id}>
                {x.code} · {x.name}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <label htmlFor="pv-ctc" className="text-sm font-medium">
            {t('payroll.structure.monthlyCtc')}
          </label>
          <RupeeInput id="pv-ctc" className="h-11 w-40" value={ctc} onChange={(e) => setCtc(e.target.value)} />
        </div>
        <div className="space-y-1">
          <label htmlFor="pv-regime" className="text-sm font-medium">
            {t('payroll.structure.regime')}
          </label>
          <NativeSelect id="pv-regime" value={regime} onChange={(v) => setRegime(v as 'NEW' | 'OLD')} className="w-40">
            <option value="NEW">{t('payroll.regime.NEW')}</option>
            <option value="OLD">{t('payroll.regime.OLD')}</option>
          </NativeSelect>
        </div>
        <Button type="submit" className="min-h-11" disabled={busy || !chosen || !monthly}>
          {t('payroll.structure.showPreview')}
        </Button>
      </form>
      {result && (
        <div className="grid gap-4 md:grid-cols-2">
          <ul aria-label={t('payroll.structure.preview')} className="space-y-1 text-sm">
            {result.lines
              .filter((l) => l.amount !== 0)
              .map((l) => (
                <li key={l.code} className="flex justify-between gap-2">
                  <span>
                    {l.name} <span className="text-xs text-muted-foreground">{t(`payroll.kind.${l.kind}`)}</span>
                  </span>
                  <Money paise={l.amount} />
                </li>
              ))}
          </ul>
          <dl className="space-y-1 text-sm">
            {(
              [
                ['gross', result.gross],
                ['deductions', result.deductions],
                ['net', result.net],
                ['employerCost', result.employerCost],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-2 font-medium">
                <dt>{t(`payroll.run.${k}`)}</dt>
                <dd>
                  <Money paise={v} />
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </section>
  );
}
