import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { applyHrLeave, cancelHrLeave, requestHrRegularisation, useGetHrMe, useGetHrMyAttendance, useListHrLeaveTypes } from '@/api/generated/hr/hr';
import type { HrMe } from '@/api/generated/model';
import { problemOf } from '@/api/problem';
import { DateText } from '@/components/hms/DateText';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { formatTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Expiry } from './CredentialsTab';
import { BalancesTable, LeaveForm } from './LeaveExitTabs';
import { Status } from './shared';
import { useHrAction } from './useHrAction';
import { addDays, daysText, isoDay, shiftClass, weekday } from './utils';

/** /me/hr: self-service for every staff member (spec W9): my roster, leave, attendance, reminders. */
export function MyHrPage() {
  const { t } = useTranslation();
  const q = useGetHrMe({ query: { retry: false } });
  if (q.isLoading) return <Skeleton className="h-64 w-full" />;
  if (problemOf(q.error)?.code === 'NOT_AN_EMPLOYEE') {
    return (
      <div>
        <PageHeader title={t('hr.me.title')} />
        <EmptyState title={t('hr.me.notEmployee')} description={t('hr.me.notEmployeeText')} />
      </div>
    );
  }
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  return <Me me={q.data} />;
}

function Me({ me }: { me: HrMe }) {
  const { t, i18n } = useTranslation();
  const types = useListHrLeaveTypes();
  const { busy, run } = useHrAction();
  const [cancelling, setCancelling] = useState<string | null>(null);
  const alerts = me.credentials.filter((c) => c.state === 'EXPIRED' || c.state === 'EXPIRING');
  const today = isoDay(new Date());
  return (
    <div className="space-y-8">
      <PageHeader
        title={t('hr.me.title')}
        description={`${me.employee.name} · ${me.employee.empNo} · ${me.employee.designation}${me.employee.department ? ` · ${me.employee.department.name}` : ''}`}
      />

      {alerts.length > 0 && (
        <section role="status" className="space-y-1 rounded-md border border-amber-500 bg-amber-50 p-3 text-sm dark:bg-amber-950">
          {alerts.map((c) => (
            <p key={c.id} className="flex flex-wrap items-center gap-2">
              <b>{t(`hr.credentialType.${c.type}`)}</b> <Expiry c={c} />
            </p>
          ))}
          <p className="text-muted-foreground">{t('hr.me.renewHint')}</p>
        </section>
      )}

      <section aria-labelledby="my-roster">
        <h2 id="my-roster" className="mb-2 font-semibold">
          {t('hr.me.roster')}
        </h2>
        {me.roster.length === 0 ? (
          <EmptyState title={t('hr.me.noRoster')} />
        ) : (
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            {me.roster.map((r) => (
              <li key={r.date} className={cn('rounded-md border p-2 text-sm', r.date === today && 'ring-2 ring-primary')}>
                <div className="text-xs text-muted-foreground">
                  {weekday(r.date, i18n.language)} <DateText value={r.date} />
                </div>
                <div className={cn('mt-1 inline-block rounded px-2 font-mono font-semibold', shiftClass(r.shiftCode))}>{r.shiftCode}</div>
                {r.start && (
                  <div className="text-xs">
                    {r.start}–{r.end}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="my-leave" className="grid gap-6 lg:grid-cols-2">
        <div>
          <h2 id="my-leave" className="mb-2 font-semibold">
            {t('hr.me.balances')}
          </h2>
          <BalancesTable balances={me.balances} />
        </div>
        <div className="rounded-md border p-4">
          <h2 className="mb-2 font-semibold">{t('hr.me.applyLeave')}</h2>
          {types.data && <LeaveForm types={types.data} busy={busy} onSubmit={(body) => run(() => applyHrLeave(body), t('hr.leave.applied'))} />}
        </div>
      </section>

      <section aria-labelledby="my-requests">
        <h2 id="my-requests" className="mb-2 font-semibold">
          {t('hr.me.requests')}
        </h2>
        {me.leaveRequests.length === 0 && me.regularisations.length === 0 ? (
          <EmptyState title={t('hr.me.noRequests')} />
        ) : (
          <ul className="divide-y rounded-md border text-sm">
            {me.leaveRequests.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 p-2">
                <span className="font-mono">{r.leaveType.code}</span>
                <DateText value={r.from} /> – <DateText value={r.to} /> ({daysText(r.days)})
                <span className="text-muted-foreground">{r.reason}</span>
                <span className="ml-auto flex items-center gap-2">
                  <Status value={r.status} />
                  {(r.status === 'PENDING' || r.status === 'APPROVED') && r.from > today && (
                    <Button size="sm" variant="ghost" className="min-h-11" onClick={() => setCancelling(r.id)}>
                      {t('hr.leave.cancel')}
                    </Button>
                  )}
                </span>
              </li>
            ))}
            {me.regularisations.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 p-2">
                <span>{t('hr.me.missedPunch')}</span>
                <DateText value={r.date} />
                <span className="text-muted-foreground">{r.reason}</span>
                <span className="ml-auto">
                  <Status value={r.status} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <MyAttendance />

      <section className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">{t('hr.me.payslipsLater')}</section>

      <ReasonDialog
        open={cancelling !== null}
        onOpenChange={(o) => !o && setCancelling(null)}
        title={t('hr.leave.cancelTitle')}
        confirmLabel={t('hr.leave.cancel')}
        minLength={3}
        pending={busy}
        onConfirm={(reason) => cancelling && void run(() => cancelHrLeave(cancelling, { reason }), t('hr.leave.cancelled')).then((ok) => ok && setCancelling(null))}
      />
    </div>
  );
}

function MyAttendance() {
  const { t } = useTranslation();
  const today = isoDay(new Date());
  const from = addDays(today, -13);
  const q = useGetHrMyAttendance({ from, to: today });
  const { busy, run } = useHrAction();
  const [date, setDate] = useState(today);
  const [inAt, setInAt] = useState('');
  const [outAt, setOutAt] = useState('');
  const [reason, setReason] = useState('');
  const days = q.data?.people[0]?.days ?? [];
  // an out time earlier than the in time is the next morning (night shift)
  const at = (hhmm: string, day = date) => (hhmm ? new Date(`${day}T${hhmm}:00`).toISOString() : undefined);
  const outDay = inAt && outAt && outAt <= inAt ? addDays(date, 1) : date;
  return (
    <section aria-labelledby="my-attendance" className="grid gap-6 lg:grid-cols-2">
      <div>
        <h2 id="my-attendance" className="mb-2 font-semibold">
          {t('hr.me.attendance')}
        </h2>
        {days.length === 0 ? (
          <EmptyState title={t('hr.me.noAttendance')} />
        ) : (
          <ul className="divide-y rounded-md border text-sm">
            {[...days].reverse().map((d) => (
              <li key={d.date} className="flex flex-wrap items-center gap-2 p-2">
                <DateText value={d.date} />
                {d.shiftCode && <span className="font-mono">{d.shiftCode}</span>}
                <Status value={d.status} />
                <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                  {d.firstIn ? formatTime(d.firstIn) : '—'} – {d.lastOut ? formatTime(d.lastOut) : '—'}
                  {d.lateMinutes > 0 && ` · ${t('hr.attendance.late', { min: d.lateMinutes })}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <form
        className="space-y-3 rounded-md border p-4"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => requestHrRegularisation({ date, inAt: at(inAt), outAt: at(outAt, outDay), reason: reason.trim() }), t('hr.me.punchAsked')).then((r) => {
            if (r) {
              setReason('');
              setInAt('');
              setOutAt('');
            }
          });
        }}
      >
        <h2 className="font-semibold">{t('hr.me.askPunch')}</h2>
        <p className="text-xs text-muted-foreground">{t('hr.me.askPunchHint')}</p>
        <label className="block space-y-1 text-sm">
          <span>{t('hr.regularisation.date')}</span>
          <Input type="date" className="h-11" max={today} value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1 text-sm">
            <span>{t('hr.attendance.in')}</span>
            <Input type="time" className="h-11" value={inAt} onChange={(e) => setInAt(e.target.value)} />
          </label>
          <label className="space-y-1 text-sm">
            <span>{t('hr.attendance.out')}</span>
            <Input type="time" className="h-11" value={outAt} onChange={(e) => setOutAt(e.target.value)} />
          </label>
        </div>
        <label className="block space-y-1 text-sm">
          <span>{t('hr.common.reason')}</span>
          <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
        <Button type="submit" className="min-h-11" disabled={busy || (!inAt && !outAt) || reason.trim().length < 3}>
          {t('hr.me.askPunch')}
        </Button>
      </form>
    </section>
  );
}
