import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { cancelPayAdjustment, cancelPayLoan, createPayAdjustment, createPayLoan, useListPayAdjustments, useListPayLoans } from '@/api/generated/payroll/payroll';
import type { HrEmployeeSummary } from '@/api/generated/model';
import { Can } from '@/auth/Can';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { RupeeInput } from '@/components/hms/RupeeInput';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { FormField } from '@/features/admin/masters/fields';
import { isoDay } from '@/features/hr/utils';
import { parseRupees } from '@/lib/rupees';
import { EmployeePicker, ListShell, MonthText, NativeSelect, Pager, PayrollTabs, Status } from './shared';
import { usePayrollAction } from './usePayrollAction';
import { ADJUSTMENT_CODES } from './utils';

/** /payroll/adjustments: loans / advances recovered as EMIs, and one-off earnings or deductions for a month. */
export function AdjustmentsPage() {
  const { t } = useTranslation();
  const [dialog, setDialog] = useState<'loan' | 'adjustment' | null>(null);
  return (
    <div className="space-y-6">
      <PageHeader
        title={t('payroll.adjustments.title')}
        description={t('payroll.adjustments.text')}
        actions={
          <Can permission="payroll.run">
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" className="min-h-11" onClick={() => setDialog('loan')}>
                <Plus aria-hidden />
                {t('payroll.loans.new')}
              </Button>
              <Button className="min-h-11" onClick={() => setDialog('adjustment')}>
                <Plus aria-hidden />
                {t('payroll.adjustments.new')}
              </Button>
            </div>
          </Can>
        }
      />
      <PayrollTabs />
      <Adjustments />
      <Loans />
      {dialog === 'loan' && <LoanDialog onClose={() => setDialog(null)} />}
      {dialog === 'adjustment' && <AdjustmentDialog onClose={() => setDialog(null)} />}
    </div>
  );
}

