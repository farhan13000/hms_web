import { keepPreviousData } from '@tanstack/react-query';
import { FileUp } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { decideHrRegularisation, importHrPunches, useGetHrAttendance, useListHrRegularisations } from '@/api/generated/hr/hr';
import type { HrAttendancePeopleItemDaysItem, HrRegularisation } from '@/api/generated/model';
import { useAuthStore } from '@/auth/store';
import { DateText } from '@/components/hms/DateText';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatDate, formatTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { DeptSelect, HrTabs, ListShell, Status } from './shared';
import { useHrAction } from './useHrAction';
import { addDays, daysText, isoDay, isWeekend, minutesText, rangeDays, weekday } from './utils';

const LETTER: Record<string, string> = { PRESENT: 'P', HALF_DAY: '½', ABSENT: 'A', LEAVE: 'L', OFF: '–', MISSED_PUNCH: '!' };
const CELL: Record<string, string> = {
  PRESENT: 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100',
  HALF_DAY: 'bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-100',
  ABSENT: 'bg-red-50 text-red-900 dark:bg-red-950 dark:text-red-100',
  LEAVE: 'bg-sky-50 text-sky-900 dark:bg-sky-950 dark:text-sky-100',
  OFF: 'text-muted-foreground',
  MISSED_PUNCH: 'bg-red-100 text-red-900 font-bold dark:bg-red-900 dark:text-red-100',
};

/** /hr/attendance: roster vs punches per day (spec W5), punch import and regularisations. */
export function AttendancePage() {
  const { t } = useTranslation();
  const today = isoDay(new Date());
  const [departmentId, setDepartmentId] = useState('');
  const [from, setFrom] = useState(today.slice(0, 8) + '01');
  const [to, setTo] = useState(today);
  const tooLong = rangeDays(from, to).length > 31;
  return (
    <div>
      <PageHeader title={t('hr.attendance.title')} description={t('hr.attendance.text')} actions={<ImportPunches />} />
      <HrTabs />
      <div className="mb-4 flex flex-wrap items-end gap-2">
        <DeptSelect className="w-64" value={departmentId} onChange={setDepartmentId} />
        <label className="space-y-1 text-sm">
          <span>{t('hr.leave.from')}</span>
          <Input type="date" className="h-11" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="space-y-1 text-sm">
          <span>{t('hr.leave.to')}</span>
          <Input type="date" className="h-11" value={to} min={from} max={addDays(from, 30)} onChange={(e) => setTo(e.target.value)} />
        </label>
      </div>
      {tooLong && <p className="mb-3 text-sm text-destructive">{t('hr.attendance.tooLong')}</p>}
      {departmentId && !tooLong && to >= from ? <AttendanceGrid departmentId={departmentId} from={from} to={to} /> : <EmptyState title={t('hr.roster.pickDepartment')} />}
      <Regularisations />
    </div>
  );
}

