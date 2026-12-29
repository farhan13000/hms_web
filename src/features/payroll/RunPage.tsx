import { Check, Circle } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import {
  approvePayRun,
  calculatePayRun,
  cancelPayRun,
  generatePayFiling,
  makePayBankFile,
  markPayRunPaid,
  reopenPayRun,
  reviewPayRun,
  setPayCreditStatus,
  updatePayRunInput,
  useGetPayRun,
  useGetPayRunVariance,
  useListPayRunInputs,
  useListPayRunSlips,
} from '@/api/generated/payroll/payroll';
import type { PayRun, PayRunInput, PaySlipSummary } from '@/api/generated/model';
import { Can } from '@/auth/Can';
import { usePermissions } from '@/auth/usePermission';
import { useAuthStore } from '@/auth/store';
import { DateText } from '@/components/hms/DateText';
import { ErrorState } from '@/components/hms/ErrorState';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { isoDay } from '@/features/hr/utils';
import { cn } from '@/lib/utils';
import { Figure, FileLink, ListShell, MonthText, PayrollTabs, Status } from './shared';
import { usePayrollAction } from './usePayrollAction';
import { approveBlock, changeText, currentStep, daysText, hoursText, parseHours, periodFor, STEPS, type Step } from './utils';

/** /payroll/runs/:id: the run wizard (spec W5): inputs → calculate → review → approve → bank → paid → filed. */
export function RunPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const q = useGetPayRun(id);
  if (q.isLoading) return <Skeleton className="h-64 w-full" />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const run = q.data;
  return (
    <div className="space-y-4">
      <PageHeader
        title={
          <>
            {t('payroll.run.title', { no: run.runNo })} · <MonthText month={run.month} />
          </>
        }
        description={run.employee ? t('payroll.runs.fnfFor', { name: run.employee.name }) : t('payroll.run.monthly')}
        actions={<RunActions run={run} />}
      />
      <PayrollTabs />
      <div className="flex items-center gap-2">
        <Status value={run.status} />
        {run.reopenCount > 0 && <span className="text-sm text-muted-foreground">{t('payroll.run.reopened', { count: run.reopenCount })}</span>}
        {run.cancelReason && <span className="text-sm text-muted-foreground">{run.cancelReason}</span>}
      </div>
      {run.status !== 'CANCELLED' && <Stepper run={run} />}
      <Totals run={run} />
      {run.skipped.length > 0 && (
        <details className="rounded-md border p-3 text-sm">
          <summary className="cursor-pointer font-medium">{t('payroll.run.skipped', { count: run.skipped.length })}</summary>
          <ul className="mt-2 space-y-1">
            {run.skipped.map((s) => (
              <li key={s.employee.id}>
                {s.employee.name} <span className="font-mono text-xs text-muted-foreground">{s.employee.empNo}</span> ·{' '}
                {t(`payroll.skip.${s.reason}`, { defaultValue: s.reason })}
              </li>
            ))}
          </ul>
        </details>
      )}
      <StepBody run={run} />
    </div>
  );
}

/** The steps with done / now / later marks. */
function Stepper({ run }: { run: PayRun }) {
  const { t } = useTranslation();
  const now = STEPS.indexOf(currentStep(run.status));
  const finished = run.status === 'FILED';
  return (
    <ol aria-label={t('payroll.run.steps')} className="flex flex-wrap gap-2 text-sm">
      {STEPS.map((s, i) => {
        const done = finished || i < now;
        const current = !finished && i === now;
        return (
          <li
            key={s}
            aria-current={current ? 'step' : undefined}
            className={cn(
              'inline-flex min-h-9 items-center gap-1 rounded-full border px-3',
              done && 'border-transparent bg-muted text-muted-foreground',
              current && 'border-primary font-semibold text-foreground',
            )}
          >
            {done ? <Check className="size-4" aria-hidden /> : <Circle className="size-3" aria-hidden />}
            {t(`payroll.step.${s}`)}
          </li>
        );
      })}
    </ol>
  );
}

