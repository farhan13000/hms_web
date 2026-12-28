import { keepPreviousData, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, ChevronLeft, ChevronRight, Copy, Rows3, Save, Send, Undo2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import {
  publishHrRoster,
  requestHrSwap,
  saveHrRoster,
  useGetHrRoster,
  useGetHrRosterRequirements,
  useListHrShifts,
} from '@/api/generated/hr/hr';
import type { HrRoster, HrRosterViolation, HrShift } from '@/api/generated/model';
import { usePermissions } from '@/auth/usePermission';
import { DateText } from '@/components/hms/DateText';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { RequirementsButton, ShiftsButton } from './RosterMasters';
import { AnyOf, DeptSelect, HrTabs } from './shared';
import { SwapsCard } from './SwapsCard';
import { useHrAction } from './useHrAction';
import {
  cellKey,
  hrErrorText,
  invalidateHr,
  coverage,
  draftEntries,
  isoDay,
  isWeekend,
  minimumByShift,
  paint,
  periodRange,
  rangeDays,
  repeatFirstWeek,
  shiftClass,
  shiftPeriod,
  shownShift,
  touchesPublished,
  violationsByCell,
  weekday,
  type Draft,
  type Period,
} from './utils';

const READ = ['hr.view', 'hr.roster.manage', 'hr.roster.approve'];

/** /hr/roster: the ward duty roster (spec W4) for a week, two weeks or a month. */
export function RosterPage() {
  return (
    <AnyOf permissions={READ}>
      <RosterScreen />
    </AnyOf>
  );
}

function RosterScreen() {
  const { t } = useTranslation();
  const has = usePermissions();
  const canEdit = has('hr.roster.manage');
  const [params, setParams] = useSearchParams();
  const departmentId = params.get('dept') ?? '';
  const period = (params.get('period') as Period | null) ?? 'month';
  const anchor = params.get('from') ?? isoDay(new Date());
  const { from, to } = periodRange(period, anchor);
  const set = (patch: Record<string, string>) => setParams((p) => ({ ...Object.fromEntries(p), ...patch }), { replace: true });

  const shifts = useListHrShifts();
  const roster = useGetHrRoster(
    { departmentId, from, to },
    { query: { enabled: !!departmentId, placeholderData: keepPreviousData } },
  );
  const requirements = useGetHrRosterRequirements({ departmentId }, { query: { enabled: !!departmentId } });

  return (
    <div>
      <PageHeader
        title={t('hr.roster.title')}
        description={t('hr.roster.text')}
        actions={
          canEdit && departmentId ? (
            <div className="flex flex-wrap gap-2">
              <ShiftsButton />
              <RequirementsButton departmentId={departmentId} />
            </div>
          ) : null
        }
      />
      <HrTabs />
      <div className="mb-4 flex flex-wrap items-end gap-2">
        <DeptSelect className="w-64" value={departmentId} onChange={(v) => set({ dept: v })} />
        <div role="group" aria-label={t('hr.roster.period')} className="flex gap-1">
          {(['week', 'fortnight', 'month'] as const).map((p) => (
            <Button key={p} variant={p === period ? 'default' : 'outline'} className="min-h-11" aria-pressed={p === period} onClick={() => set({ period: p })}>
              {t(`hr.roster.periods.${p}`)}
            </Button>
          ))}
        </div>
        <Button variant="outline" size="icon" className="size-11" aria-label={t('hr.roster.prev')} onClick={() => set({ from: shiftPeriod(period, anchor, -1) })}>
          <ChevronLeft aria-hidden />
        </Button>
        <span className="min-h-11 content-center px-1 text-sm font-medium tabular-nums">
          {formatDate(from)} – {formatDate(to)}
        </span>
        <Button variant="outline" size="icon" className="size-11" aria-label={t('hr.roster.next')} onClick={() => set({ from: shiftPeriod(period, anchor, 1) })}>
          <ChevronRight aria-hidden />
        </Button>
      </div>

      {!departmentId ? (
        <EmptyState title={t('hr.roster.pickDepartment')} />
      ) : roster.isLoading || shifts.isLoading ? (
        <Skeleton className="h-64 w-full" />
      ) : roster.error ? (
        <ErrorState error={roster.error} onRetry={() => void roster.refetch()} />
      ) : roster.data && shifts.data ? (
        <RosterGrid
          key={`${departmentId}|${from}|${to}`}
          roster={roster.data}
          shifts={shifts.data}
          minimum={minimumByShift(requirements.data?.items ?? [])}
          canEdit={canEdit}
          canOverride={has('hr.roster.approve')}
        />
      ) : null}
      {canEdit && <SwapsCard />}
    </div>
  );
}

/** The grid with the paint tools, rule warnings, coverage, save and publish. */
export function RosterGrid({
  roster,
  shifts,
  minimum,
  canEdit,
  canOverride,
}: {
  roster: HrRoster;
  shifts: HrShift[];
  minimum: Record<string, number>;
  canEdit: boolean;
  canOverride: boolean;
}) {
  const { t, i18n } = useTranslation();
  const { busy, run } = useHrAction();
  const people = roster.people;
  const days = useMemo(() => rangeDays(roster.from, roster.to), [roster.from, roster.to]);
  const active = shifts.filter((s) => s.isActive);
  const working = active.filter((s) => !s.isOff);
  const byCode = new Map(shifts.map((s) => [s.code, s]));
  const [brush, setBrush] = useState(working[0]?.code ?? active[0]?.code ?? 'OFF');
  const [draft, setDraft] = useState<Draft>({});
  const [askReason, setAskReason] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [swapMode, setSwapMode] = useState(false);
  const [picked, setPicked] = useState<{ entryId: string; label: string }[]>([]);
  const [pickA, pickB] = picked;
  const dragging = useRef(false);
  const { cells: cellWarnings, days: dayWarnings } = violationsByCell(roster.violations);
  const counts = coverage(people, draft, days, working.map((s) => s.code));
  const unsaved = Object.keys(draft).length;

  useEffect(() => {
    const stop = () => (dragging.current = false);
    window.addEventListener('pointerup', stop);
    return () => window.removeEventListener('pointerup', stop);
  }, []);

  const paintCells = (cells: [string, string][]) => setDraft((d) => paint(people, d, cells, brush));

  const onCell = (employeeId: string, name: string, date: string, entryId: string | null) => {
    if (swapMode) {
      if (!entryId || draft[cellKey(employeeId, date)]) return;
      const next = [...picked.filter((p) => p.entryId !== entryId), { entryId, label: `${name} ${formatDate(date)}` }].slice(-2);
      setPicked(next);
      return;
    }
    if (canEdit) paintCells([[employeeId, date]]);
  };

  const save = async (reason?: string) => {
    const done = await run(
      () => saveHrRoster({ departmentId: roster.departmentId, entries: draftEntries(draft), reason }),
      t('hr.roster.saved'),
    );
    if (done) {
      setDraft({});
      setAskReason(false);
    }
  };
  const onSave = () => (touchesPublished(people, draft) ? setAskReason(true) : void save());

  const hours = (employeeId: string) =>
    days.reduce((sum, d) => sum + (byCode.get(shownShift(people, draft, employeeId, d) ?? '')?.hours ?? 0), 0);

  return (
    <div className="space-y-4">
      {canEdit && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border p-2">
          <span className="text-sm font-medium">{t('hr.roster.brush')}</span>
          <div role="group" aria-label={t('hr.roster.brush')} className="flex flex-wrap gap-1">
            {active.map((s) => (
              <Button
                key={s.code}
                variant="outline"
                aria-pressed={brush === s.code && !swapMode}
                title={`${s.name}${s.isOff ? '' : ` ${s.start}–${s.end}`}`}
                className={cn('min-h-11 min-w-11 font-mono', shiftClass(s.code, s.isNight), brush === s.code && !swapMode && 'ring-2 ring-primary')}
                onClick={() => {
                  setBrush(s.code);
                  setSwapMode(false);
                }}
              >
                {s.code}
              </Button>
            ))}
          </div>
          <Button variant="outline" className="min-h-11" disabled={days.length <= 7} onClick={() => setDraft((d) => repeatFirstWeek(people, d, days))}>
            <Copy aria-hidden />
            {t('hr.roster.repeatWeek')}
          </Button>
          <Button variant={swapMode ? 'default' : 'outline'} className="min-h-11" aria-pressed={swapMode} onClick={() => { setSwapMode(!swapMode); setPicked([]); }}>
            <ArrowLeftRight aria-hidden />
            {t('hr.roster.swapMode')}
          </Button>
          <span className="flex-1" />
          <Button variant="outline" className="min-h-11" disabled={!unsaved || busy} onClick={() => setDraft({})}>
            <Undo2 aria-hidden />
            {t('hr.roster.discard')}
          </Button>
          <Button className="min-h-11" disabled={!unsaved || busy} onClick={onSave}>
            <Save aria-hidden />
            {t('hr.roster.save', { count: unsaved })}
          </Button>
          <Button variant="secondary" className="min-h-11" disabled={!!unsaved || busy || !people.length} onClick={() => setPublishing(true)}>
            <Send aria-hidden />
            {t('hr.roster.publish')}
          </Button>
        </div>
      )}

      {swapMode && (
        <p role="status" className="rounded-md bg-muted p-3 text-sm">
          {picked.length < 2 ? t('hr.roster.swapPick', { count: 2 - picked.length }) : t('hr.roster.swapReady', { a: picked[0]?.label, b: picked[1]?.label })}
        </p>
      )}

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
        <span>{t('hr.roster.unpublished', { count: roster.drafts })}</span>
        {unsaved > 0 && <span className="font-medium text-foreground">{t('hr.roster.unsaved', { count: unsaved })}</span>}
        {roster.lastPublish ? (
          <span>
            {t('hr.roster.lastPublish', { name: roster.lastPublish.by?.name ?? '—' })} <DateText value={roster.lastPublish.at} withTime />
            {roster.lastPublish.overrideReason && ` · ${t('hr.roster.override')}: ${roster.lastPublish.overrideReason}`}
          </span>
        ) : (
          <span>{t('hr.roster.neverPublished')}</span>
        )}
      </div>

      {people.length === 0 ? (
        <EmptyState title={t('hr.roster.noStaff')} description={t('hr.roster.noStaffText')} />
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full border-collapse text-sm select-none" aria-label={t('hr.roster.gridLabel')}>
            <thead>
              <tr className="bg-muted/50">
                <th scope="col" className="sticky left-0 z-10 min-w-48 bg-muted p-2 text-left">
                  {t('hr.roster.staff')}
                </th>
                {days.map((d) => (
                  <th key={d} scope="col" className={cn('min-w-11 p-1 text-center font-normal', isWeekend(d) && 'bg-muted')}>
                    <button
                      type="button"
                      disabled={!canEdit || swapMode}
                      className="flex w-full flex-col items-center rounded px-1 py-0.5 hover:bg-background disabled:hover:bg-transparent"
                      aria-label={t('hr.roster.fillDay', { date: formatDate(d), shift: brush })}
                      onClick={() => paintCells(people.map((p) => [p.id, d] as [string, string]))}
                    >
                      <span className="text-xs text-muted-foreground">{weekday(d, i18n.language)}</span>
                      <span className={cn('tabular-nums', dayWarnings.has(d) && 'font-bold text-destructive')}>{Number(d.slice(8))}</span>
                    </button>
                  </th>
                ))}
                <th scope="col" className="p-2 text-right">
                  {t('hr.roster.hours')}
                </th>
              </tr>
            </thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.id} className="border-t">
                  <th scope="row" className="sticky left-0 z-10 bg-background p-2 text-left font-normal">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="font-medium">{p.name}</div>
                        <div className="text-xs text-muted-foreground">
                          {p.empNo} · {t(`hr.category.${p.category}`)}
                          {p.grade ? ` · ${p.grade}` : ''}
                        </div>
                      </div>
                      {canEdit && !swapMode && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-9"
                          aria-label={t('hr.roster.fillRow', { name: p.name, shift: brush })}
                          onClick={() => paintCells(days.map((d) => [p.id, d] as [string, string]))}
                        >
                          <Rows3 aria-hidden />
                        </Button>
                      )}
                    </div>
                  </th>
                  {p.days.map((day) => {
                    const key = cellKey(p.id, day.date);
                    const code = draft[key] ?? day.shiftCode;
                    const warnings = cellWarnings.get(key) ?? [];
                    const isPicked = picked.some((x) => x.entryId === day.entryId);
                    const label = [
                      `${p.name}, ${formatDate(day.date)}: ${code ?? t('hr.roster.empty')}`,
                      day.leave ? t('hr.roster.onLeave', { code: day.leave }) : '',
                      draft[key] ? t('hr.roster.cellUnsaved') : day.entryId && !day.published ? t('hr.roster.cellDraft') : '',
                      warnings.length ? t('hr.roster.cellWarnings', { count: warnings.length }) : '',
                    ]
                      .filter(Boolean)
                      .join(' · ');
                    return (
                      <td key={day.date} className={cn('p-0.5 text-center', isWeekend(day.date) && 'bg-muted/40')}>
                        <button
                          type="button"
                          aria-label={label}
                          title={[...warnings.map((w) => w.detail), day.changeReason ?? ''].filter(Boolean).join('\n') || undefined}
                          disabled={!canEdit && !swapMode}
                          className={cn(
                            'relative flex h-10 w-full min-w-10 items-center justify-center rounded font-mono text-xs font-semibold',
                            shiftClass(code, byCode.get(code ?? '')?.isNight),
                            warnings.length > 0 && 'ring-2 ring-destructive ring-inset',
                            draft[key] && 'outline-2 outline-primary outline-dashed',
                            isPicked && 'ring-4 ring-primary',
                          )}
                          onPointerDown={(e) => {
                            if (!canEdit || swapMode || e.button !== 0) return;
                            dragging.current = true;
                          }}
                          onPointerEnter={() => {
                            if (dragging.current && canEdit && !swapMode) paintCells([[p.id, day.date]]);
                          }}
                          onClick={() => onCell(p.id, p.name, day.date, day.entryId)}
                        >
                          {code ?? (day.leave ? '' : '·')}
                          {day.leave && <span className="absolute right-0.5 bottom-0 text-[10px] text-destructive">{day.leave}</span>}
                          {day.entryId && !day.published && !draft[key] && (
                            <span aria-hidden className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-amber-500" />
                          )}
                        </button>
                      </td>
                    );
                  })}
                  <td className="p-2 text-right tabular-nums">{hours(p.id)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              {working.map((s) => (
                <tr key={s.code} className="border-t bg-muted/30">
                  <th scope="row" className="sticky left-0 z-10 bg-muted p-2 text-left text-xs font-medium">
                    {t('hr.roster.coverage', { shift: s.code })}
                    {minimum[s.code] ? ` (${t('hr.roster.min', { count: minimum[s.code] })})` : ''}
                  </th>
                  {days.map((d) => {
                    const n = counts[d]?.[s.code] ?? 0;
                    const short = (minimum[s.code] ?? 0) > n;
                    return (
                      <td key={d} className={cn('p-1 text-center text-xs tabular-nums', short && 'font-bold text-destructive')}>
                        {short ? `${n}/${minimum[s.code]}` : n}
                      </td>
                    );
                  })}
                  <td />
                </tr>
              ))}
            </tfoot>
          </table>
        </div>
      )}

      <Warnings violations={roster.violations} people={people} stale={unsaved > 0} />

      <ReasonDialog
        open={askReason}
        onOpenChange={setAskReason}
        title={t('hr.roster.reasonTitle')}
        description={t('hr.roster.reasonText')}
        confirmLabel={t('hr.roster.saveChanges')}
        minLength={3}
        pending={busy}
        onConfirm={(reason) => void save(reason)}
      />
      <ReasonDialog
        open={picked.length === 2}
        onOpenChange={(open) => !open && setPicked([])}
        title={t('hr.roster.swapTitle')}
        description={picked.length === 2 ? t('hr.roster.swapReady', { a: picked[0]?.label, b: picked[1]?.label }) : undefined}
        confirmLabel={t('hr.roster.swapAsk')}
        minLength={3}
        pending={busy}
        onConfirm={(reason) =>
          void run(() => requestHrSwap({ entryAId: pickA?.entryId ?? '', entryBId: pickB?.entryId ?? '', reason }), t('hr.roster.swapAsked')).then((r) => {
            if (r) {
              setPicked([]);
              setSwapMode(false);
            }
          })
        }
      />
      {publishing && (
        <PublishDialog
          roster={roster}
          canOverride={canOverride}
          onClose={() => setPublishing(false)}
        />
      )}
    </div>
  );
}

