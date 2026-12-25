import { useQueryClient } from '@tanstack/react-query';
import { CalendarDays, ChevronLeft, ChevronRight, Plus, Scissors } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { cancelOtCase, postponeOtCase, scheduleOtCase, useGetOtBoard } from '@/api/generated/ot/ot';
import type { OtBoard, OtCaseSummary, OtTheatre } from '@/api/generated/model';
import { problemOf } from '@/api/problem';
import { Can } from '@/auth/Can';
import { usePermission } from '@/auth/usePermission';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { addDays, showDate, todayIST } from '@/features/opd/utils';
import { NativeSelect } from '@/features/patients/fields';
import { cn } from '@/lib/utils';
import { OtTabs } from './OtTabs';
import {
  BLOCK_CLASS,
  CASE_TONE,
  DAY_END_MIN,
  DAY_START_MIN,
  hhmm,
  invalidateOt,
  istToIso,
  num,
  otErrorText,
  placeCase,
  POLL_MS,
  PRIORITY_RANK,
  SLOT_MIN,
} from './utils';

const ROW_REM = 2.25; // one 30-minute row

/**
 * W4 OT schedule: one column per theatre with 30-minute rows (07:00-21:00 IST), each case a block coloured by
 * status (in OT, delayed, ready...), the waiting list on the side by priority. Click a case for its readiness and to
 * schedule, postpone or cancel it. Refreshes every 15 s.
 */
export function SchedulePage() {
  const { t } = useTranslation();
  const [date, setDate] = useState(todayIST());
  const board = useGetOtBoard({ date }, { query: { refetchInterval: POLL_MS } });
  const [openId, setOpenId] = useState<string | null>(null);
  const all = useMemo(
    () => [...(board.data?.theatres.flatMap((x) => x.cases) ?? []), ...(board.data?.waiting ?? [])],
    [board.data],
  );
  const open = all.find((c) => c.id === openId) ?? null;
  return (
    <>
      <PageHeader
        title={t('ot.schedule.title')}
        description={t('ot.schedule.description')}
        actions={
          <Can permission="ot.request">
            <Button asChild className="min-h-11">
              <Link to="/ot/new">
                <Plus aria-hidden />
                {t('ot.schedule.request')}
              </Link>
            </Button>
          </Can>
        }
      />
      <OtTabs />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="icon"
          className="size-11"
          aria-label={t('ot.schedule.prevDay')}
          onClick={() => setDate((d) => addDays(d, -1))}
        >
          <ChevronLeft aria-hidden />
        </Button>
        <label className="flex items-center gap-2">
          <CalendarDays className="size-5 text-muted-foreground" aria-hidden />
          <span className="sr-only">{t('ot.schedule.date')}</span>
          <Input
            type="date"
            className="h-11 w-44"
            value={date}
            aria-label={t('ot.schedule.date')}
            onChange={(e) => e.target.value && setDate(e.target.value)}
          />
        </label>
        <Button
          variant="outline"
          size="icon"
          className="size-11"
          aria-label={t('ot.schedule.nextDay')}
          onClick={() => setDate((d) => addDays(d, 1))}
        >
          <ChevronRight aria-hidden />
        </Button>
        <Button variant="ghost" className="min-h-11" onClick={() => setDate(todayIST())}>
          {t('ot.schedule.today')}
        </Button>
        <span className="font-medium">{showDate(date)}</span>
      </div>
      {board.isError ? (
        <ErrorState error={board.error} onRetry={() => void board.refetch()} />
      ) : !board.data ? (
        <Skeleton className="h-96 w-full" />
      ) : (
        <div className="grid gap-4 xl:grid-cols-[1fr_20rem]">
          <Calendar board={board.data} onOpen={setOpenId} />
          <Waiting cases={board.data.waiting} onOpen={setOpenId} />
        </div>
      )}
      <CaseSheet
        key={open?.id ?? 'none'}
        c={open}
        date={date}
        theatres={board.data?.theatres.map((x) => x.theatre) ?? []}
        onClose={() => setOpenId(null)}
      />
    </>
  );
}

