import { useQueryClient } from '@tanstack/react-query';
import { Ambulance, Maximize2, Minimize2, Plus, Siren } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { cancelErPreAlert, createErPreAlert, useErBoard } from '@/api/generated/er/er';
import type { ErBoard, ErBoardRow, ErCreatePreAlertSource, ErPreAlert } from '@/api/generated/model';
import { Can } from '@/auth/Can';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { NativeSelect } from '@/features/patients/fields';
import { formatTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { ActivateCodeButton } from './ActivateCode';
import { ErTabs } from './ErTabs';
import {
  clock,
  erErrorText,
  esiClass,
  GENDERS,
  invalidateEr,
  num,
  POLL_MS,
  PRE_ALERT_SOURCES,
} from './utils';

/**
 * W2 ER track board: the counts, then one row per patient (bay, ESI colour, patient and complaint, time in the ER in
 * red when over the ESI target, doctor, lab status with a red dot for a critical result, disposition or boarding
 * wait), ambulance pre-alerts and running codes. Refreshes every 15 s. "TV mode" fills the screen with large text
 * and no menus, for the wall screen; /er?tv=1 opens it directly.
 */
export function BoardPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const tv = params.get('tv') === '1';
  const board = useErBoard({ query: { refetchInterval: POLL_MS } });
  const setTv = (on: boolean) => {
    setParams(on ? { tv: '1' } : {});
    if (!on && document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    if (on) void document.documentElement.requestFullscreen?.().catch(() => undefined);
  };

  useEffect(() => {
    if (!tv) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setParams({});
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tv, setParams]);

  const body = board.isError ? (
    <ErrorState error={board.error} onRetry={() => void board.refetch()} />
  ) : !board.data ? (
    <Skeleton className="h-64 w-full" />
  ) : (
    <BoardBody board={board.data} tv={tv} />
  );

  if (tv) {
    return (
      <div className="fixed inset-0 z-50 overflow-auto bg-background p-6" data-testid="er-tv">
        <div className="mb-4 flex items-center justify-between">
          <h1 className="text-4xl font-bold">{t('er.board.title')}</h1>
          <Button variant="outline" className="min-h-11" onClick={() => setTv(false)}>
            <Minimize2 aria-hidden />
            {t('er.board.exitTv')}
          </Button>
        </div>
        {body}
      </div>
    );
  }
  return (
    <>
      <PageHeader
        title={t('er.board.title')}
        description={t('er.board.description')}
        actions={
          <>
            <ActivateCodeButton />
            <Button variant="outline" className="min-h-11" onClick={() => setTv(true)}>
              <Maximize2 aria-hidden />
              {t('er.board.tv')}
            </Button>
            <Can permission="er.register">
              <Button asChild className="min-h-11">
                <Link to="/er/register">
                  <Plus aria-hidden />
                  {t('er.board.register')}
                </Link>
              </Button>
            </Can>
          </>
        }
      />
      <ErTabs />
      {body}
    </>
  );
}

function BoardBody({ board, tv }: { board: ErBoard; tv: boolean }) {
  const { t } = useTranslation();
  const counts = [
    ['inEr', board.counts.inEr],
    ['waitingTriage', board.counts.waitingTriage],
    ['boardingOverLimit', board.counts.boardingOverLimit],
    ['lwbsToday', board.counts.lwbsToday],
  ] as const;
  return (
    <div className="space-y-4">
      <dl className="flex flex-wrap gap-3" aria-label={t('er.board.counts')}>
        {counts.map(([k, n]) => (
          <div key={k} className={cn('rounded-lg border px-4 py-2', tv && 'px-6 py-3')}>
            <dt className={cn('text-sm text-muted-foreground', tv && 'text-xl')}>
              {t(`er.board.count.${k}`)}
            </dt>
            <dd
              className={cn('text-2xl font-bold tabular-nums', tv && 'text-5xl')}
              data-testid={`count-${k}`}
            >
              {n}
            </dd>
          </div>
        ))}
      </dl>
      {board.activeCodes.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label={t('er.board.activeCodes')}>
          {board.activeCodes.map((c) => (
            <li key={c.id}>
              <Link
                to={`/er/codes/${c.id}`}
                className={cn(
                  'flex min-h-11 items-center gap-2 rounded-md bg-red-700 px-3 font-semibold text-white',
                  tv && 'text-2xl',
                )}
              >
                <Siren className="size-5" aria-hidden />
                {t(`er.codeType.${c.type}`)} · {c.location} · {formatTime(c.activatedAt)}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <PreAlerts alerts={board.preAlerts} tv={tv} />
      {board.rows.length === 0 ? (
        <EmptyState icon={Ambulance} title={t('er.board.emptyTitle')} description={t('er.board.emptyText')} />
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className={cn('w-full text-sm', tv && 'text-2xl')} aria-label={t('er.board.patients')}>
            <thead className="bg-muted/60 text-left">
              <tr>
                {(['bay', 'esi', 'patient', 'time', 'doctor', 'pending', 'disposition'] as const).map((c) => (
                  <th key={c} className="px-3 py-2 font-medium">
                    {t(`er.board.cols.${c}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {board.rows.map((r) => (
                <BoardRow key={r.visitId} row={r} tv={tv} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function BoardRow({ row: r, tv }: { row: ErBoardRow; tv: boolean }) {
  const { t } = useTranslation();
  const cell = cn('px-3 py-2 align-top', tv && 'py-3');
  return (
    <tr className="border-t" data-testid={`row-${r.visitNo}`}>
      <td className={cn(cell, 'font-mono font-semibold')}>{r.bay?.code ?? '—'}</td>
      <td className={cell}>
        <span
          className={cn(
            'inline-flex min-w-10 items-center justify-center rounded-md px-2 py-1 font-bold',
            esiClass(r.esi),
            tv && 'min-w-16 text-3xl',
          )}
        >
          {r.esi ? (
            <>
              <span className="sr-only">ESI </span>
              {r.esi}
            </>
          ) : (
            t('er.board.notTriaged')
          )}
        </span>
        {r.retriageDue && (
          <p className="mt-1 text-xs font-semibold text-amber-700">{t('er.board.retriageDue')}</p>
        )}
      </td>
      <td className={cell}>
        {tv ? (
          <span className="font-semibold">{r.patient.fullName}</span>
        ) : (
          <Link to={`/er/visits/${r.visitId}`} className="font-semibold underline-offset-2 hover:underline">
            {r.patient.fullName}
          </Link>
        )}
        {r.mlc && <span className="ml-2 rounded bg-slate-800 px-1.5 text-xs font-bold text-white">MLC</span>}
        <p className="text-muted-foreground">{r.complaint}</p>
      </td>
      <td
        className={cn(cell, 'font-mono font-semibold tabular-nums', r.overTarget && 'text-red-700')}
        data-testid={`time-${r.visitNo}`}
        data-over={r.overTarget || undefined}
      >
        {clock(r.minutesInEr)}
        {r.overTarget && <span className="sr-only"> {t('er.board.overTarget')}</span>}
      </td>
      <td className={cell}>{r.doctor?.name ?? '—'}</td>
      <td className={cell}>
        {r.lab.pending > 0 || r.lab.critical ? (
          <span className="inline-flex items-center gap-1.5">
            {r.lab.critical && (
              <span
                className="size-3 rounded-full bg-red-600"
                role="img"
                aria-label={t('er.board.critical')}
              />
            )}
            {t('er.board.labPending', { count: r.lab.pending })}
          </span>
        ) : (
          '—'
        )}
      </td>
      <td className={cell}>
        {r.disposition
          ? t(`er.disposition.${r.disposition}`)
          : r.status === 'ARRIVED'
            ? t('er.board.waiting')
            : '—'}
        {r.boardingMinutes !== null && (
          <p className="text-sm text-amber-800">
            {t('er.board.bedWait', { time: clock(r.boardingMinutes) })}
          </p>
        )}
      </td>
    </tr>
  );
}

function PreAlerts({ alerts, tv }: { alerts: ErPreAlert[]; tv: boolean }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [cancelling, setCancelling] = useState<ErPreAlert | null>(null);
  const [busy, setBusy] = useState(false);
  const open = alerts.filter((a) => a.status === 'EXPECTED');
  if (tv && open.length === 0) return null;
  return (
    <section aria-label={t('er.preAlert.title')} className="flex flex-wrap items-center gap-2">
      {open.map((a) => (
        <div
          key={a.id}
          className={cn(
            'flex min-h-11 items-center gap-2 rounded-md border-2 border-amber-500 bg-amber-50 px-3 text-amber-950',
            tv && 'text-2xl',
          )}
        >
          <Ambulance className="size-5" aria-hidden />
          <span>
            {t('er.preAlert.line', {
              source: t(`er.arrival.${a.source}`),
              eta: a.etaMinutes,
              complaint: a.complaint,
            })}
          </span>
          {!tv && (
            <Can permission="er.register">
              <Button size="sm" variant="ghost" className="min-h-9" onClick={() => setCancelling(a)}>
                {t('er.preAlert.cancel')}
              </Button>
            </Can>
          )}
        </div>
      ))}
      {!tv && (
        <Can permission="er.register">
          <Button variant="outline" className="min-h-11" onClick={() => setAdding(true)}>
            <Ambulance aria-hidden />
            {t('er.preAlert.new')}
          </Button>
        </Can>
      )}
      {adding && <PreAlertDialog onClose={() => setAdding(false)} />}
      <ReasonDialog
        open={!!cancelling}
        onOpenChange={(o) => !o && setCancelling(null)}
        title={t('er.preAlert.cancelTitle')}
        confirmLabel={t('er.preAlert.cancel')}
        pending={busy}
        minLength={3}
        onConfirm={(reason) => {
          if (!cancelling) return;
          setBusy(true);
          cancelErPreAlert(cancelling.id, { reason })
            .then(() => {
              toast.success(t('er.preAlert.cancelled'));
              setCancelling(null);
              return invalidateEr(queryClient);
            })
            .catch((e: unknown) => toast.error(erErrorText(t, e)))
            .finally(() => setBusy(false));
        }}
      />
    </section>
  );
}

function PreAlertDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const [v, setV] = useState({
    source: 'AMBULANCE_108' as ErCreatePreAlertSource,
    unitNo: '',
    eta: '',
    complaint: '',
    gender: '',
    age: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) =>
    setV((x) => ({ ...x, [k]: e.target.value }));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const eta = num(v.eta);
    const age = num(v.age);
    const need: Record<string, string> = {};
    if (eta === undefined || eta < 0) need.eta = t('er.preAlert.errors.eta');
    if (v.complaint.trim().length < 2) need.complaint = t('er.preAlert.errors.complaint');
    setErrors(need);
    if (Object.keys(need).length || eta === undefined) return;
    setBusy(true);
    try {
      await createErPreAlert({
        source: v.source,
        etaMinutes: Math.round(eta),
        complaint: v.complaint.trim(),
        ...(v.unitNo.trim() ? { unitNo: v.unitNo.trim() } : {}),
        ...(v.gender ? { gender: v.gender as (typeof GENDERS)[number] } : {}),
        ...(age !== undefined ? { ageYears: Math.round(age) } : {}),
      });
      toast.success(t('er.preAlert.saved'));
      void invalidateEr(queryClient);
      onClose();
    } catch (err) {
      toast.error(erErrorText(t, err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <form onSubmit={(e) => void submit(e)} className="space-y-4" noValidate>
          <DialogHeader>
            <DialogTitle>{t('er.preAlert.new')}</DialogTitle>
            <DialogDescription>{t('er.preAlert.text')}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor={`${id}-src`}>{t('er.preAlert.source')}</FieldLabel>
              <NativeSelect
                id={`${id}-src`}
                value={v.source}
                options={PRE_ALERT_SOURCES.map((s) => [s, t(`er.arrival.${s}`)])}
                onChange={set('source')}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-unit`}>{t('er.preAlert.unitNo')}</FieldLabel>
              <Input id={`${id}-unit`} className="h-11" value={v.unitNo} onChange={set('unitNo')} />
            </Field>
            <Field data-invalid={!!errors.eta}>
              <FieldLabel htmlFor={`${id}-eta`}>{t('er.preAlert.eta')}</FieldLabel>
              <Input
                id={`${id}-eta`}
                inputMode="numeric"
                className="h-11"
                value={v.eta}
                onChange={set('eta')}
              />
              {errors.eta && <FieldError>{errors.eta}</FieldError>}
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-gender`}>{t('er.register.gender')}</FieldLabel>
              <NativeSelect
                id={`${id}-gender`}
                value={v.gender}
                emptyLabel="—"
                options={GENDERS.map((g) => [g, t(`patients.gender.${g}`)])}
                onChange={set('gender')}
              />
            </Field>
            <Field data-invalid={!!errors.complaint} className="sm:col-span-2">
              <FieldLabel htmlFor={`${id}-complaint`}>{t('er.register.complaint')}</FieldLabel>
              <Input
                id={`${id}-complaint`}
                className="h-11"
                value={v.complaint}
                onChange={set('complaint')}
              />
              {errors.complaint && <FieldError>{errors.complaint}</FieldError>}
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-age`}>{t('er.register.approxAge')}</FieldLabel>
              <Input
                id={`${id}-age`}
                inputMode="numeric"
                className="h-11"
                value={v.age}
                onChange={set('age')}
              />
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={onClose} disabled={busy}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="min-h-11" disabled={busy}>
              {busy ? t('common.saving') : t('common.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