/** The rule warnings of the saved roster, grouped by rule. */
function Warnings({
  violations,
  people,
  stale,
}: {
  violations: HrRosterViolation[];
  people: HrRoster['people'];
  stale: boolean;
}) {
  const { t } = useTranslation();
  const names = new Map(people.map((p) => [p.id, p.name]));
  const rules = [...new Set(violations.map((v) => v.rule))];
  return (
    <section aria-labelledby="roster-warnings" className="rounded-md border p-3">
      <h2 id="roster-warnings" className="mb-2 font-semibold">
        {t('hr.roster.warnings', { count: violations.length })}
      </h2>
      {stale && <p className="mb-2 text-sm text-muted-foreground">{t('hr.roster.warningsStale')}</p>}
      {violations.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('hr.roster.noWarnings')}</p>
      ) : (
        <div className="space-y-3">
          {rules.map((rule) => {
            const list = violations.filter((v) => v.rule === rule);
            return (
              <div key={rule}>
                <h3 className="text-sm font-medium text-destructive">
                  {t(`hr.rule.${rule}`)} ({list.length})
                </h3>
                <ul className="mt-1 space-y-0.5 text-sm">
                  {list.slice(0, 30).map((v, i) => (
                    <li key={`${v.employeeId ?? ''}${v.date}${i}`}>
                      <span className="tabular-nums">{formatDate(v.date)}</span>
                      {v.employeeId ? ` · ${names.get(v.employeeId) ?? ''}` : ''}
                      {v.shiftCode ? ` · ${v.shiftCode}` : ''} · {v.detail}
                    </li>
                  ))}
                  {list.length > 30 && <li className="text-muted-foreground">{t('hr.roster.more', { count: list.length - 30 })}</li>}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

/** Publish the period; with warnings it needs an override reason and hr.roster.approve (spec BR-06). */
function PublishDialog({
  roster,
  canOverride,
  onClose,
}: {
  roster: HrRoster;
  canOverride: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const warnings = roster.violations.length;
  const needsReason = warnings > 0;
  const blocked = needsReason && !canOverride;
  const tooShort = needsReason && reason.trim().length < 3;

  const publish = async () => {
    setBusy(true);
    setError(null);
    try {
      await publishHrRoster({
        departmentId: roster.departmentId,
        from: roster.from,
        to: roster.to,
        overrideReason: needsReason ? reason.trim() : undefined,
      });
      toast.success(t('hr.roster.published'));
      await invalidateHr(queryClient);
      onClose();
    } catch (err) {
      // ROSTER_RULE / OVERRIDE_NOT_ALLOWED and the rest stay in the dialog, next to the reason box
      setError(hrErrorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('hr.roster.publishTitle')}</DialogTitle>
          <DialogDescription>
            {t('hr.roster.publishText', { from: formatDate(roster.from), to: formatDate(roster.to) })}
          </DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
            {error}
          </p>
        )}
        {needsReason ? (
          <div className="space-y-2">
            <p className="text-sm font-medium text-destructive">{t('hr.roster.publishWarnings', { count: warnings })}</p>
            {blocked ? (
              <p className="text-sm">{t('hr.roster.publishNeedsApprover')}</p>
            ) : (
              <>
                <label htmlFor="override-reason" className="text-sm font-medium">
                  {t('hr.roster.overrideReason')}
                </label>
                <Textarea id="override-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} />
              </>
            )}
          </div>
        ) : (
          <p className="text-sm">{t('hr.roster.publishClean')}</p>
        )}
        <DialogFooter>
          <Button variant="outline" className="min-h-11" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button className="min-h-11" disabled={busy || blocked || tooShort} onClick={() => void publish()}>
            {t('hr.roster.publish')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
