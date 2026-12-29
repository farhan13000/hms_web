import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { generatePayFiling, recordPayChallan, useGetPayForm16, useListPayFilings } from '@/api/generated/payroll/payroll';
import type { HrEmployeeSummary, ListPayFilingsType, PayForm16, PayStatutoryFiling } from '@/api/generated/model';
import { Can } from '@/auth/Can';
import { DateText } from '@/components/hms/DateText';
import { ErrorState } from '@/components/hms/ErrorState';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { FormField } from '@/features/admin/masters/fields';
import { isoDay } from '@/features/hr/utils';
import { EmployeePicker, FileLink, ListShell, NativeSelect, Pager, PayrollTabs, Status } from './shared';
import { usePayrollAction } from './usePayrollAction';
import { fyOfMonth, lastMonth, periodFor, STATUTORY_TYPES } from './utils';

type FilingType = (typeof STATUTORY_TYPES)[number];

/** /payroll/statutory: PF ECR, ESI, PT, LWF, TDS 24Q, Form 16; files to download and challans to record (spec F9). */
export function StatutoryPage() {
  const { t } = useTranslation();
  return (
    <div className="space-y-6">
      <PageHeader title={t('payroll.statutory.title')} description={t('payroll.statutory.text')} />
      <PayrollTabs />
      <Can permission="payroll.statutory">
        <Generate />
      </Can>
      <Filings />
      <Form16Lookup />
    </div>
  );
}