function Calendar({ board, onOpen }: { board: OtBoard; onOpen: (id: string) => void }) {
  const { t } = useTranslation();
  if (board.theatres.length === 0) {
    return <EmptyState icon={Scissors} title={t('ot.schedule.noTheatres')} description={t('ot.schedule.noTheatresText')} />;
  }
  const rows = (DAY_END_MIN - DAY_START_MIN) / SLOT_MIN;
  return (
    <div className="overflow-x-auto rounded-lg border" role="region" aria-label={t('ot.schedule.calendar')}>
      <div
        className="grid min-w-fit"
        style={{ gridTemplateColumns: `4rem repeat(${board.theatres.length}, minmax(11rem, 1fr))` }}
      >
        <div className="sticky top-0 border-b bg-muted/60" />
        {board.theatres.map(({ theatre }) => (
          <div key={theatre.id} className="border-b border-l bg-muted/60 px-2 py-2 text-sm font-semibold">
            {theatre.code} · {theatre.name}
            {theatre.emergencyReserved && (
              <span className="ml-1 rounded bg-red-700 px-1 text-xs text-white">{t('ot.schedule.emergency')}</span>
            )}
          </div>
        ))}
        <div className="relative" style={{ height: `${rows * ROW_REM}rem` }}>
          {Array.from({ length: rows }, (_, i) => (
            <div
              key={i}
              className="absolute right-1 text-xs text-muted-foreground tabular-nums"
              style={{ top: `${i * ROW_REM}rem` }}
            >
              {i % 2 === 0 ? `${String((DAY_START_MIN + i * SLOT_MIN) / 60).padStart(2, '0')}:00` : ''}
            </div>
          ))}
        </div>
        {board.theatres.map(({ theatre, cases }) => (
          <div
            key={theatre.id}
            className="relative border-l"
            style={{
              height: `${rows * ROW_REM}rem`,
              backgroundImage: `repeating-linear-gradient(to bottom, transparent 0 calc(${ROW_REM}rem - 1px), var(--color-border) calc(${ROW_REM}rem - 1px) ${ROW_REM}rem)`,
            }}
            data-testid={`theatre-${theatre.code}`}
          >
            {cases.map((c) => {
              const place = placeCase(c);
              if (!place) return null;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onOpen(c.id)}
                  data-testid={`case-${c.caseNo}`}
                  className={cn(
                    'absolute inset-x-1 overflow-hidden rounded-md border-2 p-1 text-left text-xs leading-tight hover:ring-2 hover:ring-ring',
                    BLOCK_CLASS[c.status],
                    c.delayedMinutes > 0 && 'ring-2 ring-red-600',
                  )}
                  style={{ top: `${place.top * ROW_REM}rem`, height: `${place.height * ROW_REM}rem` }}
                >
                  <span className="block font-semibold">
                    {c.schedStart ? hhmm(c.schedStart) : ''} {c.patient.fullName}
                  </span>
                  <span className="block">
                    {c.procedure.name}
                    {c.side !== 'NA' ? ` (${t(`ot.side.${c.side}`)})` : ''}
                  </span>
                  <span className="block text-muted-foreground">{c.surgeon.name}</span>
                  <span className="block font-medium">
                    {t(`ot.status.${c.status}`)}
                    {c.delayedMinutes > 0 && ` · ${t('ot.schedule.delayed', { m: c.delayedMinutes })}`}
                    {!c.readiness.ready && c.status === 'SCHEDULED' && ` · ${t('ot.schedule.notReady')}`}
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

function Waiting({ cases, onOpen }: { cases: OtCaseSummary[]; onOpen: (id: string) => void }) {
  const { t } = useTranslation();
  const sorted = [...cases].sort((a, b) => (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9));
  return (
    <section className="h-fit space-y-2 rounded-lg border p-3" aria-label={t('ot.schedule.waiting')}>
      <h2 className="font-semibold">{t('ot.schedule.waitingCount', { count: cases.length })}</h2>
      {sorted.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('ot.schedule.noWaiting')}</p>
      ) : (
        <ul className="space-y-2">
          {sorted.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => onOpen(c.id)}
                className="w-full rounded-md border p-2 text-left text-sm hover:bg-muted"
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{c.patient.fullName}</span>
                  <StatusBadge tone={c.priority === 'EMERGENCY' ? 'danger' : c.priority === 'URGENT' ? 'warning' : 'neutral'}>
                    {t(`ot.priority.${c.priority}`)}
                  </StatusBadge>
                </span>
                <span className="block">{c.procedure.name}</span>
                <span className="block text-muted-foreground">
                  {c.caseNo} · {c.surgeon.name} · {t(`ot.status.${c.status}`)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function CaseSheet({
  c,
  date,
  theatres,
  onClose,
}: {
  c: OtCaseSummary | null;
  date: string;
  theatres: OtTheatre[];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const canSchedule = usePermission('ot.schedule');
  const [theatreId, setTheatreId] = useState(c?.theatre?.id ?? '');
  const [day, setDay] = useState(date);
  const [time, setTime] = useState(c?.schedStart ? hhmm(c.schedStart) : '09:00');
  const [minutes, setMinutes] = useState(String(c?.expectedMinutes ?? 60));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reasonFor, setReasonFor] = useState<'postpone' | 'cancel' | null>(null);
  const movable = !!c && ['REQUESTED', 'SCHEDULED', 'PRE_OP_READY', 'POSTPONED'].includes(c.status);

  const schedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!c) return;
    const m = num(minutes);
    if (!theatreId || !time || m === undefined || m < 5) {
      setError(t('ot.schedule.errors.slot'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await scheduleOtCase(c.id, { theatreId, start: istToIso(day, time), expectedMinutes: Math.round(m) });
      toast.success(t('ot.schedule.scheduled', { no: c.caseNo }));
      await invalidateOt(queryClient);
      onClose();
    } catch (err) {
      setError(problemOf(err)?.code === 'OT_SLOT_CONFLICT' ? t('ot.errors.OT_SLOT_CONFLICT', { detail: problemOf(err)?.detail }) : otErrorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={!!c} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        {c && (
          <>
            <SheetHeader>
              <SheetTitle>{c.patient.fullName}</SheetTitle>
              <SheetDescription>
                {c.caseNo} · {c.ipNo} · {c.procedure.name}
                {c.side !== 'NA' ? ` (${t(`ot.side.${c.side}`)})` : ''}
              </SheetDescription>
            </SheetHeader>
            <div className="space-y-4 px-4 pb-6">
              <p className="flex flex-wrap gap-2 text-sm">
                <StatusBadge tone={CASE_TONE[c.status] ?? 'neutral'}>{t(`ot.status.${c.status}`)}</StatusBadge>
                <span>{t(`ot.priority.${c.priority}`)}</span>
                <span>{t(`ot.anaesthesia.${c.anaesthesiaType}`)}</span>
                <span>{c.surgeon.name}</span>
              </p>
              <section aria-label={t('ot.readiness.title')} className="rounded-md border p-3 text-sm">
                <p className="font-medium">{c.readiness.ready ? t('ot.readiness.ready') : t('ot.readiness.notReady')}</p>
                {c.readiness.missing.length > 0 && (
                  <ul className="mt-1 list-disc pl-5 text-amber-800">
                    {c.readiness.missing.map((m) => (
                      <li key={m}>{m}</li>
                    ))}
                  </ul>
                )}
              </section>
              <Button asChild className="min-h-11 w-full">
                <Link to={`/ot/cases/${c.id}`}>{t('ot.schedule.openCase')}</Link>
              </Button>
              {canSchedule && movable && (
                <form onSubmit={(e) => void schedule(e)} className="space-y-3 rounded-md border p-3" noValidate>
                  <h3 className="font-semibold">{t('ot.schedule.slot')}</h3>
                  <Field>
                    <FieldLabel htmlFor={`${id}-th`}>{t('ot.schedule.theatre')}</FieldLabel>
                    <NativeSelect
                      id={`${id}-th`}
                      value={theatreId}
                      emptyLabel="—"
                      options={theatres.map((x) => [x.id, `${x.code} · ${x.name}`])}
                      onChange={(e) => setTheatreId(e.target.value)}
                    />
                  </Field>
                  <div className="grid grid-cols-3 gap-2">
                    <Field>
                      <FieldLabel htmlFor={`${id}-day`}>{t('ot.schedule.date')}</FieldLabel>
                      <Input id={`${id}-day`} type="date" className="h-11" value={day} onChange={(e) => setDay(e.target.value)} />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor={`${id}-time`}>{t('ot.schedule.start')}</FieldLabel>
                      <Input id={`${id}-time`} type="time" step={900} className="h-11" value={time} onChange={(e) => setTime(e.target.value)} />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor={`${id}-min`}>{t('ot.schedule.minutes')}</FieldLabel>
                      <Input id={`${id}-min`} inputMode="numeric" className="h-11" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
                    </Field>
                  </div>
                  {error && <FieldError role="alert">{error}</FieldError>}
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" className="min-h-11" disabled={busy}>
                      {busy ? t('common.saving') : t('ot.schedule.book')}
                    </Button>
                    {c.status !== 'REQUESTED' && c.status !== 'POSTPONED' && (
                      <Button type="button" variant="outline" className="min-h-11" onClick={() => setReasonFor('postpone')}>
                        {t('ot.schedule.postpone')}
                      </Button>
                    )}
                    <Button type="button" variant="outline" className="min-h-11" onClick={() => setReasonFor('cancel')}>
                      {t('ot.schedule.cancel')}
                    </Button>
                  </div>
                </form>
              )}
            </div>
            <ReasonDialog
              open={!!reasonFor}
              onOpenChange={(o) => !o && setReasonFor(null)}
              title={reasonFor === 'cancel' ? t('ot.schedule.cancelTitle') : t('ot.schedule.postponeTitle')}
              confirmLabel={reasonFor === 'cancel' ? t('ot.schedule.cancel') : t('ot.schedule.postpone')}
              pending={busy}
              minLength={3}
              onConfirm={(reason) => {
                setBusy(true);
                (reasonFor === 'cancel' ? cancelOtCase(c.id, { reason }) : postponeOtCase(c.id, { reason }))
                  .then(() => {
                    toast.success(reasonFor === 'cancel' ? t('ot.schedule.cancelled') : t('ot.schedule.postponed'));
                    setReasonFor(null);
                    onClose();
                    return invalidateOt(queryClient);
                  })
                  .catch((e: unknown) => toast.error(otErrorText(t, e)))
                  .finally(() => setBusy(false));
              }}
            />
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
