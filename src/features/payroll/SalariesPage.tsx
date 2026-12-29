import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { z } from 'zod';
import { decidePaySalary, proposePaySalary, useListPayComponents, useListPaySalaries, useListPayTemplates } from '@/api/generated/payroll/payroll';
import type { HrEmployeeSummary, ListPaySalariesStatus, PaySalary } from '@/api/generated/model';
import { Can } from '@/auth/Can';
import { useAuthStore } from '@/auth/store';
import { usePermissions } from '@/auth/usePermission';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { RupeeInput } from '@/components/hms/RupeeInput';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { FormField } from '@/features/admin/masters/fields';
import { isoDay } from '@/features/hr/utils';
import { applyApiError } from '@/lib/form-errors';
import { parseRupees } from '@/lib/rupees';
import { EmployeePicker, ListShell, MonthText, NativeSelect, Pager, PayrollTabs, Status } from './shared';
import { usePayrollAction } from './usePayrollAction';
import { invalidatePayroll } from './utils';

/** /payroll/salaries: proposals and approvals (maker-checker), the salary in force per person. */
export function SalariesPage() {
  const { t } = useTranslation();
  const [status, setStatus] = useState('PROPOSED');
  const [page, setPage] = useState(1);
  const [proposing, setProposing] = useState(false);
  const q = useListPaySalaries(
    { status: (status || undefined) as ListPaySalariesStatus | undefined, page, pageSize: 20 },
    { query: { placeholderData: keepPreviousData } },
  );
  return (
    <div>
      <PageHeader
        title={t('payroll.salaries.title')}
        description={t('payroll.salaries.text')}
        actions={
          <Can permission="payroll.structure">
            <Button className="min-h-11" onClick={() => setProposing(true)}>
              <Plus aria-hidden />
              {t('payroll.salaries.propose')}
            </Button>
          </Can>
        }
      />
      <PayrollTabs />
      <NativeSelect
        className="mb-3 w-52"
        label={t('payroll.common.status')}
        value={status}
        onChange={(v) => {
          setStatus(v);
          setPage(1);
        }}
      >
        <option value="">{t('payroll.common.allStatuses')}</option>
        {['PROPOSED', 'APPROVED', 'REJECTED'].map((s) => (
          <option key={s} value={s}>
            {t(`payroll.status.${s}`)}
          </option>
        ))}
      </NativeSelect>
      <ListShell isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} count={q.data?.items.length} empty={t('payroll.salaries.empty')}>
        <Table aria-label={t('payroll.salaries.title')}>
          <TableHeader>
            <TableRow>
              <TableHead>{t('payroll.common.employee')}</TableHead>
              <TableHead>{t('payroll.salaries.from')}</TableHead>
              <TableHead>{t('payroll.salaries.template')}</TableHead>
              <TableHead className="text-right">{t('payroll.salaries.ctcMonthly')}</TableHead>
              <TableHead>{t('payroll.salaries.proposedBy')}</TableHead>
              <TableHead>{t('payroll.common.status')}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.data?.items.map((s) => (
              <SalaryRow key={s.id} s={s} />
            ))}
          </TableBody>
        </Table>
        <Pager page={page} pageSize={20} total={q.data?.total ?? 0} onPage={setPage} />
      </ListShell>
      {proposing && <ProposeDialog onClose={() => setProposing(false)} />}
    </div>
  );
}

