import { keepPreviousData } from '@tanstack/react-query';
import { Play, UserMinus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { createPayFullFinal, createPayRun, useListPayRuns } from '@/api/generated/payroll/payroll';
import type { HrEmployeeSummary, ListPayRunsStatus, Problem } from '@/api/generated/model';
import { problemOf } from '@/api/problem';
import { Can } from '@/auth/Can';
import { Money } from '@/components/hms/Money';
import { PageHeader } from '@/components/hms/PageHeader';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { isoDay } from '@/features/hr/utils';
import { EmployeePicker, ListShell, MonthText, NativeSelect, Pager, PayrollTabs, Status } from './shared';
import { usePayrollAction } from './usePayrollAction';
import { lastMonth, payrollErrorText, RUN_STATUSES } from './utils';

/** /payroll: the monthly and full and final runs (spec W5). */
export function RunsPage() {
  const { t } = useTranslation();
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState<'monthly' | 'fnf' | null>(null);
  const q = useListPayRuns(
    { status: (status || undefined) as ListPayRunsStatus | undefined, page, pageSize: 20 },
    { query: { placeholderData: keepPreviousData } },
  );
  return (
    <div>
      <PageHeader
        title={t('payroll.runs.title')}
        description={t('payroll.runs.text')}
        actions={
          <Can permission="payroll.run">
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" className="min-h-11" onClick={() => setDialog('fnf')}>
                <UserMinus aria-hidden />
                {t('payroll.runs.newFnf')}
              </Button>
              <Button className="min-h-11" onClick={() => setDialog('monthly')}>
                <Play aria-hidden />
                {t('payroll.runs.newMonthly')}
              </Button>
            </div>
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
        {RUN_STATUSES.map((s) => (
          <option key={s} value={s}>
            {t(`payroll.status.${s}`)}
          </option>
        ))}
      </NativeSelect>
      <ListShell isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} count={q.data?.items.length} empty={t('payroll.runs.empty')}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('payroll.runs.runNo')}</TableHead>
              <TableHead>{t('payroll.runs.month')}</TableHead>
              <TableHead className="text-right">{t('payroll.runs.people')}</TableHead>
              <TableHead className="text-right">{t('payroll.runs.net')}</TableHead>
              <TableHead>{t('payroll.common.status')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.data?.items.map((r) => (
              <TableRow key={r.id}>
                <TableCell>
                  <Link className="font-mono font-medium underline-offset-4 hover:underline" to={`/payroll/runs/${r.id}`}>
                    {r.runNo}
                  </Link>
                  {r.employee && <div className="text-xs text-muted-foreground">{t('payroll.runs.fnfFor', { name: r.employee.name })}</div>}
                </TableCell>
                <TableCell>
                  <MonthText month={r.month} />
                </TableCell>
                <TableCell className="text-right tabular-nums">{r.totals.headcount}</TableCell>
                <TableCell className="text-right">
                  <Money paise={r.totals.net} />
                </TableCell>
                <TableCell>
                  <Status value={r.status} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pager page={page} pageSize={20} total={q.data?.total ?? 0} onPage={setPage} />
      </ListShell>
      {dialog === 'monthly' && <NewRunDialog onClose={() => setDialog(null)} />}
      {dialog === 'fnf' && <FullFinalDialog onClose={() => setDialog(null)} />}
    </div>
  );
}

/**
 * Freezing a month is the attendance check: the API refuses while missed punches are open and lists the people
 * (ATTENDANCE_EXCEPTIONS). Then payroll either sends them to HR to regularise, or says how to count them.
 */
function NewRunDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [month, setMonth] = useState(() => lastMonth(isoDay(new Date())));
  const [exceptions, setExceptions] = useState<Problem | null>(null);
  const [countAs, setCountAs] = useState<'PRESENT' | 'ABSENT' | ''>('');
  const [busy, setBusy] = useState(false);
  const freeze = async () => {
    setBusy(true);
    try {
      const run = await createPayRun({ month, ...(countAs ? { missedPunchAs: countAs } : {}) });
      toast.success(t('payroll.runs.frozen', { no: run.runNo }));
      void navigate(`/payroll/runs/${run.id}`);
    } catch (err) {
      const problem = problemOf(err);
      if (problem?.code === 'ATTENDANCE_EXCEPTIONS') setExceptions(problem);
      else toast.error(payrollErrorText(t, err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void freeze();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('payroll.runs.newMonthly')}</DialogTitle>
            <DialogDescription>{t('payroll.runs.freezeText')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <label htmlFor="run-month" className="text-sm font-medium">
              {t('payroll.runs.month')}
            </label>
            <Input
              id="run-month"
              type="month"
              className="h-11"
              value={month}
              autoFocus
              onChange={(e) => {
                setMonth(e.target.value);
                setExceptions(null);
                setCountAs('');
              }}
            />
          </div>
          {exceptions && (
            <div role="alert" className="space-y-3 rounded-md border border-destructive/50 p-3 text-sm">
              <p className="font-medium">{t('payroll.runs.exceptionsTitle')}</p>
              <p className="text-muted-foreground">{exceptions.detail}</p>
              <ul className="max-h-40 list-disc overflow-auto pl-5">
                {exceptions.errors?.map((e) => (
                  <li key={e.path}>
                    <span className="font-mono">{e.path.replace(/^employees\./, '')}</span>: {e.message}
                  </li>
                ))}
              </ul>
              <fieldset className="space-y-2">
                <legend className="font-medium">{t('payroll.runs.countAs')}</legend>
                {(['PRESENT', 'ABSENT'] as const).map((v) => (
                  <label key={v} className="flex min-h-11 items-center gap-2">
                    <input type="radio" name="count-as" value={v} checked={countAs === v} onChange={() => setCountAs(v)} className="size-4" />
                    {t(`payroll.runs.countAs${v}`)}
                  </label>
                ))}
              </fieldset>
              <p className="text-muted-foreground">{t('payroll.runs.orRegularise')}</p>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="min-h-11" disabled={busy || !month || (!!exceptions && !countAs)}>
              {t('payroll.runs.freeze')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Full and final for someone whose exit is complete (the API checks the clearance, BR-20). */
function FullFinalDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [who, setWho] = useState<HrEmployeeSummary | null>(null);
  const { busy, run } = usePayrollAction();
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('payroll.runs.newFnf')}</DialogTitle>
          <DialogDescription>{t('payroll.runs.fnfText')}</DialogDescription>
        </DialogHeader>
        {who ? (
          <div className="flex min-h-11 items-center justify-between rounded-md border px-3">
            <span>
              {who.name} <span className="font-mono text-xs text-muted-foreground">{who.empNo}</span>
            </span>
            <Button variant="ghost" className="min-h-11" onClick={() => setWho(null)}>
              {t('payroll.common.change')}
            </Button>
          </div>
        ) : (
          <EmployeePicker onPick={setWho} />
        )}
        <DialogFooter>
          <Button variant="outline" className="min-h-11" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            className="min-h-11"
            disabled={busy || !who}
            onClick={() =>
              void run(() => createPayFullFinal({ employeeId: who!.id })).then((r) => {
                if (r) {
                  toast.success(t('payroll.runs.frozen', { no: r.runNo }));
                  void navigate(`/payroll/runs/${r.id}`);
                }
              })
            }
          >
            {t('payroll.runs.startFnf')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
