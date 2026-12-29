import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQueryClient } from '@tanstack/react-query';
import { Pencil, Play, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import { useListDoctors } from '@/api/generated/masters-doctors/masters-doctors';
import { createPayoutContract, runPayouts, updatePayoutContract, useListPayoutContracts, useListPayouts } from '@/api/generated/payroll/payroll';
import type { HrEmployeeSummary, ListPayoutsStatus, PayoutContract } from '@/api/generated/model';
import { problemOf } from '@/api/problem';
import { Can } from '@/auth/Can';
import { DateText } from '@/components/hms/DateText';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { RupeeInput } from '@/components/hms/RupeeInput';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { FormField } from '@/features/admin/masters/fields';
import { isoDay } from '@/features/hr/utils';
import { applyApiError, errorText } from '@/lib/form-errors';
import { bpToPercentText, paiseToInput, parsePercentToBp, parseRupees } from '@/lib/rupees';
import { cn } from '@/lib/utils';
import { EmployeePicker, ListShell, MonthText, NativeSelect, Pager, PayrollTabs, SignedMoney, Status } from './shared';
import { usePayrollAction } from './usePayrollAction';
import { invalidatePayroll, lastMonth, PAYOUT_MODELS, payrollErrorText, PAYOUT_STATUSES } from './utils';

/** /payroll/payouts: doctors' fee-for-service / share payouts from billing (spec W7, F10), and their contracts. */
export function PayoutsPage() {
  const { t } = useTranslation();
  const [view, setView] = useState<'payouts' | 'contracts'>('payouts');
  return (
    <div className="space-y-4">
      <PageHeader title={t('payroll.payouts.title')} description={t('payroll.payouts.text')} />
      <PayrollTabs />
      <div role="tablist" aria-label={t('payroll.payouts.view')} className="flex gap-1">
        {(['payouts', 'contracts'] as const).map((v) => (
          <Button key={v} role="tab" aria-selected={view === v} variant={view === v ? 'default' : 'outline'} className="min-h-11" onClick={() => setView(v)}>
            {t(`payroll.payouts.${v}`)}
          </Button>
        ))}
      </div>
      {view === 'payouts' ? <Payouts /> : <Contracts />}
    </div>
  );
}

function Payouts() {
  const { t } = useTranslation();
  const [month, setMonth] = useState(() => lastMonth(isoDay(new Date())));
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const { busy, run } = usePayrollAction();
  const q = useListPayouts(
    { month: month || undefined, status: (status || undefined) as ListPayoutsStatus | undefined, page, pageSize: 20 },
    { query: { placeholderData: keepPreviousData } },
  );
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1">
          <label htmlFor="po-month" className="text-sm font-medium">
            {t('payroll.runs.month')}
          </label>
          <Input id="po-month" type="month" className="h-11 w-44" value={month} onChange={(e) => { setMonth(e.target.value); setPage(1); }} />
        </div>
        <NativeSelect className="w-44" label={t('payroll.common.status')} value={status} onChange={(v) => { setStatus(v); setPage(1); }}>
          <option value="">{t('payroll.common.allStatuses')}</option>
          {PAYOUT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {t(`payroll.status.${s}`)}
            </option>
          ))}
        </NativeSelect>
        <Can permission="payroll.payout">
          <Button
            className="min-h-11"
            disabled={busy || !month}
            onClick={() =>
              void run(() => runPayouts({ month })).then((r) => {
                if (r) toast.success(t('payroll.payouts.ran', { made: r.created.length, skipped: r.skipped.length }));
              })
            }
          >
            <Play aria-hidden />
            {t('payroll.payouts.run')}
          </Button>
        </Can>
      </div>
      <ListShell isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} count={q.data?.items.length} empty={t('payroll.payouts.empty')}>
        <Table aria-label={t('payroll.payouts.payouts')}>
          <TableHeader>
            <TableRow>
              <TableHead>{t('payroll.payouts.no')}</TableHead>
              <TableHead>{t('payroll.payouts.doctor')}</TableHead>
              <TableHead className="text-right">{t('payroll.payouts.gross')}</TableHead>
              <TableHead className="text-right">{t('payroll.payouts.tds')}</TableHead>
              <TableHead className="text-right">{t('payroll.payouts.net')}</TableHead>
              <TableHead>{t('payroll.common.status')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.data?.items.map((p) => (
              <TableRow key={p.id}>
                <TableCell>
                  <Link className="font-mono font-medium underline-offset-4 hover:underline" to={`/payroll/payouts/${p.id}`}>
                    {p.payoutNo}
                  </Link>
                  <div className="text-xs text-muted-foreground">
                    <MonthText month={p.month} /> · {t('payroll.payouts.lines', { count: p.lineCount })}
                  </div>
                </TableCell>
                <TableCell>{p.doctor.name}</TableCell>
                <TableCell className="text-right">
                  <SignedMoney paise={p.gross} />
                </TableCell>
                <TableCell className="text-right">
                  <Money paise={p.tds} />
                </TableCell>
                <TableCell className="text-right font-medium">
                  <SignedMoney paise={p.net} />
                </TableCell>
                <TableCell>
                  <Status value={p.status} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pager page={page} pageSize={20} total={q.data?.total ?? 0} onPage={setPage} />
      </ListShell>
    </section>
  );
}

function Contracts() {
  const { t } = useTranslation();
  const q = useListPayoutContracts({});
  const [editing, setEditing] = useState<PayoutContract | 'new' | null>(null);
  return (
    <section className="space-y-3">
      <Can permission="payroll.payout">
        <Button variant="outline" className="min-h-11" onClick={() => setEditing('new')}>
          <Plus aria-hidden />
          {t('payroll.contracts.new')}
        </Button>
      </Can>
      <ListShell isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} count={q.data?.length} empty={t('payroll.contracts.empty')}>
        <Table aria-label={t('payroll.payouts.contracts')}>
          <TableHeader>
            <TableRow>
              <TableHead>{t('payroll.payouts.doctor')}</TableHead>
              <TableHead>{t('payroll.contracts.model')}</TableHead>
              <TableHead>{t('payroll.contracts.share')}</TableHead>
              <TableHead>{t('payroll.contracts.tds')}</TableHead>
              <TableHead>{t('payroll.contracts.period')}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.data?.map((c) => (
              <TableRow key={c.id} className={c.isActive ? '' : 'opacity-60'}>
                <TableCell>
                  <div className="font-medium">{c.doctor.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {c.payeeName}
                    {c.employee && ` · ${t('payroll.contracts.employed')}`}
                  </div>
                </TableCell>
                <TableCell>
                  {t(`payroll.model.${c.model}`)}
                  <div className="text-xs text-muted-foreground">{t(`payroll.basis.${c.basis}`)}</div>
                </TableCell>
                <TableCell className="text-sm">
                  {c.retainer > 0 && (
                    <div>
                      {t('payroll.contracts.retainer')}: <Money paise={c.retainer} />
                    </div>
                  )}
                  {c.model !== 'RETAINER' && <div>{t('payroll.contracts.defaultShare', { pct: bpToPercentText(c.defaultPercentBp) })}</div>}
                  {c.rules.length > 0 && <div className="text-xs text-muted-foreground">{t('payroll.contracts.rules', { count: c.rules.length })}</div>}
                </TableCell>
                <TableCell>{c.employee ? '—' : `${bpToPercentText(c.tdsRateBp)} %`}</TableCell>
                <TableCell className="text-sm">
                  <DateText value={c.effectiveFrom} /> → {c.effectiveTo ? <DateText value={c.effectiveTo} /> : t('payroll.contracts.open')}
                </TableCell>
                <TableCell className="text-right">
                  <Can permission="payroll.payout">
                    <Button variant="ghost" size="icon" className="size-11" aria-label={t('payroll.contracts.edit', { name: c.doctor.name })} onClick={() => setEditing(c)}>
                      <Pencil aria-hidden />
                    </Button>
                  </Can>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </ListShell>
      {editing && <ContractDialog contract={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </section>
  );
}

const SOURCES = ['OPD', 'IPD_VISIT', 'OT'] as const;
const PAN = /^[A-Z]{5}\d{4}[A-Z]$/;
const rupees = z.string().refine((v) => parseRupees(v || '0') !== null, 'payroll.validation.rupees');
const percent = z.string().refine((v) => {
  const bp = parsePercentToBp(v || '0');
  return bp !== null && bp <= 10000;
}, 'payroll.validation.percent');

const contractSchema = z.object({
  doctorId: z.string().min(1, 'validation.required'),
  payeeName: z.string().trim().min(1, 'validation.required').max(200),
  model: z.enum(PAYOUT_MODELS),
  basis: z.enum(['BILLED', 'COLLECTED']),
  retainer: rupees,
  share: percent,
  tds: percent,
  pan: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => !v || PAN.test(v), 'payroll.validation.pan'),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'validation.required'),
  to: z.string(),
  active: z.boolean(),
  rules: z.array(
    z
      .object({ sourceModule: z.enum(SOURCES), percent: z.string(), fixed: z.string() })
      .refine((r) => (r.fixed.trim() ? parseRupees(r.fixed) !== null : r.percent.trim() !== '' && parsePercentToBp(r.percent) !== null), {
        message: 'payroll.validation.rule',
        path: ['percent'],
      }),
  ),
});
type ContractForm = z.input<typeof contractSchema>;

/** A doctor's contract: retainer and / or a share per source (OPD consultation, IPD visit, OT fee), TDS rate. */
function ContractDialog({ contract, onClose }: { contract: PayoutContract | null; onClose: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const doctors = useListDoctors({ active: 'true', pageSize: 100 }).data?.items ?? [];
  const [employee, setEmployee] = useState<{ id: string; name: string } | null>(contract?.employee ?? null);
  const [top, setTop] = useState<string | null>(null);
  const form = useForm<ContractForm, unknown, z.output<typeof contractSchema>>({
    resolver: zodResolver(contractSchema),
    defaultValues: {
      doctorId: contract?.doctor.id ?? '',
      payeeName: contract?.payeeName ?? '',
      model: contract?.model ?? 'FFS',
      basis: contract?.basis ?? 'COLLECTED',
      retainer: contract ? paiseToInput(contract.retainer) : '',
      share: contract ? bpToPercentText(contract.defaultPercentBp) : '',
      tds: contract ? bpToPercentText(contract.tdsRateBp) : '10',
      pan: contract?.pan ?? '',
      from: contract?.effectiveFrom ?? isoDay(new Date()),
      to: contract?.effectiveTo ?? '',
      active: contract?.isActive ?? true,
      rules: (contract?.rules ?? []).map((r) => ({
        sourceModule: (SOURCES as readonly string[]).includes(r.sourceModule ?? '') ? (r.sourceModule as (typeof SOURCES)[number]) : 'OPD',
        percent: r.percentBp != null ? bpToPercentText(r.percentBp) : '',
        fixed: r.fixedPaise != null ? paiseToInput(r.fixedPaise) : '',
      })),
    },
  });
  const errors = form.formState.errors;
  const rules = useFieldArray({ control: form.control, name: 'rules' });
  const model = useWatch({ control: form.control, name: 'model' });
  const submit = form.handleSubmit(async (v) => {
    setTop(null);
    const body = {
      payeeName: v.payeeName,
      basis: v.basis,
      retainer: v.model === 'RETAINER' || v.model === 'MIXED' ? (parseRupees(v.retainer || '0') ?? 0) : 0,
      rules:
        v.model === 'RETAINER'
          ? []
          : v.rules.map((r) =>
              r.fixed.trim() ? { sourceModule: r.sourceModule, fixedPaise: parseRupees(r.fixed) ?? 0 } : { sourceModule: r.sourceModule, percentBp: parsePercentToBp(r.percent) ?? 0 },
            ),
      defaultPercentBp: v.model === 'RETAINER' ? 0 : (parsePercentToBp(v.share || '0') ?? 0),
      tdsRateBp: parsePercentToBp(v.tds || '0') ?? 0,
      pan: v.pan || null,
      effectiveTo: v.to || null,
    };
    try {
      if (contract) await updatePayoutContract(contract.id, { ...body, isActive: v.active });
      else await createPayoutContract({ ...body, doctorId: v.doctorId, model: v.model, employeeId: employee?.id ?? null, effectiveFrom: v.from });
      toast.success(t('payroll.contracts.saved'));
      await invalidatePayroll(queryClient);
      onClose();
    } catch (err) {
      const message = applyApiError(form, err, {
        codes: { CONTRACT_EXISTS: ['from', 'payroll.errors.CONTRACT_EXISTS'], DOCTOR_NOT_FOUND: ['doctorId', 'validation.required'] },
        fields: { payeeName: true, pan: true },
      });
      if (message) setTop(message === problemOf(err)?.detail ? payrollErrorText(t, err) : message);
    }
  });
  const select = 'h-11 w-full rounded-md border bg-background px-2 text-sm disabled:opacity-60';
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <form className="space-y-3" noValidate onSubmit={(e) => void submit(e)}>
          <DialogHeader>
            <DialogTitle>{contract ? t('payroll.contracts.edit', { name: contract.doctor.name }) : t('payroll.contracts.new')}</DialogTitle>
            <DialogDescription>{t('payroll.contracts.text')}</DialogDescription>
          </DialogHeader>
          {top && (
            <p role="alert" className="text-sm text-destructive">
              {top}
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField id="ct-doctor" label={t('payroll.payouts.doctor')} error={errors.doctorId}>
              <select
                id="ct-doctor"
                className={select}
                disabled={!!contract}
                aria-invalid={!!errors.doctorId}
                {...form.register('doctorId', {
                  onChange: (e: { target: { value: string } }) => {
                    if (!form.getValues('payeeName')) form.setValue('payeeName', doctors.find((d) => d.id === e.target.value)?.name ?? '');
                  },
                })}
              >
                <option value="">{t('payroll.contracts.chooseDoctor')}</option>
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField id="ct-payee" label={t('payroll.contracts.payee')} error={errors.payeeName}>
              <Input id="ct-payee" className="h-11" aria-invalid={!!errors.payeeName} {...form.register('payeeName')} />
            </FormField>
            <FormField id="ct-model" label={t('payroll.contracts.model')}>
              <select id="ct-model" className={select} disabled={!!contract} {...form.register('model')}>
                {PAYOUT_MODELS.map((m) => (
                  <option key={m} value={m}>
                    {t(`payroll.model.${m}`)}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField id="ct-basis" label={t('payroll.contracts.basis')}>
              <select id="ct-basis" className={select} {...form.register('basis')}>
                <option value="COLLECTED">{t('payroll.basis.COLLECTED')}</option>
                <option value="BILLED">{t('payroll.basis.BILLED')}</option>
              </select>
            </FormField>
            {(model === 'RETAINER' || model === 'MIXED') && (
              <FormField id="ct-retainer" label={t('payroll.contracts.retainer')} error={errors.retainer}>
                <RupeeInput id="ct-retainer" className="h-11" aria-invalid={!!errors.retainer} {...form.register('retainer')} />
              </FormField>
            )}
            {model !== 'RETAINER' && (
              <FormField id="ct-share" label={t('payroll.contracts.defaultPercent')} error={errors.share}>
                <Input id="ct-share" inputMode="decimal" className="h-11" aria-invalid={!!errors.share} {...form.register('share')} />
              </FormField>
            )}
            <FormField id="ct-tds" label={t('payroll.contracts.tdsPercent')} error={errors.tds}>
              <Input id="ct-tds" inputMode="decimal" className="h-11" aria-invalid={!!errors.tds} {...form.register('tds')} />
            </FormField>
            <FormField id="ct-pan" label={t('payroll.contracts.pan')} error={errors.pan}>
              <Input id="ct-pan" className="h-11 font-mono uppercase" aria-invalid={!!errors.pan} {...form.register('pan')} />
            </FormField>
            <FormField id="ct-from" label={t('payroll.contracts.from')} error={errors.from}>
              <Input id="ct-from" type="date" className="h-11" disabled={!!contract} aria-invalid={!!errors.from} {...form.register('from')} />
            </FormField>
            <FormField id="ct-to" label={t('payroll.contracts.to')}>
              <Input id="ct-to" type="date" className="h-11" {...form.register('to')} />
            </FormField>
          </div>
          {!contract && (
            <div className="space-y-1">
              <p className="text-sm font-medium">{t('payroll.contracts.employee')}</p>
              {employee ? (
                <div className="flex min-h-11 items-center justify-between rounded-md border px-3">
                  {employee.name}
                  <Button type="button" variant="ghost" className="min-h-11" onClick={() => setEmployee(null)}>
                    {t('payroll.common.change')}
                  </Button>
                </div>
              ) : (
                <EmployeePicker onPick={(e: HrEmployeeSummary) => setEmployee({ id: e.id, name: e.name })} label={t('payroll.contracts.employeeHint')} />
              )}
            </div>
          )}
          {model !== 'RETAINER' && (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">{t('payroll.contracts.rulesTitle')}</legend>
              {rules.fields.map((r, i) => {
                const error = errors.rules?.[i]?.percent;
                return (
                  <div key={r.id} className="space-y-1">
                    <div className="flex flex-wrap items-end gap-2">
                      <div className="space-y-1">
                        <label htmlFor={`ct-rule-${i}`} className="text-sm font-medium">
                          {t('payroll.contracts.source')}
                        </label>
                        <select id={`ct-rule-${i}`} className={cn(select, 'w-40')} {...form.register(`rules.${i}.sourceModule`)}>
                          {SOURCES.map((s) => (
                            <option key={s} value={s}>
                              {t(`payroll.source.${s}`)}
                            </option>
                          ))}
                        </select>
                      </div>
                      <Input
                        aria-label={t('payroll.contracts.percent')}
                        placeholder={t('payroll.contracts.percent')}
                        inputMode="decimal"
                        className="h-11 w-28"
                        aria-invalid={!!error}
                        {...form.register(`rules.${i}.percent`, { onChange: () => form.setValue(`rules.${i}.fixed`, '') })}
                      />
                      <RupeeInput
                        aria-label={t('payroll.contracts.fixed')}
                        placeholder={t('payroll.contracts.fixed')}
                        className="h-11 w-32"
                        {...form.register(`rules.${i}.fixed`, { onChange: () => form.setValue(`rules.${i}.percent`, '') })}
                      />
                      <Button type="button" variant="ghost" size="icon" className="size-11" aria-label={t('payroll.contracts.removeRule')} onClick={() => rules.remove(i)}>
                        <X aria-hidden />
                      </Button>
                    </div>
                    {error?.message && <p className="text-xs text-destructive">{errorText(error.message)}</p>}
                  </div>
                );
              })}
              <Button type="button" variant="outline" className="min-h-11" onClick={() => rules.append({ sourceModule: 'OPD', percent: '', fixed: '' })}>
                {t('payroll.contracts.addRule')}
              </Button>
            </fieldset>
          )}
          {contract && (
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" className="size-4" {...form.register('active')} />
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