function AttendanceGrid({ departmentId, from, to }: { departmentId: string; from: string; to: string }) {
  const { t, i18n } = useTranslation();
  const q = useGetHrAttendance({ departmentId, from, to }, { query: { placeholderData: keepPreviousData } });
  const [open, setOpen] = useState<{ name: string; day: HrAttendancePeopleItemDaysItem } | null>(null);
  if (q.isLoading) return <Skeleton className="h-48 w-full" />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const people = q.data?.people ?? [];
  if (!people.length) return <EmptyState title={t('hr.roster.noStaff')} />;
  const days = rangeDays(q.data?.from ?? from, q.data?.to ?? to);
  return (
    <div className="space-y-3">
      <p className="flex flex-wrap gap-3 text-xs text-muted-foreground">
        {Object.entries(LETTER).map(([s, l]) => (
          <span key={s}>
            <b>{l}</b> {t(`hr.status.${s}`)}
          </span>
        ))}
      </p>
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full border-collapse text-sm" aria-label={t('hr.attendance.gridLabel')}>
          <thead>
            <tr className="bg-muted/50">
              <th scope="col" className="sticky left-0 z-10 min-w-44 bg-muted p-2 text-left">
                {t('hr.roster.staff')}
              </th>
              {days.map((d) => (
                <th key={d} scope="col" className={cn('min-w-9 p-1 text-center font-normal', isWeekend(d) && 'bg-muted')}>
                  <div className="text-xs text-muted-foreground">{weekday(d, i18n.language)}</div>
                  <div className="tabular-nums">{Number(d.slice(8))}</div>
                </th>
              ))}
              <th scope="col" className="p-2 text-right text-xs">
                {t('hr.attendance.totals')}
              </th>
            </tr>
          </thead>
          <tbody>
            {people.map((p) => (
              <tr key={p.id} className="border-t">
                <th scope="row" className="sticky left-0 z-10 bg-background p-2 text-left font-normal">
                  <div className="font-medium">{p.name}</div>
                  <div className="font-mono text-xs text-muted-foreground">{p.empNo}</div>
                </th>
                {p.days.map((day) => (
                  <td key={day.date} className="p-0.5 text-center">
                    <button
                      type="button"
                      className={cn('relative h-9 w-full min-w-8 rounded text-xs', CELL[day.status])}
                      aria-label={`${p.name}, ${formatDate(day.date)}: ${t(`hr.status.${day.status}`)}${day.lateMinutes ? `, ${t('hr.attendance.late', { min: day.lateMinutes })}` : ''}`}
                      onClick={() => setOpen({ name: p.name, day })}
                    >
                      {LETTER[day.status]}
                      {day.lateMinutes > 0 && <span aria-hidden className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-amber-500" />}
                      {day.regularisation === 'PENDING' && <span aria-hidden className="absolute bottom-0.5 left-0.5 size-1.5 rounded-full bg-sky-500" />}
                    </button>
                  </td>
                ))}
                <td className="p-2 text-right text-xs whitespace-nowrap tabular-nums">
                  {t('hr.attendance.totalsText', {
                    present: daysText(p.totals.present),
                    absent: p.totals.absent,
                    leave: daysText(p.totals.leave),
                    late: p.totals.lateDays,
                  })}
                  {p.totals.overtimeMinutes > 0 && <div>{t('hr.attendance.overtime', { time: minutesText(p.totals.overtimeMinutes) })}</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {open && (
        <section aria-label={t('hr.attendance.dayDetail')} className="rounded-md border p-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <b>{open.name}</b> · <DateText value={open.day.date} /> · <Status value={open.day.status} />
            {open.day.shiftCode && <span className="font-mono">{open.day.shiftCode}</span>}
            <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setOpen(null)}>
              {t('hr.common.close')}
            </Button>
          </div>
          <dl className="mt-2 grid gap-1 sm:grid-cols-4">
            <div>
              <dt className="text-muted-foreground">{t('hr.attendance.in')}</dt>
              <dd>{open.day.firstIn ? formatTime(open.day.firstIn) : '—'}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{t('hr.attendance.out')}</dt>
              <dd>{open.day.lastOut ? formatTime(open.day.lastOut) : '—'}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{t('hr.attendance.worked')}</dt>
              <dd>{minutesText(open.day.workedMinutes)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{t('hr.attendance.lateEarly')}</dt>
              <dd>
                {minutesText(open.day.lateMinutes)} / {minutesText(open.day.earlyMinutes)}
              </dd>
            </div>
          </dl>
          <p className="mt-2 text-muted-foreground">
            {t('hr.attendance.punches')}:{' '}
            {open.day.punches.length ? open.day.punches.map((x) => `${formatTime(x.at)} (${x.source})`).join(', ') : '—'}
          </p>
        </section>
      )}
    </div>
  );
}

/** Upload a device export: one punch per line, "empNo,at" (re-sending the same file adds nothing twice). */
function ImportPunches() {
  const { t } = useTranslation();
  const { busy, run } = useHrAction();
  const [summary, setSummary] = useState<string | null>(null);
  return (
    <div className="flex flex-col items-end gap-1">
      <label className={cn('inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-3 text-sm font-medium hover:bg-muted', busy && 'opacity-50')}>
        <FileUp className="size-4" aria-hidden />
        {t('hr.attendance.import')}
        <input
          type="file"
          accept=".csv,text/csv,text/plain"
          className="sr-only"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            void file.text().then((text) =>
              run(() => importHrPunches(text)).then((r) => {
                if (r) setSummary(t('hr.attendance.imported', { added: r.added, duplicates: r.duplicates, unknown: r.unknown.length, errors: r.errors.length }));
              }),
            );
          }}
        />
      </label>
      {summary && (
        <p role="status" className="text-xs text-muted-foreground">
          {summary}
        </p>
      )}
    </div>
  );
}

/** Missed-punch requests waiting for a decision; nobody decides their own (403 SELF_APPROVAL). */
function Regularisations() {
  const { t } = useTranslation();
  const q = useListHrRegularisations({ status: 'PENDING', pageSize: 50 });
  return (
    <section aria-labelledby="reg-title" className="mt-8">
      <h2 id="reg-title" className="mb-2 font-semibold">
        {t('hr.regularisation.title')}
      </h2>
      <ListShell isLoading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} count={q.data?.items.length} empty={t('hr.regularisation.empty')}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('hr.employees.name')}</TableHead>
              <TableHead>{t('hr.regularisation.date')}</TableHead>
              <TableHead>{t('hr.attendance.in')}</TableHead>
              <TableHead>{t('hr.attendance.out')}</TableHead>
              <TableHead>{t('hr.common.reason')}</TableHead>
              <TableHead>{t('common.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.data?.items.map((r) => (
              <RegRow key={r.id} r={r} />
            ))}
          </TableBody>
        </Table>
      </ListShell>
    </section>
  );
}

function RegRow({ r }: { r: HrRegularisation }) {
  const { t } = useTranslation();
  const { busy, run } = useHrAction();
  const me = useAuthStore((s) => s.user?.id);
  const mine = r.requestedBy?.id === me;
  return (
    <TableRow>
      <TableCell>
        {r.employee.name}
        <div className="font-mono text-xs text-muted-foreground">{r.employee.empNo}</div>
      </TableCell>
      <TableCell>
        <DateText value={r.date} />
      </TableCell>
      <TableCell>{r.inAt ? formatTime(r.inAt) : '—'}</TableCell>
      <TableCell>{r.outAt ? formatTime(r.outAt) : '—'}</TableCell>
      <TableCell>
        {r.reason}
        {r.requestedBy && <div className="text-xs text-muted-foreground">{r.requestedBy.name}</div>}
      </TableCell>
      <TableCell>
        {mine ? (
          <span className="text-xs text-muted-foreground">{t('hr.common.notYourOwn')}</span>
        ) : (
          <div className="flex gap-1">
            <Button size="sm" className="min-h-11" disabled={busy} onClick={() => void run(() => decideHrRegularisation(r.id, { approve: true }), t('hr.regularisation.approved'))}>
              {t('hr.common.approve')}
            </Button>
            <Button size="sm" variant="outline" className="min-h-11" disabled={busy} onClick={() => void run(() => decideHrRegularisation(r.id, { approve: false }), t('hr.regularisation.rejected'))}>
              {t('hr.common.reject')}
            </Button>
          </div>
        )}
      </TableCell>
    </TableRow>
  );
}