function Generate() {
  const { t } = useTranslation();
  const { busy, run } = usePayrollAction();
  const [type, setType] = useState<FilingType>('PF_ECR');
  const [period, setPeriod] = useState(() => lastMonth(isoDay(new Date())));
  return (
    <section className="rounded-md border p-4">
      <h2 className="mb-2 text-lg font-semibold">{t('payroll.statutory.generateTitle')}</h2>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => generatePayFiling(type, { period }), t('payroll.filing.made', { type: t(`payroll.filingType.${type}`) }));
        }}
      >
        <div className="space-y-1">
          <label htmlFor="st-type" className="text-sm font-medium">
            {t('payroll.statutory.type')}
          </label>
          <NativeSelect
            id="st-type"
            className="w-56"
            value={type}
            onChange={(v) => {
              const next = v as FilingType;
              setType(next);
              // keep the period in the shape the type asks for (month, quarter or year)
              setPeriod(periodFor(next, lastMonth(isoDay(new Date()))));
            }}
          >
            {STATUTORY_TYPES.map((x) => (
              <option key={x} value={x}>
                {t(`payroll.filingType.${x}`)}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <label htmlFor="st-period" className="text-sm font-medium">
            {t('payroll.statutory.period')}
          </label>
          <Input id="st-period" className="h-11 w-40 font-mono" value={period} onChange={(e) => setPeriod(e.target.value.trim())} aria-describedby="st-period-hint" />
        </div>
        <Button type="submit" className="min-h-11" disabled={busy || !period}>
          {t('payroll.statutory.generate')}
        </Button>
        <p id="st-period-hint" className="w-full text-xs text-muted-foreground">
          {t('payroll.statutory.periodHint')}
        </p>
      </form>
    </section>
  );
}

function Filings() {
  const { t } = useTranslation();
  const [type, setType] = useState('');
  const [page, setPage] = useState(1);
  const [challan, setChallan] = useState<PayStatutoryFiling | null>(null);
  const q = useListPayFilings({ type: (type || undefined) as ListPayFilingsType | undefined, page, pageSize: 20 }, { query: { placeholderData: keepPreviousData } });
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{t('payroll.statutory.filings')}</h2>
        <NativeSelect className="w-56" label={t('payroll.statutory.type')} value={type} onChange={(v) => { setType(v); setPage(1); }}>
          <option value="">{t('payroll.common.all')}</option>
          {STATUTORY_TYPES.map((x) => (
            <option key={x} value={x}>
              {t(`payroll.filingType.${x}`)}
            </option>
          ))}
        </NativeSelect>
      </div>
      <ListShell isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} count={q.data?.items.length} empty={t('payroll.statutory.empty')}>
        <Table aria-label={t('payroll.statutory.filings')}>
          <TableHeader>
            <TableRow>
              <TableHead>{t('payroll.statutory.type')}</TableHead>
              <TableHead>{t('payroll.statutory.period')}</TableHead>
              <TableHead>{t('payroll.statutory.file')}</TableHead>
              <TableHead className="text-right">{t('payroll.statutory.rows')}</TableHead>
              <TableHead className="text-right">{t('payroll.statutory.amount')}</TableHead>
              <TableHead>{t('payroll.common.status')}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.data?.items.map((f) => (
              <TableRow key={f.id}>
                <TableCell>{t(`payroll.filingType.${f.type}`)}</TableCell>
                <TableCell className="font-mono">{f.period}</TableCell>
                <TableCell>
                  <FileLink file={f.file} />
                  {f.warnings.map((w) => (
                    <div key={w} className="text-xs text-amber-700 dark:text-amber-400">
                      {w}
                    </div>
                  ))}
                </TableCell>
                <TableCell className="text-right tabular-nums">{f.rows}</TableCell>
                <TableCell className="text-right">
                  <Money paise={f.amount} />
                </TableCell>
                <TableCell>
                  <Status value={f.status} />
                  {f.challanNo && (
                    <div className="text-xs text-muted-foreground">
                      {f.challanNo} · <DateText value={f.paidOn} />
                    </div>
                  )}
                </TableCell>
                <TableCell className="text-right">
                  {f.status === 'GENERATED' && f.type !== 'FORM16' && (
                    <Can permission="payroll.statutory">
                      <Button variant="outline" className="min-h-11" onClick={() => setChallan(f)}>
                        {t('payroll.statutory.recordChallan')}
                      </Button>
                    </Can>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pager page={page} pageSize={20} total={q.data?.total ?? 0} onPage={setPage} />
      </ListShell>
      {challan && <ChallanDialog filing={challan} onClose={() => setChallan(null)} />}
    </section>
  );
}

const challanSchema = z.object({
  challanNo: z.string().trim().min(1, 'validation.required').max(40),
  paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'validation.required'),
  ackNo: z.string().trim().max(40),
});

/** The challan paid at the bank / portal; when every due return of the month is paid, the run becomes FILED. */
function ChallanDialog({ filing, onClose }: { filing: PayStatutoryFiling; onClose: () => void }) {
  const { t } = useTranslation();
  const { run } = usePayrollAction();
  const form = useForm<z.input<typeof challanSchema>, unknown, z.output<typeof challanSchema>>({
    resolver: zodResolver(challanSchema),
    defaultValues: { challanNo: '', paidOn: isoDay(new Date()), ackNo: '' },
  });
  const errors = form.formState.errors;
  const submit = form.handleSubmit(async ({ ackNo, ...v }) => {
    const r = await run(() => recordPayChallan(filing.id, { ...v, ...(ackNo ? { ackNo } : {}) }), t('payroll.statutory.challanSaved'));
    if (r) onClose();
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form className="space-y-3" noValidate onSubmit={(e) => void submit(e)}>
          <DialogHeader>
            <DialogTitle>{t('payroll.statutory.challanTitle', { type: t(`payroll.filingType.${filing.type}`), period: filing.period })}</DialogTitle>
          </DialogHeader>
          <FormField id="ch-no" label={t('payroll.statutory.challanNo')} error={errors.challanNo}>
            <Input id="ch-no" className="h-11" autoFocus aria-invalid={!!errors.challanNo} {...form.register('challanNo')} />
          </FormField>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField id="ch-on" label={t('payroll.statutory.paidOn')} error={errors.paidOn}>
              <Input id="ch-on" type="date" className="h-11" aria-invalid={!!errors.paidOn} {...form.register('paidOn')} />
            </FormField>
            <FormField id="ch-ack" label={t('payroll.statutory.ackNo')} error={errors.ackNo}>
              <Input id="ch-ack" className="h-11" aria-invalid={!!errors.ackNo} {...form.register('ackNo')} />
            </FormField>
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

// ---- Form 16 -------------------------------------------------------------------------------------------------------

function Form16Lookup() {
  const { t } = useTranslation();
  const [who, setWho] = useState<HrEmployeeSummary | null>(null);
  const [fy, setFy] = useState(() => fyOfMonth(lastMonth(isoDay(new Date()))));
  return (
    <section className="space-y-3 rounded-md border p-4">
      <h2 className="text-lg font-semibold">{t('payroll.form16.title')}</h2>
      <p className="text-sm text-muted-foreground">{t('payroll.form16.text')}</p>
      <div className="flex flex-wrap items-end gap-2">
        <div className="w-72">{who ? <div className="flex min-h-11 items-center justify-between rounded-md border px-3">{who.name}<Button variant="ghost" className="min-h-11" onClick={() => setWho(null)}>{t('payroll.common.change')}</Button></div> : <EmployeePicker onPick={setWho} />}</div>
        <div className="space-y-1">
          <label htmlFor="f16-fy" className="text-sm font-medium">
            {t('payroll.form16.fy')}
          </label>
          <Input id="f16-fy" className="h-11 w-28 font-mono" value={fy} onChange={(e) => setFy(e.target.value.trim())} />
        </div>
      </div>
      {who && /^\d{4}-\d{2}$/.test(fy) && <Form16View employeeId={who.id} fy={fy} />}
    </section>
  );
}

function Form16View({ employeeId, fy }: { employeeId: string; fy: string }) {
  const q = useGetPayForm16(employeeId, { fy });
  if (q.isLoading) return <Skeleton className="h-40 w-full" />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  return <Form16Body f={q.data} />;
}

/** Part B figures (the certificate itself comes from TRACES). */
export function Form16Body({ f }: { f: PayForm16 }) {
  const { t } = useTranslation();
  const rows: [string, number][] = [
    ['grossSalary', f.grossSalary],
    ['standardDeduction', f.standardDeduction],
    ['professionalTax', f.professionalTax],
    ...Object.entries(f.deductions).map(([k, v]): [string, number] => [`deduction.${k}`, v]),
    ['taxableIncome', f.taxableIncome],
    ['tax', f.tax.tax],
    ['rebate', f.tax.rebate],
    ['surcharge', f.tax.surcharge],
    ['cess', f.tax.cess],
    ['totalTax', f.tax.total],
    ['tdsTotal', f.tdsTotal],
  ];
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <dl className="space-y-1 text-sm">
        <div className="flex justify-between gap-2">
          <dt className="text-muted-foreground">{t('payroll.form16.regime')}</dt>
          <dd>{t(`payroll.regime.${f.regime}`)}</dd>
        </div>
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-2">
            <dt className="text-muted-foreground">{t(`payroll.form16.${k}`, { defaultValue: k.replace('deduction.', '') })}</dt>
            <dd>
              <Money paise={v} />
            </dd>
          </div>
        ))}
      </dl>
      <dl className="space-y-1 text-sm">
        {Object.entries(f.tdsByQuarter).map(([q, v]) => (
          <div key={q} className="flex justify-between gap-2">
            <dt className="text-muted-foreground">{t('payroll.form16.quarter', { q })}</dt>
            <dd>
              <Money paise={v} />
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
