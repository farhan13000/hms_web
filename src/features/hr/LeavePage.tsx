import { keepPreviousData } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  applyHrLeaveFor,
  cancelHrLeave,
  carryForwardHrLeave,
  createHrLeaveType,
  decideHrLeave,
  updateHrLeaveType,
  useListHrLeave,
  useListHrLeaveTypes,
} from '@/api/generated/hr/hr';
import type { HrEmployeeSummary, HrLeaveRequest, HrLeaveType, ListHrLeaveStatus } from '@/api/generated/model';
import { Can } from '@/auth/Can';
import { useAuthStore } from '@/auth/store';
import { usePermissions } from '@/auth/usePermission';
import { ConfirmDialog } from '@/components/hms/ConfirmDialog';
import { DateText } from '@/components/hms/DateText';
import { PageHeader } from '@/components/hms/PageHeader';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { LeaveForm } from './LeaveExitTabs';
import { AnyOf, DeptSelect, EmployeePicker, HrTabs, ListShell, NativeSelect, Pager, Status } from './shared';
import { useHrAction } from './useHrAction';
import { ACCRUALS, daysText } from './utils';

const STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;

/** /hr/leave: the approval queue, leave for someone, and the leave types (spec F8). */
export function LeavePage() {
  return (
    <AnyOf permissions={['hr.view', 'hr.leave.approve']}>
      <LeaveScreen />
    </AnyOf>
  );
}

function LeaveScreen() {
  const { t } = useTranslation();
  const [status, setStatus] = useState<string>('PENDING');
  const [departmentId, setDepartmentId] = useState('');
  const [page, setPage] = useState(1);
  const q = useListHrLeave(
    { status: (status || undefined) as ListHrLeaveStatus | undefined, departmentId: departmentId || undefined, page, pageSize: 20 },
    { query: { placeholderData: keepPreviousData } },
  );
  return (
    <div>
      <PageHeader title={t('hr.leave.title')} description={t('hr.leave.text')} />
      <HrTabs />
      <div className="mb-3 flex flex-wrap gap-2">
        <NativeSelect
          className="w-48"
          label={t('hr.common.status')}
          value={status}
          onChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
        >
          <option value="">{t('hr.common.allStatuses')}</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {t(`hr.status.${s}`)}
            </option>
          ))}
        </NativeSelect>
        <DeptSelect
          className="w-64"
          value={departmentId}
          onChange={(v) => {
            setDepartmentId(v);
            setPage(1);
          }}
          allowEmpty={t('hr.common.allDepartments')}
        />
      </div>
      <ListShell isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} count={q.data?.items.length} empty={t('hr.leave.queueEmpty')}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('hr.employees.name')}</TableHead>
              <TableHead>{t('hr.leave.type')}</TableHead>
              <TableHead>{t('hr.leave.dates')}</TableHead>
              <TableHead className="text-right">{t('hr.leave.days')}</TableHead>
              <TableHead>{t('hr.common.reason')}</TableHead>
              <TableHead>{t('hr.common.status')}</TableHead>
              <TableHead>{t('common.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.data?.items.map((r) => (
              <LeaveRow key={r.id} r={r} />
            ))}
          </TableBody>
        </Table>
        <Pager page={page} pageSize={20} total={q.data?.total ?? 0} onPage={setPage} />
      </ListShell>
      <Can permission="hr.employee.manage">
        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          <ApplyFor />
          <LeaveTypes />
        </div>
      </Can>
    </div>
  );
}