function SalaryRow({ s }: { s: PaySalary }) {
  const { t } = useTranslation();
  const userId = useAuthStore((st) => st.user?.id);
  const has = usePermissions();
  const { busy, run } = usePayrollAction();
  const [rejecting, setRejecting] = useState(false);
  const mine = s.proposedBy?.id === userId;
  return (
    <TableRow>
      <TableCell>
        <div className="font-medium">{s.employee.name}</div>
        <div className="font-mono text-xs text-muted-foreground">{s.employee.empNo}</div>
      </TableCell>
      <TableCell>
        <MonthText month={s.effectiveFrom} />
        {s.current && <div className="text-xs text-emerald-700 dark:text-emerald-400">{t('payroll.salaries.current')}</div>}
      </TableCell>
      <TableCell className="font-mono text-xs">{s.template.code}</TableCell>
      <TableCell className="text-right">
        <Money paise={Math.round(s.ctcAnnual / 12)} />
      </TableCell>
      <TableCell className="text-sm">
        {s.proposedBy?.name ?? '—'}
        {s.note && <div className="text-xs text-muted-foreground">{s.note}</div>}
      </TableCell>
      <TableCell>
        <Status value={s.status} />
        {s.arrears.length > 0 && (
          <div className="text-xs text-muted-foreground">
            {t('payroll.salaries.arrears', { months: s.arrears.length })} <Money paise={s.arrears.reduce((a, x) => a + x.amount, 0)} />
          </div>
        )}
        {s.decisionNote && <div className="text-xs text-muted-foreground">{s.decisionNote}</div>}
      </TableCell>
      <TableCell className="text-right">
        {s.status === 'PROPOSED' && has('payroll.approve') && (
          <div className="flex flex-wrap justify-end gap-1">
            {mine ? (
              <span className="text-xs text-amber-700 dark:text-amber-400">{t('payroll.salaries.notYourOwn')}</span>
            ) : (
              <>
                <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => setRejecting(true)}>
                  {t('payroll.salaries.reject')}
                </Button>
                <Button className="min-h-11" disabled={busy} onClick={() => void run(() => decidePaySalary(s.id, { approve: true }), t('payroll.salaries.approved'))}>
                  {t('payroll.salaries.approve')}
                </Button>
              </>
            )}
          </div>
        )}
        <ReasonDialog
          open={rejecting}
          onOpenChange={setRejecting}
          title={t('payroll.salaries.rejectTitle', { name: s.employee.name })}
          confirmLabel={t('payroll.salaries.reject')}
          minLength={3}
          pending={busy}
          onConfirm={(note) => void run(() => decidePaySalary(s.id, { approve: false, note }), t('payroll.salaries.rejected')).then((r) => r && setRejecting(false))}
        />
      </TableCell>
    </TableRow>
  );
}

const proposeSchema = z.object({
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}$/, 'validation.required'),
  templateId: z.string(),
  ctcMonthly: z.string().refine((v) => (parseRupees(v) ?? 0) > 0, 'payroll.validation.amount'),
  pfApplicable: z.boolean(),
  pfBasis: z.enum(['CEILING', 'ACTUAL']),
  esiApplicable: z.boolean(),
  ptApplicable: z.boolean(),
  note: z.string().trim().max(500),
});

