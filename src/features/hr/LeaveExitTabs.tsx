import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  adjustHrLeave,
  applyHrLeaveFor,
  clearHrExitItem,
  completeHrExit,
  startHrExit,
  useGetHrLeaveBalances,
  useListHrLeave,
  useListHrLeaveTypes,
  withdrawHrExit,
} from '@/api/generated/hr/hr';
import type { HrApplyLeave, HrEmployee, HrLeaveBalance, HrLeaveType } from '@/api/generated/model';
import { Can } from '@/auth/Can';
import { ConfirmDialog } from '@/components/hms/ConfirmDialog';
import { DateText } from '@/components/hms/DateText';
import { EmptyState } from '@/components/hms/EmptyState';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { NativeSelect, Status } from './shared';
import { useHrAction } from './useHrAction';
import { daysText, EXIT_TYPES, isoDay } from './utils';

/** Leave balances of a year as a table. */
export function BalancesTable({ balances }: { balances: HrLeaveBalance[] }) {
  const { t } = useTranslation();
  if (!balances.length) return <EmptyState title={t('hr.leave.noBalances')} />;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t('hr.leave.type')}</TableHead>
          <TableHead className="text-right">{t('hr.leave.opening')}</TableHead>
          <TableHead className="text-right">{t('hr.leave.accrued')}</TableHead>
          <TableHead className="text-right">{t('hr.leave.adjusted')}</TableHead>
          <TableHead className="text-right">{t('hr.leave.used')}</TableHead>
          <TableHead className="text-right">{t('hr.leave.pending')}</TableHead>
          <TableHead className="text-right">{t('hr.leave.available')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {balances.map((b) => (
          <TableRow key={b.leaveType.id}>
            <TableCell>
              <span className="font-mono">{b.leaveType.code}</span> {b.leaveType.name}
            </TableCell>
            <TableCell className="text-right tabular-nums">{daysText(b.opening)}</TableCell>
            <TableCell className="text-right tabular-nums">{daysText(b.accrued)}</TableCell>
            <TableCell className="text-right tabular-nums">{daysText(b.adjusted)}</TableCell>
            <TableCell className="text-right tabular-nums">{daysText(b.used)}</TableCell>
            <TableCell className="text-right tabular-nums">{daysText(b.pending)}</TableCell>
            <TableCell className="text-right font-semibold tabular-nums">{daysText(b.available)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** The apply-leave form (used for "apply for someone" and on My HR). */
export function LeaveForm({
  types,
  onSubmit,
  busy,
}: {
  types: HrLeaveType[];
  onSubmit: (body: HrApplyLeave) => Promise<unknown>;
  busy: boolean;
}) {
  const { t } = useTranslation();
  const usable = types.filter((x) => x.isActive);
  const [leaveTypeId, setLeaveTypeId] = useState(usable[0]?.id ?? '');
  const [from, setFrom] = useState(isoDay(new Date()));
  const [to, setTo] = useState(isoDay(new Date()));
  const [halfDay, setHalfDay] = useState(false);
  const [reason, setReason] = useState('');
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  const valid = !!leaveTypeId && to >= from && sameYear && reason.trim().length >= 3 && (!halfDay || from === to);
  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(ev) => {
        ev.preventDefault();
        void onSubmit({ leaveTypeId, from, to, halfDay, reason: reason.trim() }).then((r) => r && setReason(''));
      }}
    >
      <label className="space-y-1 text-sm sm:col-span-2">
        <span>{t('hr.leave.type')}</span>
        <NativeSelect value={leaveTypeId} onChange={setLeaveTypeId}>
          {usable.map((x) => (
            <option key={x.id} value={x.id}>
              {x.code} · {x.name}
            </option>
          ))}
        </NativeSelect>
      </label>
      <label className="space-y-1 text-sm">
        <span>{t('hr.leave.from')}</span>
        <Input type="date" className="h-11" value={from} onChange={(ev) => { setFrom(ev.target.value); if (ev.target.value > to) setTo(ev.target.value); }} />
      </label>
      <label className="space-y-1 text-sm">
        <span>{t('hr.leave.to')}</span>
        <Input type="date" className="h-11" value={to} min={from} onChange={(ev) => setTo(ev.target.value)} />
      </label>
      <label className="flex min-h-11 items-center gap-2 text-sm sm:col-span-2">
        <Checkbox checked={halfDay} disabled={from !== to} onCheckedChange={(v) => setHalfDay(v === true)} />
        {t('hr.leave.halfDay')}
      </label>
      {!sameYear && <p className="text-sm text-destructive sm:col-span-2">{t('hr.leave.splitYears')}</p>}
      <label className="space-y-1 text-sm sm:col-span-2">
        <span>{t('hr.common.reason')}</span>
        <Textarea rows={2} value={reason} onChange={(ev) => setReason(ev.target.value)} />
      </label>
      <Button type="submit" className="min-h-11 sm:w-fit" disabled={busy || !valid}>
        {t('hr.leave.apply')}
      </Button>
    </form>
  );
}

/** An employee's balances, requests, an adjustment (comp-off / correction) and "apply for them". */
export function LeaveTab({ e }: { e: HrEmployee }) {
  const { t } = useTranslation();
  const [year, setYear] = useState(new Date().getFullYear());
  const balances = useGetHrLeaveBalances(e.id, { year });
  const requests = useListHrLeave({ employeeId: e.id, pageSize: 20 });
  const types = useListHrLeaveTypes();
  const { busy, run } = useHrAction();
  const [adjType, setAdjType] = useState('');
  const [adjDays, setAdjDays] = useState('1');
  const [adjReason, setAdjReason] = useState('');
  const adjValid = !!adjType && Number(adjDays) !== 0 && Number.isInteger(Number(adjDays) * 2) && adjReason.trim().length >= 3;
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <label htmlFor="leave-year" className="text-sm font-medium">
          {t('hr.leave.year')}
        </label>
        <Input id="leave-year" type="number" className="h-11 w-28" value={year} onChange={(ev) => setYear(Number(ev.target.value) || year)} />
      </div>
      <BalancesTable balances={balances.data ?? []} />
      <section>
        <h2 className="mb-2 font-semibold">{t('hr.leave.requests')}</h2>
        {requests.data?.items.length ? (
          <ul className="divide-y rounded-md border text-sm">
            {requests.data.items.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 p-2">
                <span className="font-mono">{r.leaveType.code}</span>
                <DateText value={r.from} /> – <DateText value={r.to} /> ({daysText(r.days)})
                <span className="text-muted-foreground">{r.reason}</span>
                <span className="ml-auto">
                  <Status value={r.status} />
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title={t('hr.leave.noRequests')} />
        )}
      </section>
      {e.status !== 'EXITED' && types.data && (
        <Can permission="hr.employee.manage">
          <div className="grid gap-6 md:grid-cols-2">
            <section className="rounded-md border p-4">
              <h2 className="mb-2 font-semibold">{t('hr.leave.applyFor', { name: e.name })}</h2>
              <LeaveForm types={types.data} busy={busy} onSubmit={(body) => run(() => applyHrLeaveFor(e.id, body), t('hr.leave.applied'))} />
            </section>
            <form
              className="space-y-3 rounded-md border p-4"
              onSubmit={(ev) => {
                ev.preventDefault();
                void run(() => adjustHrLeave(e.id, { leaveTypeId: adjType, year, days: Number(adjDays), reason: adjReason.trim() }), t('hr.leave.adjustedDone')).then((r) => r && setAdjReason(''));
              }}
            >
              <h2 className="font-semibold">{t('hr.leave.adjust')}</h2>
              <p className="text-xs text-muted-foreground">{t('hr.leave.adjustHint')}</p>
              <NativeSelect label={t('hr.leave.type')} value={adjType} onChange={setAdjType}>
                <option value="">{t('hr.leave.chooseType')}</option>
                {types.data.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.code} · {x.name}
                  </option>
                ))}
              </NativeSelect>
              <label className="block space-y-1 text-sm">
                <span>{t('hr.leave.days')}</span>
                <Input type="number" step="0.5" className="h-11" value={adjDays} onChange={(ev) => setAdjDays(ev.target.value)} />
              </label>
              <label className="block space-y-1 text-sm">
                <span>{t('hr.common.reason')}</span>
                <Input className="h-11" value={adjReason} onChange={(ev) => setAdjReason(ev.target.value)} />
              </label>
              <Button type="submit" className="min-h-11" disabled={busy || !adjValid}>
                {t('hr.leave.adjust')}
              </Button>
            </form>
          </div>
        </Can>
      )}
    </div>
  );
}