function Totals({ run }: { run: PayRun }) {
  const { t } = useTranslation();
  const tt = run.totals;
  if (!run.calculatedAt) return null;
  return (
    <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
      <Figure label={t('payroll.run.headcount')}>{tt.headcount}</Figure>
      <Figure label={t('payroll.run.gross')}>
        <Money paise={tt.gross} />
      </Figure>
      <Figure label={t('payroll.run.deductions')}>
        <Money paise={tt.deductions} />
      </Figure>
      <Figure label={t('payroll.run.net')}>
        <Money paise={tt.net} />
      </Figure>
      <Figure label={t('payroll.run.employerCost')}>
        <Money paise={tt.employerCost} />
      </Figure>
      <Figure label={t('payroll.run.held')}>{tt.held}</Figure>
    </div>
  );
}

/** Cancel (before approval, unlocks the month) and reopen (after approval, before the bank file). */
function RunActions({ run }: { run: PayRun }) {
  const { t } = useTranslation();
  const { busy, run: act } = usePayrollAction();
  const [dialog, setDialog] = useState<'cancel' | 'reopen' | null>(null);
  const canCancel = ['FROZEN', 'CALCULATED', 'REVIEWED'].includes(run.status);
  return (
    <div className="flex flex-wrap gap-2">
      {canCancel && (
        <Can permission="payroll.run">
          <Button variant="outline" className="min-h-11" onClick={() => setDialog('cancel')}>
            {t('payroll.run.cancel')}
          </Button>
        </Can>
      )}
      {run.status === 'APPROVED' && (
        <Can permission="payroll.reopen">
          <Button variant="outline" className="min-h-11" onClick={() => setDialog('reopen')}>
            {t('payroll.run.reopen')}
          </Button>
        </Can>
      )}
      <ReasonDialog
        open={dialog !== null}
        onOpenChange={(o) => !o && setDialog(null)}
        title={dialog === 'reopen' ? t('payroll.run.reopenTitle') : t('payroll.run.cancelTitle')}
        description={dialog === 'reopen' ? t('payroll.run.reopenText') : t('payroll.run.cancelText')}
        confirmLabel={dialog === 'reopen' ? t('payroll.run.reopen') : t('payroll.run.cancel')}
        minLength={3}
        pending={busy}
        onConfirm={(reason) =>
          void act(
            () => (dialog === 'reopen' ? reopenPayRun(run.id, { reason }) : cancelPayRun(run.id, { reason })),
            dialog === 'reopen' ? t('payroll.run.reopenedDone') : t('payroll.run.cancelledDone'),
          ).then((r) => r && setDialog(null))
        }
      />
    </div>
  );
}

/** What to do now, by status. */
function StepBody({ run }: { run: PayRun }) {
  const { t } = useTranslation();
  const step: Step = currentStep(run.status);
  if (run.status === 'CANCELLED') return <Slips run={run} />;
  if (step === 'inputs') return <InputsStep run={run} />;
  return (
    <div className="space-y-4">
      {step === 'review' && <ReviewStep run={run} />}
      {step === 'approve' && <ApproveStep run={run} />}
      {step === 'bank' && <BankStep run={run} />}
      {step === 'paid' && <CreditsStep run={run} />}
      {step === 'filed' && <FilingStep run={run} />}
      <Variance run={run} />
      <Slips run={run} />
      {['CALCULATED', 'REVIEWED'].includes(run.status) && (
        <details className="rounded-md border p-3">
          <summary className="min-h-11 cursor-pointer content-center font-medium">{t('payroll.inputs.edit')}</summary>
          <Inputs run={run} />
        </details>
      )}
    </div>
  );
}

// ---- inputs --------------------------------------------------------------------------------------------------------