function Adjustments() {
  const { t } = useTranslation();
  const [open, setOpen] = useState('true');
  const [page, setPage] = useState(1);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const { busy, run } = usePayrollAction();
  const q = useListPayAdjustments({ open: (open || undefined) as 'true' | 'false' | undefined, page, pageSize: 20 }, { query: { placeholderData: keepPreviousData } });
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{t('payroll.adjustments.list')}</h2>
        <NativeSelect className="w-52" label={t('payroll.common.show')} value={open} onChange={(v) => { setOpen(v); setPage(1); }}>
          <option value="true">{t('payroll.adjustments.open')}</option>
          <option value="">{t('payroll.common.all')}</option>
        </NativeSelect>
      </div>
      <ListShell isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} count={q.data?.items.length} empty={t('payroll.adjustments.empty')}>
        <Table aria-label={t('payroll.adjustments.list')}>
          <TableHeader>
            <TableRow>
              <TableHead>{t('payroll.common.employee')}</TableHead>
              <TableHead>{t('payroll.runs.month')}</TableHead>
              <TableHead>{t('payroll.adjustments.label')}</TableHead>
              <TableHead className="text-right">{t('payroll.adjustments.amount')}</TableHead>
              <TableHead>{t('payroll.adjustments.paidIn')}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.data?.items.map((a) => (
              <TableRow key={a.id} className={a.cancelled ? 'opacity-60' : ''}>
                <TableCell>
                  <div className="font-medium">{a.employee.name}</div>
                  <div className="font-mono text-xs text-muted-foreground">{a.employee.empNo}</div>
                </TableCell>
                <TableCell>
                  <MonthText month={a.month} />
                </TableCell>
                <TableCell>
                  {a.label}
                  <div className="text-xs text-muted-foreground">
                    {t(`payroll.kind.${a.kind}`)} · {t(`payroll.adjustmentCode.${a.code}`, { defaultValue: a.code })}
                    {!a.taxable && ` · ${t('payroll.adjustments.notTaxable')}`}
                  </div>
                </TableCell>
                <TableCell className="text-right">
                  <Money paise={a.kind === 'DEDUCTION' ? -a.amount : a.amount} className={a.kind === 'DEDUCTION' ? 'text-destructive' : ''} />
                </TableCell>
                <TableCell className="text-sm">{a.cancelled ? t('payroll.status.CANCELLED') : (a.run?.runNo ?? '—')}</TableCell>
                <TableCell className="text-right">
                  {!a.cancelled && !a.sourceRef && (
                    <Can permission="payroll.run">
                      <Button variant="ghost" className="min-h-11" onClick={() => setCancelling(a.id)}>
                        {t('payroll.common.cancel')}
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
      <ReasonDialog
        open={cancelling !== null}
        onOpenChange={(o) => !o && setCancelling(null)}
        title={t('payroll.adjustments.cancelTitle')}
        confirmLabel={t('payroll.common.cancel')}
        minLength={3}
        pending={busy}
        onConfirm={(reason) => void run(() => cancelPayAdjustment(cancelling!, { reason }), t('payroll.adjustments.cancelled')).then((r) => r && setCancelling(null))}
      />
    </section>
  );
}

function Loans() {
  const { t } = useTranslation();
  const [page, setPage] = useState(1);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const { busy, run } = usePayrollAction();
  const q = useListPayLoans({ open: 'true', page, pageSize: 20 }, { query: { placeholderData: keepPreviousData } });
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-semibold">{t('payroll.loans.title')}</h2>
      <ListShell isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} count={q.data?.items.length} empty={t('payroll.loans.empty')}>
        <Table aria-label={t('payroll.loans.title')}>
          <TableHeader>
            <TableRow>
              <TableHead>{t('payroll.common.employee')}</TableHead>
              <TableHead>{t('payroll.loans.kind')}</TableHead>
              <TableHead className="text-right">{t('payroll.loans.principal')}</TableHead>
              <TableHead className="text-right">{t('payroll.loans.emi')}</TableHead>
              <TableHead className="text-right">{t('payroll.loans.balance')}</TableHead>
              <TableHead>{t('payroll.common.status')}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.data?.items.map((l) => (
              <TableRow key={l.id}>
                <TableCell>
                  <div className="font-medium">{l.employee.name}</div>
                  <div className="text-xs text-muted-foreground">{l.reason}</div>
                </TableCell>
                <TableCell>
                  {t(`payroll.loanKind.${l.kind}`)}
                  <div className="text-xs text-muted-foreground">
                    {t('payroll.loans.from')} <MonthText month={l.startMonth} />
                  </div>
                </TableCell>
                <TableCell className="text-right">
                  <Money paise={l.principal} />
                </TableCell>
                <TableCell className="text-right">
                  <Money paise={l.emi} />
                </TableCell>
                <TableCell className="text-right font-medium">
                  <Money paise={l.balance} />
                </TableCell>
                <TableCell>
                  <Status value={l.status} />
                </TableCell>
                <TableCell className="text-right">
                  {l.status === 'ACTIVE' && (
                    <Can permission="payroll.run">
                      <Button variant="ghost" className="min-h-11" onClick={() => setCancelling(l.id)}>
                        {t('payroll.common.cancel')}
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
      <ReasonDialog
        open={cancelling !== null}
        onOpenChange={(o) => !o && setCancelling(null)}
        title={t('payroll.loans.cancelTitle')}
        confirmLabel={t('payroll.common.cancel')}
        minLength={3}
        pending={busy}
        onConfirm={(reason) => void run(() => cancelPayLoan(cancelling!, { reason }), t('payroll.loans.cancelled')).then((r) => r && setCancelling(null))}
      />
    </section>
  );
}

const money = z.string().refine((v) => (parseRupees(v) ?? 0) > 0, 'payroll.validation.amount');

const loanSchema = z
  .object({
    kind: z.enum(['LOAN', 'ADVANCE']),
    principal: money,
    emi: money,
    startMonth: z.string().regex(/^\d{4}-\d{2}$/, 'validation.required'),
    reason: z.string().trim().min(3, 'payroll.validation.reason'),
  })
  .refine((v) => (parseRupees(v.emi) ?? 0) <= (parseRupees(v.principal) ?? 0), { path: ['emi'], message: 'payroll.validation.emi' });

function LoanDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const { run } = usePayrollAction();
  const [who, setWho] = useState<HrEmployeeSummary | null>(null);
  const form = useForm<z.input<typeof loanSchema>, unknown, z.output<typeof loanSchema>>({
    resolver: zodResolver(loanSchema),
    defaultValues: { kind: 'LOAN', principal: '', emi: '', startMonth: isoDay(new Date()).slice(0, 7), reason: '' },
  });
  const errors = form.formState.errors;
  const submit = form.handleSubmit(async (v) => {
    if (!who) return;
    const done = await run(
      () => createPayLoan({ employeeId: who.id, kind: v.kind, principal: parseRupees(v.principal) ?? 0, emi: parseRupees(v.emi) ?? 0, startMonth: v.startMonth, reason: v.reason }),
      t('payroll.loans.created'),
    );
    if (done) onClose();
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form onSubmit={(e) => void submit(e)} noValidate className="space-y-3">
          <DialogHeader>
            <DialogTitle>{t('payroll.loans.new')}</DialogTitle>
          </DialogHeader>
          <Who who={who} setWho={setWho} />
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField id="ln-kind" label={t('payroll.loans.kind')}>
              <select id="ln-kind" className="h-11 w-full rounded-md border bg-background px-2 text-sm" {...form.register('kind')}>
                <option value="LOAN">{t('payroll.loanKind.LOAN')}</option>
                <option value="ADVANCE">{t('payroll.loanKind.ADVANCE')}</option>
              </select>
            </FormField>
            <FormField id="ln-start" label={t('payroll.loans.from')} error={errors.startMonth}>
              <Input id="ln-start" type="month" className="h-11" aria-invalid={!!errors.startMonth} {...form.register('startMonth')} />
            </FormField>
            <FormField id="ln-principal" label={t('payroll.loans.principal')} error={errors.principal}>
              <RupeeInput id="ln-principal" className="h-11" {...form.register('principal')} />
            </FormField>
            <FormField id="ln-emi" label={t('payroll.loans.emi')} error={errors.emi}>
              <RupeeInput id="ln-emi" className="h-11" {...form.register('emi')} />
            </FormField>
          </div>
          <FormField id="ln-reason" label={t('payroll.loans.reason')} error={errors.reason}>
            <Input id="ln-reason" className="h-11" aria-invalid={!!errors.reason} {...form.register('reason')} />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="min-h-11" disabled={!who || form.formState.isSubmitting}>
              {t('payroll.common.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const adjustmentSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/, 'validation.required'),
  kind: z.enum(['EARNING', 'DEDUCTION']),
  code: z.enum(ADJUSTMENT_CODES),
  label: z.string().trim().min(1, 'validation.required').max(80),
  amount: money,
  taxable: z.boolean(),
  note: z.string().trim().max(500),
});

function AdjustmentDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const { run } = usePayrollAction();
  const [who, setWho] = useState<HrEmployeeSummary | null>(null);
  const form = useForm<z.input<typeof adjustmentSchema>, unknown, z.output<typeof adjustmentSchema>>({
    resolver: zodResolver(adjustmentSchema),
    defaultValues: { month: isoDay(new Date()).slice(0, 7), kind: 'EARNING', code: 'BONUS', label: '', amount: '', taxable: true, note: '' },
  });
  const errors = form.formState.errors;
  const submit = form.handleSubmit(async (v) => {
    if (!who) return;
    const done = await run(
      () =>
        createPayAdjustment({
          employeeId: who.id,
          month: v.month,
          kind: v.kind,
          code: v.code,
          label: v.label,
          amount: parseRupees(v.amount) ?? 0,
          taxable: v.taxable,
          ...(v.note ? { note: v.note } : {}),
        }),
      t('payroll.adjustments.created'),
    );
    if (done) onClose();
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form onSubmit={(e) => void submit(e)} noValidate className="space-y-3">
          <DialogHeader>
            <DialogTitle>{t('payroll.adjustments.new')}</DialogTitle>
          </DialogHeader>
          <Who who={who} setWho={setWho} />
          <div className="grid gap-3 sm:grid-cols-3">
            <FormField id="ad-month" label={t('payroll.runs.month')} error={errors.month}>
              <Input id="ad-month" type="month" className="h-11" aria-invalid={!!errors.month} {...form.register('month')} />
            </FormField>
            <FormField id="ad-kind" label={t('payroll.structure.kind')}>
              <select id="ad-kind" className="h-11 w-full rounded-md border bg-background px-2 text-sm" {...form.register('kind')}>
                <option value="EARNING">{t('payroll.kind.EARNING')}</option>
                <option value="DEDUCTION">{t('payroll.kind.DEDUCTION')}</option>
              </select>
            </FormField>
            <FormField id="ad-code" label={t('payroll.adjustments.type')}>
              <select id="ad-code" className="h-11 w-full rounded-md border bg-background px-2 text-sm" {...form.register('code')}>
                {ADJUSTMENT_CODES.map((c) => (
                  <option key={c} value={c}>
                    {t(`payroll.adjustmentCode.${c}`)}
                  </option>
                ))}
              </select>
            </FormField>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField id="ad-label" label={t('payroll.adjustments.label')} error={errors.label}>
              <Input id="ad-label" className="h-11" aria-invalid={!!errors.label} {...form.register('label')} />
            </FormField>
            <FormField id="ad-amount" label={t('payroll.adjustments.amount')} error={errors.amount}>
              <RupeeInput id="ad-amount" className="h-11" {...form.register('amount')} />
            </FormField>
          </div>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" className="size-4" {...form.register('taxable')} />
            {t('payroll.adjustments.taxable')}
          </label>
          <FormField id="ad-note" label={t('payroll.salaries.note')}>
            <Input id="ad-note" className="h-11" {...form.register('note')} />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="min-h-11" disabled={!who || form.formState.isSubmitting}>
              {t('payroll.common.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Who({ who, setWho }: { who: HrEmployeeSummary | null; setWho: (w: HrEmployeeSummary | null) => void }) {
  const { t } = useTranslation();
  return who ? (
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
  );
}