/** Propose a salary: template + monthly CTC (+ fixed amounts for FIXED components). Someone else approves it. */
function ProposeDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const templates = (useListPayTemplates().data ?? []).filter((x) => x.isActive);
  const components = useListPayComponents().data ?? [];
  const [who, setWho] = useState<HrEmployeeSummary | null>(null);
  const [fixed, setFixed] = useState<Record<string, string>>({});
  const [top, setTop] = useState<string | null>(null);
  const today = isoDay(new Date());
  const form = useForm<z.input<typeof proposeSchema>, unknown, z.output<typeof proposeSchema>>({
    resolver: zodResolver(proposeSchema),
    defaultValues: { effectiveFrom: today.slice(0, 7), templateId: '', ctcMonthly: '', pfApplicable: true, pfBasis: 'CEILING', esiApplicable: true, ptApplicable: true, note: '' },
  });
  const errors = form.formState.errors;
  const templateId = useWatch({ control: form.control, name: 'templateId' }) || templates[0]?.id || '';
  const template = templates.find((x) => x.id === templateId);
  // components of the template whose formula reads FIXED need an amount per person
  const fixedCodes = (template?.components ?? []).filter((code) => /\bFIXED\b/.test(components.find((c) => c.code === code)?.formula ?? ''));
  const submit = form.handleSubmit(async (v) => {
    if (!who) return;
    setTop(null);
    const amounts = Object.fromEntries(fixedCodes.map((code) => [code, parseRupees(fixed[code] ?? '') ?? 0]));
    try {
      await proposePaySalary({
        employeeId: who.id,
        effectiveFrom: v.effectiveFrom,
        templateId,
        ctcAnnual: (parseRupees(v.ctcMonthly) ?? 0) * 12,
        amounts,
        pfApplicable: v.pfApplicable,
        pfBasis: v.pfBasis,
        esiApplicable: v.esiApplicable,
        ptApplicable: v.ptApplicable,
        ...(v.note ? { note: v.note } : {}),
      });
      toast.success(t('payroll.salaries.proposed'));
      await invalidatePayroll(queryClient);
      onClose();
    } catch (err) {
      const message = applyApiError(form, err, { codes: { SALARY_PENDING: ['ctcMonthly', 'payroll.errors.SALARY_PENDING'] } });
      if (message) setTop(message);
    }
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl">
        <form onSubmit={(e) => void submit(e)} noValidate className="space-y-3">
          <DialogHeader>
            <DialogTitle>{t('payroll.salaries.propose')}</DialogTitle>
            <DialogDescription>{t('payroll.salaries.proposeText')}</DialogDescription>
          </DialogHeader>
          {top && (
            <p role="alert" className="text-sm text-destructive">
              {top}
            </p>
          )}
          {who ? (
            <div className="flex min-h-11 items-center justify-between rounded-md border px-3">
              <span>
                {who.name} <span className="font-mono text-xs text-muted-foreground">{who.empNo}</span>
              </span>
              <Button type="button" variant="ghost" className="min-h-11" onClick={() => setWho(null)}>
                {t('payroll.common.change')}
              </Button>
            </div>
          ) : (
            <EmployeePicker onPick={setWho} />
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            <FormField id="ps-from" label={t('payroll.salaries.from')} error={errors.effectiveFrom} hint={t('payroll.salaries.fromHint')}>
              <Input id="ps-from" type="month" className="h-11" aria-invalid={!!errors.effectiveFrom} {...form.register('effectiveFrom')} />
            </FormField>
            <FormField id="ps-template" label={t('payroll.salaries.template')} error={errors.templateId}>
              <select id="ps-template" className="h-11 w-full rounded-md border bg-background px-2 text-sm" value={templateId} onChange={(e) => form.setValue('templateId', e.target.value)}>
                {templates.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.code} · {x.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField id="ps-ctc" label={t('payroll.salaries.ctcMonthly')} error={errors.ctcMonthly}>
              <RupeeInput id="ps-ctc" className="h-11" {...form.register('ctcMonthly')} />
            </FormField>
          </div>
          {fixedCodes.map((code) => (
            <div key={code} className="space-y-1">
              <label htmlFor={`ps-fixed-${code}`} className="text-sm font-medium">
                {t('payroll.salaries.fixedFor', { code })}
              </label>
              <RupeeInput id={`ps-fixed-${code}`} className="h-11 w-48" value={fixed[code] ?? ''} onChange={(e) => setFixed((f) => ({ ...f, [code]: e.target.value }))} />
            </div>
          ))}
          <div className="grid gap-x-4 sm:grid-cols-2">
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" className="size-4" {...form.register('pfApplicable')} />
              {t('payroll.salaries.pf')}
            </label>
            <FormField id="ps-pfbasis" label={t('payroll.salaries.pfBasis')}>
              <select id="ps-pfbasis" className="h-11 w-full rounded-md border bg-background px-2 text-sm" {...form.register('pfBasis')}>
                <option value="CEILING">{t('payroll.pfBasis.CEILING')}</option>
                <option value="ACTUAL">{t('payroll.pfBasis.ACTUAL')}</option>
              </select>
            </FormField>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" className="size-4" {...form.register('esiApplicable')} />
              {t('payroll.salaries.esi')}
            </label>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" className="size-4" {...form.register('ptApplicable')} />
              {t('payroll.salaries.pt')}
            </label>
          </div>
          <FormField id="ps-note" label={t('payroll.salaries.note')}>
            <Input id="ps-note" className="h-11" {...form.register('note')} />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="min-h-11" disabled={!who || !templateId || form.formState.isSubmitting}>
              {t('payroll.salaries.send')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