function InputsStep({ run }: { run: PayRun }) {
  const { t } = useTranslation();
  const { busy, run: act } = usePayrollAction();
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">{t('payroll.inputs.title')}</h2>
          <p className="text-sm text-muted-foreground">{t('payroll.inputs.text')}</p>
        </div>
        <Can permission="payroll.run">
          <Button className="min-h-11" disabled={busy} onClick={() => void act(() => calculatePayRun(run.id), t('payroll.inputs.calculated'))}>
            {t('payroll.inputs.calculate')}
          </Button>
        </Can>
      </div>
      {run.otPending > 0 && <p className="text-sm text-amber-700 dark:text-amber-400">{t('payroll.inputs.otPending', { count: run.otPending })}</p>}
      <Inputs run={run} />
    </section>
  );
}

/** Paid / LOP days, nights and overtime per person; payroll approves overtime (BR-09). */
function Inputs({ run }: { run: PayRun }) {
  const { t } = useTranslation();
  const q = useListPayRunInputs(run.id);
  return (
    <ListShell isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} count={q.data?.length} empty={t('payroll.inputs.empty')}>
      <Table aria-label={t('payroll.inputs.title')}>
        <TableHeader>
          <TableRow>
            <TableHead>{t('payroll.common.employee')}</TableHead>
            <TableHead className="text-right">{t('payroll.inputs.paidDays')}</TableHead>
            <TableHead className="text-right">{t('payroll.inputs.lopDays')}</TableHead>
            <TableHead className="text-right">{t('payroll.inputs.nights')}</TableHead>
            <TableHead className="text-right">{t('payroll.inputs.otWorked')}</TableHead>
            <TableHead>{t('payroll.inputs.otApproved')}</TableHead>
            <TableHead>{t('payroll.inputs.bank')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {q.data?.map((i) => (
            <InputRow key={i.employee.id} runId={run.id} input={i} />
          ))}
        </TableBody>
      </Table>
    </ListShell>
  );
}

function InputRow({ runId, input }: { runId: string; input: PayRunInput }) {
  const { t } = useTranslation();
  const has = usePermissions();
  const { busy, run } = usePayrollAction();
  const [hours, setHours] = useState(hoursText(input.otApprovedMinutes));
  const minutes = parseHours(hours);
  const changed = minutes !== null && minutes !== input.otApprovedMinutes;
  const tooMuch = minutes !== null && minutes > input.otMinutes;
  const field = `ot-${input.employee.id}`;
  return (
    <TableRow>
      <TableCell>
        <div className="font-medium">{input.employee.name}</div>
        <div className="font-mono text-xs text-muted-foreground">{input.employee.empNo}</div>
        {input.skipReason && <div className="text-xs text-destructive">{input.skipReason}</div>}
      </TableCell>
      <TableCell className="text-right tabular-nums">
        {daysText(input.paidDays)} / {input.monthDays}
      </TableCell>
      <TableCell className="text-right tabular-nums">{daysText(input.lopDays)}</TableCell>
      <TableCell className="text-right tabular-nums">{input.nights}</TableCell>
      <TableCell className="text-right tabular-nums">{hoursText(input.otMinutes)}</TableCell>
      <TableCell>
        {input.otMinutes > 0 && has('payroll.run') ? (
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (changed && !tooMuch) void run(() => updatePayRunInput(runId, input.employee.id, { otApprovedMinutes: minutes }), t('payroll.inputs.otSaved'));
            }}
          >
            <label htmlFor={field} className="sr-only">
              {t('payroll.inputs.otApprovedFor', { name: input.employee.name })}
            </label>
            <Input id={field} inputMode="decimal" className="h-11 w-20" value={hours} aria-invalid={minutes === null || tooMuch} onChange={(e) => setHours(e.target.value)} />
            <Button type="submit" variant="outline" className="min-h-11" disabled={busy || !changed || tooMuch}>
              {t('payroll.common.save')}
            </Button>
            {tooMuch && <span className="text-xs text-destructive">{t('payroll.inputs.otTooMuch')}</span>}
          </form>
        ) : (
          <span className="tabular-nums">{hoursText(input.otApprovedMinutes)}</span>
        )}
      </TableCell>
      <TableCell>{input.bankVerified ? t('payroll.inputs.verified') : <span className="text-destructive">{t('payroll.inputs.notVerified')}</span>}</TableCell>
    </TableRow>
  );
}