function LeaveRow({ r }: { r: HrLeaveRequest }) {
  const { t } = useTranslation();
  const has = usePermissions();
  const me = useAuthStore((s) => s.user?.id);
  const { busy, run } = useHrAction();
  const [rejecting, setRejecting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const mine = r.appliedBy?.id === me;
  return (
    <TableRow>
      <TableCell>
        {r.employee.name}
        <div className="font-mono text-xs text-muted-foreground">{r.employee.empNo}</div>
      </TableCell>
      <TableCell>
        <span className="font-mono">{r.leaveType.code}</span> {r.leaveType.name}
      </TableCell>
      <TableCell>
        <DateText value={r.from} /> – <DateText value={r.to} />
        {r.halfDay && <div className="text-xs">{t('hr.leave.halfDay')}</div>}
      </TableCell>
      <TableCell className="text-right tabular-nums">{daysText(r.days)}</TableCell>
      <TableCell>
        {r.reason}
        {r.decisionNote && <div className="text-xs text-muted-foreground">{r.decisionNote}</div>}
      </TableCell>
      <TableCell>
        <Status value={r.status} />
      </TableCell>
      <TableCell>
        <div className="flex flex-wrap gap-1">
          {r.status === 'PENDING' && has('hr.leave.approve') && !mine && (
            <>
              <Button size="sm" className="min-h-11" disabled={busy} onClick={() => void run(() => decideHrLeave(r.id, { approve: true }), t('hr.leave.approved'))}>
                {t('hr.common.approve')}
              </Button>
              <Button size="sm" variant="outline" className="min-h-11" disabled={busy} onClick={() => setRejecting(true)}>
                {t('hr.common.reject')}
              </Button>
            </>
          )}
          {r.status === 'PENDING' && mine && <span className="text-xs text-muted-foreground">{t('hr.common.notYourOwn')}</span>}
          {(r.status === 'PENDING' || r.status === 'APPROVED') && has('hr.employee.manage') && (
            <Button size="sm" variant="ghost" className="min-h-11" disabled={busy} onClick={() => setCancelling(true)}>
              {t('hr.leave.cancel')}
            </Button>
          )}
        </div>
        <ReasonDialog
          open={rejecting}
          onOpenChange={setRejecting}
          title={t('hr.leave.rejectTitle', { name: r.employee.name })}
          confirmLabel={t('hr.common.reject')}
          minLength={3}
          pending={busy}
          onConfirm={(note) => void run(() => decideHrLeave(r.id, { approve: false, note }), t('hr.leave.rejected')).then((ok) => ok && setRejecting(false))}
        />
        <ReasonDialog
          open={cancelling}
          onOpenChange={setCancelling}
          title={t('hr.leave.cancelTitle')}
          confirmLabel={t('hr.leave.cancel')}
          minLength={3}
          pending={busy}
          onConfirm={(reason) => void run(() => cancelHrLeave(r.id, { reason }), t('hr.leave.cancelled')).then((ok) => ok && setCancelling(false))}
        />
      </TableCell>
    </TableRow>
  );
}

function ApplyFor() {
  const { t } = useTranslation();
  const types = useListHrLeaveTypes();
  const { busy, run } = useHrAction();
  const [employee, setEmployee] = useState<HrEmployeeSummary | null>(null);
  return (
    <section className="space-y-3 rounded-md border p-4">
      <h2 className="font-semibold">{t('hr.leave.applyForSomeone')}</h2>
      {employee ? (
        <p className="flex items-center gap-2 text-sm">
          <b>{employee.name}</b> <span className="font-mono text-xs">{employee.empNo}</span>
          <Button variant="ghost" size="sm" onClick={() => setEmployee(null)}>
            {t('hr.common.change')}
          </Button>
        </p>
      ) : (
        <EmployeePicker onPick={setEmployee} />
      )}
      {employee && types.data && <LeaveForm types={types.data} busy={busy} onSubmit={(body) => run(() => applyHrLeaveFor(employee.id, body), t('hr.leave.applied'))} />}
    </section>
  );
}

/** Leave types (policy) and the year-end carry-forward. */
function LeaveTypes() {
  const { t } = useTranslation();
  const q = useListHrLeaveTypes();
  const { busy, run } = useHrAction();
  const [carrying, setCarrying] = useState(false);
  const lastYear = new Date().getFullYear() - 1;
  return (
    <section className="space-y-3 rounded-md border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{t('hr.leaveTypes.title')}</h2>
        <Button variant="outline" className="min-h-11" onClick={() => setCarrying(true)}>
          {t('hr.leaveTypes.carryForward', { year: lastYear })}
        </Button>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('hr.shifts.code')}</TableHead>
            <TableHead>{t('hr.leaveTypes.accrual')}</TableHead>
            <TableHead className="text-right">{t('hr.leaveTypes.annual')}</TableHead>
            <TableHead className="text-right">{t('hr.leaveTypes.carryMax')}</TableHead>
            <TableHead className="text-right">{t('hr.leaveTypes.notice')}</TableHead>
            <TableHead>{t('hr.shifts.active')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {q.data?.map((lt) => (
            <TypeRow key={lt.id} lt={lt} />
          ))}
        </TableBody>
      </Table>
      <NewType />
      <ConfirmDialog
        open={carrying}
        onOpenChange={setCarrying}
        title={t('hr.leaveTypes.carryTitle', { year: lastYear })}
        description={t('hr.leaveTypes.carryText', { year: lastYear, next: lastYear + 1 })}
        confirmLabel={t('hr.leaveTypes.carryAction')}
        pending={busy}
        onConfirm={() => void run(() => carryForwardHrLeave({ year: lastYear }), t('hr.leaveTypes.carried')).then((r) => r && setCarrying(false))}
      />
    </section>
  );
}

function TypeRow({ lt }: { lt: HrLeaveType }) {
  const { t } = useTranslation();
  const { busy, run } = useHrAction();
  return (
    <TableRow>
      <TableCell>
        <span className="font-mono">{lt.code}</span> {lt.name}
        {!lt.paid && <div className="text-xs text-muted-foreground">{t('hr.leaveTypes.unpaid')}</div>}
      </TableCell>
      <TableCell>{t(`hr.accrual.${lt.accrual}`)}</TableCell>
      <TableCell className="text-right tabular-nums">{lt.unlimited ? '∞' : daysText(lt.annualDays)}</TableCell>
      <TableCell className="text-right tabular-nums">{daysText(lt.carryMaxDays)}</TableCell>
      <TableCell className="text-right tabular-nums">{lt.noticeDays}</TableCell>
      <TableCell>
        <Checkbox
          aria-label={t('hr.shifts.activeOf', { code: lt.code })}
          checked={lt.isActive}
          disabled={busy}
          onCheckedChange={(v) => void run(() => updateHrLeaveType(lt.id, { isActive: v === true }), t('hr.leaveTypes.saved'))}
        />
      </TableCell>
    </TableRow>
  );
}

function NewType() {
  const { t } = useTranslation();
  const { busy, run } = useHrAction();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [accrual, setAccrual] = useState<(typeof ACCRUALS)[number]>('YEARLY');
  const [annualDays, setAnnualDays] = useState('12');
  const [carryMaxDays, setCarryMaxDays] = useState('0');
  const [noticeDays, setNoticeDays] = useState('0');
  const [paid, setPaid] = useState(true);
  return (
    <form
      className="grid gap-2 border-t pt-3 sm:grid-cols-3"
      onSubmit={(e) => {
        e.preventDefault();
        void run(
          () =>
            createHrLeaveType({
              code,
              name: name.trim(),
              accrual,
              annualDays: Number(annualDays),
              carryMaxDays: Number(carryMaxDays),
              noticeDays: Number(noticeDays),
              paid,
            }),
          t('hr.leaveTypes.added'),
        ).then((r) => {
          if (r) {
            setCode('');
            setName('');
          }
        });
      }}
    >
      <h3 className="font-medium sm:col-span-3">{t('hr.leaveTypes.add')}</h3>
      <label className="space-y-1 text-sm">
        <span>{t('hr.shifts.code')}</span>
        <Input className="h-11 uppercase" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))} />
      </label>
      <label className="space-y-1 text-sm sm:col-span-2">
        <span>{t('hr.shifts.name')}</span>
        <Input className="h-11" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="space-y-1 text-sm">
        <span>{t('hr.leaveTypes.accrual')}</span>
        <NativeSelect value={accrual} onChange={(v) => setAccrual(v as typeof accrual)}>
          {ACCRUALS.map((a) => (
            <option key={a} value={a}>
              {t(`hr.accrual.${a}`)}
            </option>
          ))}
        </NativeSelect>
      </label>
      <label className="space-y-1 text-sm">
        <span>{t('hr.leaveTypes.annual')}</span>
        <Input type="number" step="0.5" min={0} className="h-11" value={annualDays} onChange={(e) => setAnnualDays(e.target.value)} />
      </label>
      <label className="space-y-1 text-sm">
        <span>{t('hr.leaveTypes.carryMax')}</span>
        <Input type="number" step="0.5" min={0} className="h-11" value={carryMaxDays} onChange={(e) => setCarryMaxDays(e.target.value)} />
      </label>
      <label className="space-y-1 text-sm">
        <span>{t('hr.leaveTypes.notice')}</span>
        <Input type="number" min={0} max={90} className="h-11" value={noticeDays} onChange={(e) => setNoticeDays(e.target.value)} />
      </label>
      <label className="flex min-h-11 items-center gap-2 self-end text-sm">
        <Checkbox checked={paid} onCheckedChange={(v) => setPaid(v === true)} />
        {t('hr.leaveTypes.paid')}
      </label>
      <Button type="submit" className="min-h-11 self-end" disabled={busy || code.length < 2 || name.trim().length < 2}>
        {t('hr.leaveTypes.add')}
      </Button>
    </form>
  );
}