/** Exit (spec F12): start with the notice, tick the clearance, complete on / after the last day, or withdraw. */
export function ExitTab({ e }: { e: HrEmployee }) {
  const { t } = useTranslation();
  const { busy, run } = useHrAction();
  const [type, setType] = useState<(typeof EXIT_TYPES)[number]>('RESIGNATION');
  const [noticeDate, setNoticeDate] = useState(isoDay(new Date()));
  const [lastWorkingDay, setLastWorkingDay] = useState(isoDay(new Date()));
  const [reason, setReason] = useState('');
  const [completing, setCompleting] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const x = e.exit as (typeof e.exit & { id?: string }) | null;

  if (x?.id) {
    const today = isoDay(new Date());
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Status value={x.status} />
          <span>{t(`hr.exitType.${x.type}`)}</span>·
          <span>
            {t('hr.exit.notice')} <DateText value={x.noticeDate} />
          </span>
          ·
          <span>
            {t('hr.exit.lastDay')} <DateText value={x.lastWorkingDay} />
          </span>
          <span className="text-muted-foreground">· {x.reason}</span>
        </div>
        <section>
          <h2 className="mb-2 font-semibold">{t('hr.exit.clearance', { count: x.clearancePending })}</h2>
          <ul className="divide-y rounded-md border">
            {x.clearance.map((c) => (
              <li key={c.key} className="flex flex-wrap items-center gap-3 p-2 text-sm">
                <label className="flex min-h-11 flex-1 items-center gap-3">
                  <Checkbox
                    checked={c.cleared}
                    disabled={busy || x.status !== 'INITIATED'}
                    onCheckedChange={(v) => void run(() => clearHrExitItem(x.id, c.key, { cleared: v === true }))}
                  />
                  {c.label}
                </label>
                {c.clearedBy && <span className="text-xs text-muted-foreground">{c.clearedBy.name}</span>}
              </li>
            ))}
          </ul>
        </section>
        {x.status === 'INITIATED' && (
          <Can permission="hr.exit.manage">
            <div className="flex flex-wrap gap-2">
              <Button className="min-h-11" disabled={busy || x.lastWorkingDay > today} onClick={() => setCompleting(true)}>
                {t('hr.exit.complete')}
              </Button>
              <Button variant="outline" className="min-h-11" disabled={busy || x.lastWorkingDay < today} onClick={() => setWithdrawing(true)}>
                {t('hr.exit.withdraw')}
              </Button>
              {x.lastWorkingDay > today && <p className="w-full text-sm text-muted-foreground">{t('hr.exit.completeLater')}</p>}
            </div>
          </Can>
        )}
        <ConfirmDialog
          open={completing}
          onOpenChange={setCompleting}
          title={t('hr.exit.completeTitle', { name: e.name })}
          description={t('hr.exit.completeText')}
          confirmLabel={t('hr.exit.complete')}
          destructive
          pending={busy}
          onConfirm={() => void run(() => completeHrExit(x.id), t('hr.exit.completed')).then((r) => r && setCompleting(false))}
        />
        <ReasonDialog
          open={withdrawing}
          onOpenChange={setWithdrawing}
          title={t('hr.exit.withdrawTitle')}
          confirmLabel={t('hr.exit.withdraw')}
          minLength={3}
          pending={busy}
          onConfirm={(r) => void run(() => withdrawHrExit(x.id, { reason: r }), t('hr.exit.withdrawn')).then((ok) => ok && setWithdrawing(false))}
        />
      </div>
    );
  }

  if (e.status === 'EXITED') return <EmptyState title={t('hr.exit.exited')} />;
  return (
    <Can permission="hr.exit.manage" fallback={<EmptyState title={t('hr.exit.none')} />}>
      <form
        className="grid max-w-2xl gap-3 rounded-md border p-4 sm:grid-cols-3"
        onSubmit={(ev) => {
          ev.preventDefault();
          void run(() => startHrExit(e.id, { type, noticeDate, lastWorkingDay, reason: reason.trim() }), t('hr.exit.started'));
        }}
      >
        <h2 className="font-semibold sm:col-span-3">{t('hr.exit.start')}</h2>
        <label className="space-y-1 text-sm">
          <span>{t('hr.exit.type')}</span>
          <NativeSelect value={type} onChange={(v) => setType(v as typeof type)}>
            {EXIT_TYPES.map((k) => (
              <option key={k} value={k}>
                {t(`hr.exitType.${k}`)}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="space-y-1 text-sm">
          <span>{t('hr.exit.notice')}</span>
          <Input type="date" className="h-11" value={noticeDate} onChange={(ev) => setNoticeDate(ev.target.value)} />
        </label>
        <label className="space-y-1 text-sm">
          <span>{t('hr.exit.lastDay')}</span>
          <Input type="date" className="h-11" min={noticeDate} value={lastWorkingDay} onChange={(ev) => setLastWorkingDay(ev.target.value)} />
        </label>
        <label className="space-y-1 text-sm sm:col-span-3">
          <span>{t('hr.common.reason')}</span>
          <Textarea rows={2} value={reason} onChange={(ev) => setReason(ev.target.value)} />
        </label>
        <p className="text-xs text-muted-foreground sm:col-span-3">{t('hr.exit.startHint')}</p>
        <Button type="submit" className="min-h-11 sm:w-fit" disabled={busy || reason.trim().length < 3 || lastWorkingDay < noticeDate}>
          {t('hr.exit.start')}
        </Button>
      </form>
    </Can>
  );
}