// ---- review / approve ----------------------------------------------------------------------------------------------

function ReviewStep({ run }: { run: PayRun }) {
  const { t } = useTranslation();
  const { busy, run: act } = usePayrollAction();
  return (
    <StepCard title={t('payroll.review.title')} text={t('payroll.review.text')}>
      <Can permission="payroll.run">
        <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => void act(() => calculatePayRun(run.id), t('payroll.inputs.calculated'))}>
          {t('payroll.review.recalculate')}
        </Button>
        <Button className="min-h-11" disabled={busy} onClick={() => void act(() => reviewPayRun(run.id), t('payroll.review.done'))}>
          {t('payroll.review.markReviewed')}
        </Button>
      </Can>
    </StepCard>
  );
}

/** Approval by someone who neither prepared nor reviewed the run (BR-11, maker-checker). */
function ApproveStep({ run }: { run: PayRun }) {
  const { t } = useTranslation();
  const userId = useAuthStore((s) => s.user?.id);
  const has = usePermissions();
  const { busy, run: act } = usePayrollAction();
  const block = approveBlock(run, userId);
  return (
    <StepCard
      title={t('payroll.approve.title')}
      text={t('payroll.approve.text', { preparer: run.preparedBy?.name ?? '—', reviewer: run.reviewedBy?.name ?? '—' })}
    >
      {has('payroll.approve') ? (
        <>
          {block && <p className="text-sm text-amber-700 dark:text-amber-400">{t(`payroll.approve.block.${block}`)}</p>}
          <Button className="min-h-11" disabled={busy || !!block} onClick={() => void act(() => approvePayRun(run.id), t('payroll.approve.done'))}>
            {t('payroll.approve.approve')}
          </Button>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">{t('payroll.approve.waiting')}</p>
      )}
    </StepCard>
  );
}

// ---- bank ----------------------------------------------------------------------------------------------------------

function BankStep({ run }: { run: PayRun }) {
  const { t } = useTranslation();
  const { busy, run: act } = usePayrollAction();
  return (
    <StepCard title={t('payroll.bank.title')} text={t('payroll.bank.text', { count: run.totals.held })}>
      <Can permission="payroll.bank">
        <Button
          className="min-h-11"
          disabled={busy}
          onClick={() => void act(() => makePayBankFile(run.id, { retryFailed: false }), t('payroll.bank.made'))}
        >
          {t('payroll.bank.make')}
        </Button>
      </Can>
    </StepCard>
  );
}

/** The bank's answer per person (default OK), then paid. Failed credits go into a new file later. */
function CreditsStep({ run }: { run: PayRun }) {
  const { t } = useTranslation();
  const has = usePermissions();
  const q = useListPayRunSlips(run.id);
  const { busy, run: act } = usePayrollAction();
  const [failed, setFailed] = useState<Set<string>>(new Set());
  const [paidOn, setPaidOn] = useState(() => isoDay(new Date()));
  const pending = (q.data ?? []).filter((s) => s.credit === 'PENDING');
  const toggle = (id: string) =>
    setFailed((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  return (
    <StepCard title={t('payroll.credits.title')} text={t('payroll.credits.text')}>
      <div className="w-full space-y-3">
        <div className="text-sm">
          {t('payroll.bank.file')}: <FileLink file={run.bankFile} />
        </div>
        {has('payroll.bank') && pending.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm font-medium">{t('payroll.credits.pending', { count: pending.length })}</p>
            <ul className="max-h-60 space-y-1 overflow-auto">
              {pending.map((s) => (
                <li key={s.id}>
                  <label className="flex min-h-11 items-center gap-2 text-sm">
                    <input type="checkbox" className="size-4" checked={failed.has(s.employee.id)} onChange={() => toggle(s.employee.id)} />
                    {t('payroll.credits.markFailed', { name: s.employee.name })}
                    <Money paise={s.net} className="ml-auto" />
                  </label>
                </li>
              ))}
            </ul>
            <Button
              variant="outline"
              className="min-h-11"
              disabled={busy}
              onClick={() =>
                void act(
                  () =>
                    setPayCreditStatus(run.id, {
                      items: pending.map((s) => ({ employeeId: s.employee.id, status: failed.has(s.employee.id) ? 'FAILED' : 'OK' })),
                    }),
                  t('payroll.credits.saved'),
                ).then(() => setFailed(new Set()))
              }
            >
              {t('payroll.credits.save')}
            </Button>
          </div>
        )}
        {has('payroll.bank') && (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void act(() => markPayRunPaid(run.id, { paidOn }), t('payroll.credits.paidDone'));
            }}
          >
            <div className="space-y-1">
              <label htmlFor="paid-on" className="text-sm font-medium">
                {t('payroll.credits.paidOn')}
              </label>
              <Input id="paid-on" type="date" className="h-11" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
            </div>
            <Button type="submit" className="min-h-11" disabled={busy || !paidOn}>
              {t('payroll.credits.markPaid')}
            </Button>
          </form>
        )}
        <RetryFailed run={run} />
      </div>
    </StepCard>
  );
}

function RetryFailed({ run }: { run: PayRun }) {
  const { t } = useTranslation();
  const { busy, run: act } = usePayrollAction();
  if (run.credits.failed === 0) return null;
  return (
    <Can permission="payroll.bank">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-destructive">{t('payroll.credits.failedCount', { count: run.credits.failed })}</span>
        <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => void act(() => makePayBankFile(run.id, { retryFailed: true }), t('payroll.bank.made'))}>
          {t('payroll.credits.retry')}
        </Button>
      </div>
    </Can>
  );
}

// ---- statutory -----------------------------------------------------------------------------------------------------

const MONTHLY_FILINGS = ['PF_ECR', 'ESI', 'PT', 'LWF'] as const;

function FilingStep({ run }: { run: PayRun }) {
  const { t } = useTranslation();
  const { busy, run: act } = usePayrollAction();
  const [made, setMade] = useState<Record<string, { url: string; name: string } | null>>({});
  return (
    <StepCard title={run.status === 'FILED' ? t('payroll.filing.filedTitle') : t('payroll.filing.title')} text={t('payroll.filing.text')}>
      <div className="w-full space-y-3">
        <Can permission="payroll.statutory">
          <div className="flex flex-wrap gap-2">
            {MONTHLY_FILINGS.map((type) => (
              <Button
                key={type}
                variant="outline"
                className="min-h-11"
                disabled={busy}
                onClick={() =>
                  void act(() => generatePayFiling(type, { period: periodFor(type, run.month) }), t('payroll.filing.made', { type: t(`payroll.filingType.${type}`) })).then(
                    (f) => f && setMade((m) => ({ ...m, [type]: f.file })),
                  )
                }
              >
                {t('payroll.filing.generate', { type: t(`payroll.filingType.${type}`) })}
              </Button>
            ))}
          </div>
        </Can>
        {Object.entries(made).map(([type, file]) => (
          <div key={type} className="text-sm">
            {t(`payroll.filingType.${type}`)}: <FileLink file={file} />
          </div>
        ))}
        <Link className="inline-flex min-h-11 items-center text-sm underline-offset-4 hover:underline" to="/payroll/statutory">
          {t('payroll.filing.challans')}
        </Link>
        <RetryFailed run={run} />
        {run.paidOn && (
          <p className="text-sm text-muted-foreground">
            {t('payroll.credits.paidOn')}: <DateText value={run.paidOn} />
          </p>
        )}
      </div>
    </StepCard>
  );
}

// ---- payslips and variance -----------------------------------------------------------------------------------------

function StepCard({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <section className="rounded-md border p-4">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mb-3 text-sm text-muted-foreground">{text}</p>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </section>
  );
}

/** Month-on-month changes above the alert threshold, joiners and leavers. */
function Variance({ run }: { run: PayRun }) {
  const { t } = useTranslation();
  const q = useGetPayRunVariance(run.id, { query: { enabled: !!run.calculatedAt } });
  const v = q.data;
  if (!v || (!v.rows.length && !v.joiners.length && !v.leavers.length)) return null;
  return (
    <section className="rounded-md border border-amber-300 p-3 text-sm dark:border-amber-800">
      <h2 className="font-semibold">{t('payroll.variance.title', { pct: v.thresholdBp / 100 })}</h2>
      {v.joiners.length > 0 && <p>{t('payroll.variance.joiners', { names: v.joiners.map((e) => e.name).join(', ') })}</p>}
      {v.leavers.length > 0 && <p>{t('payroll.variance.leavers', { names: v.leavers.map((e) => e.name).join(', ') })}</p>}
      {v.rows.length > 0 && (
        <ul className="mt-1 list-disc pl-5">
          {v.rows.map((r) => (
            <li key={r.id}>
              {r.employee.name}: <Money paise={r.lastNet ?? 0} /> → <Money paise={r.net} /> ({changeText(r.changeBp)})
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Slips({ run }: { run: PayRun }) {
  const { t } = useTranslation();
  const q = useListPayRunSlips(run.id, { query: { enabled: !!run.calculatedAt } });
  if (!run.calculatedAt) return null;
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-semibold">{t('payroll.slips.title')}</h2>
      <ListShell isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} count={q.data?.length} empty={t('payroll.slips.empty')}>
        <Table aria-label={t('payroll.slips.title')}>
          <TableHeader>
            <TableRow>
              <TableHead>{t('payroll.common.employee')}</TableHead>
              <TableHead className="text-right">{t('payroll.run.gross')}</TableHead>
              <TableHead className="text-right">{t('payroll.run.deductions')}</TableHead>
              <TableHead className="text-right">{t('payroll.run.net')}</TableHead>
              <TableHead className="text-right">{t('payroll.slips.change')}</TableHead>
              <TableHead>{t('payroll.slips.credit')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.data?.map((s) => (
              <SlipRow key={s.id} s={s} />
            ))}
          </TableBody>
        </Table>
      </ListShell>
    </section>
  );
}

function SlipRow({ s }: { s: PaySlipSummary }) {
  const { t } = useTranslation();
  return (
    <TableRow>
      <TableCell>
        <Link className="font-medium underline-offset-4 hover:underline" to={`/payroll/payslips/${s.id}`}>
          {s.employee.name}
        </Link>
        <div className="font-mono text-xs text-muted-foreground">{s.employee.empNo}</div>
      </TableCell>
      <TableCell className="text-right">
        <Money paise={s.gross} />
      </TableCell>
      <TableCell className="text-right">
        <Money paise={s.deductions} />
      </TableCell>
      <TableCell className="text-right font-medium">
        <Money paise={s.net} />
      </TableCell>
      <TableCell className="text-right tabular-nums">{changeText(s.changeBp)}</TableCell>
      <TableCell>
        <Status value={s.credit} />
        {s.hold && <div className="text-xs text-destructive">{t(`payroll.hold.${s.hold}`, { defaultValue: s.hold })}</div>}
        {s.creditNote && <div className="text-xs text-muted-foreground">{s.creditNote}</div>}
      </TableCell>
    </TableRow>
  );
}
