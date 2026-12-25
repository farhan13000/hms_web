import { Activity, BedDouble, Droplets, Maximize2, Minimize2, Wind } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { startIcuStay, useGetIcuBoard } from '@/api/generated/icu/icu';
import type {
  IcuBoard,
  IcuBoardWardsItemBedsItem,
  IcuBoardWardsItemBedsItemNotStarted,
  IcuStaySummary,
} from '@/api/generated/model';
import { Can } from '@/auth/Can';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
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
import { cn } from '@/lib/utils';
import { AlarmList } from './Alarms';
import { IcuTabs } from './IcuTabs';
import { useIcuAction } from './useIcuAction';
import { CODE_STATUSES, num, POLL_MS } from './utils';

/**
 * W7 ICU central board: summary (occupied, ventilated, on pressors, open alarms, bundles due), the open alarms, then
 * one tile per bed by ICU ward. A tile with an alarm is red and comes first. A patient in an ICU bed without an ICU
 * stay yet shows "Start ICU stay". Refreshes every 15 s; /icu?tv=1 is the wall-screen view.
 */
export function BoardPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const tv = params.get('tv') === '1';
  const wardId = params.get('ward') ?? '';
  const board = useGetIcuBoard(wardId ? { wardId } : undefined, { query: { refetchInterval: POLL_MS } });
  const setTv = (on: boolean) => {
    const next = new URLSearchParams(params);
    if (on) next.set('tv', '1');
    else next.delete('tv');
    setParams(next);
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
      <div className="fixed inset-0 z-50 overflow-auto bg-background p-6" data-testid="icu-tv">
        <div className="mb-4 flex items-center justify-between">
          <h1 className="text-4xl font-bold">{t('icu.board.title')}</h1>
          <Button variant="outline" className="min-h-11" onClick={() => setTv(false)}>
            <Minimize2 aria-hidden />
            {t('icu.board.exitTv')}
          </Button>
        </div>
        {body}
      </div>
    );
  }
  return (
    <>
      <PageHeader
        title={t('icu.board.title')}
        description={t('icu.board.description')}
        actions={
          <Button variant="outline" className="min-h-11" onClick={() => setTv(true)}>
            <Maximize2 aria-hidden />
            {t('icu.board.tv')}
          </Button>
        }
      />
      <IcuTabs />
      {board.data && board.data.wards.length > 1 && (
        <div className="mb-4 max-w-xs">
          <NativeSelect
            aria-label={t('icu.board.ward')}
            value={wardId}
            emptyLabel={t('icu.board.allWards')}
            options={board.data.wards.map((w) => [w.ward.id, w.ward.name])}
            onChange={(e) => setParams(e.target.value ? { ward: e.target.value } : {})}
          />
        </div>
      )}
      {body}
    </>
  );
}

function BoardBody({ board, tv }: { board: IcuBoard; tv: boolean }) {
  const { t } = useTranslation();
  const [starting, setStarting] = useState<IcuBoardWardsItemBedsItemNotStarted>(null);
  const counts = [
    ['occupied', `${board.summary.occupied} / ${board.summary.beds}`],
    ['ventilated', board.summary.ventilated],
    ['onPressors', board.summary.onPressors],
    ['openAlarms', board.summary.openAlarms],
    ['bundlesDue', board.summary.bundlesDue],
  ] as const;
  if (board.wards.length === 0) {
    return <EmptyState icon={BedDouble} title={t('icu.board.emptyTitle')} description={t('icu.board.emptyText')} />;
  }
  return (
    <div className="space-y-4">
      <dl className="flex flex-wrap gap-3" aria-label={t('icu.board.summary')}>
        {counts.map(([k, n]) => (
          <div key={k} className={cn('rounded-lg border px-4 py-2', tv && 'px-6 py-3')}>
            <dt className={cn('text-sm text-muted-foreground', tv && 'text-xl')}>{t(`icu.board.count.${k}`)}</dt>
            <dd className={cn('text-2xl font-bold tabular-nums', tv && 'text-5xl')} data-testid={`count-${k}`}>
              {n}
            </dd>
          </div>
        ))}
      </dl>
      <AlarmList alarms={board.alarms} tv={tv} />
      {board.wards.map((w) => (
        <section key={w.ward.id} aria-label={w.ward.name} className="space-y-2">
          <h2 className={cn('text-lg font-semibold', tv && 'text-3xl')}>
            {w.ward.name} <span className="text-sm font-normal text-muted-foreground">{w.ward.type}</span>
          </h2>
          <ul className={cn('grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4', tv && 'xl:grid-cols-3')}>
            {w.beds.map((b) => (
              <li key={b.bed.id}>
                <BedTile tile={b} tv={tv} onStart={setStarting} />
              </li>
            ))}
          </ul>
        </section>
      ))}
      <StartStayDialog pending={starting} onClose={() => setStarting(null)} />
    </div>
  );
}

function BedTile({
  tile,
  tv,
  onStart,
}: {
  tile: IcuBoardWardsItemBedsItem;
  tv: boolean;
  onStart: (n: IcuBoardWardsItemBedsItemNotStarted) => void;
}) {
  const { t } = useTranslation();
  const s = tile.stay as IcuStaySummary | null;
  const frame = cn('flex h-full min-h-36 flex-col gap-1 rounded-lg border p-3', tv && 'text-xl');
  if (!s) {
    return (
      <div className={cn(frame, 'bg-muted/30')} data-testid={`bed-${tile.bed.code}`}>
        <span className="font-mono font-semibold">{tile.bed.code}</span>
        {tile.notStarted ? (
          <>
            <span>{tile.notStarted.patient?.fullName}</span>
            <span className="text-sm text-muted-foreground">{tile.notStarted.ipNo}</span>
            <Can permission="icu.admit">
              <Button className="mt-auto min-h-11" onClick={() => onStart(tile.notStarted)}>
                {t('icu.board.start')}
              </Button>
            </Can>
          </>
        ) : (
          <span className="text-sm text-muted-foreground">{t(`icu.bedStatus.${tile.bed.status}`, { defaultValue: tile.bed.status })}</span>
        )}
      </div>
    );
  }
  return (
    <Link
      to={`/icu/stays/${s.id}`}
      data-testid={`bed-${tile.bed.code}`}
      className={cn(
        frame,
        'hover:bg-muted/40',
        s.topAlarm === 'CRISIS' && 'border-l-8 border-red-700 bg-red-50',
        s.topAlarm === 'WARNING' && 'border-l-8 border-amber-500 bg-amber-50',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono font-semibold">{tile.bed.code}</span>
        <span className="text-sm">{t('icu.day', { n: s.day })}</span>
      </div>
      <span className="font-medium">{s.patient?.fullName}</span>
      <span className="line-clamp-2 text-sm text-muted-foreground">{s.diagnosis || '—'}</span>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {s.codeStatus !== 'FULL' && <StatusBadge tone="danger">{t(`icu.codeStatus.${s.codeStatus}`)}</StatusBadge>}
        {s.support.ventilated && (
          <span className="inline-flex items-center gap-1" title={t('icu.support.ventilated')}>
            <Wind className="size-4" aria-hidden />
            {t('icu.support.vent')}
          </span>
        )}
        {s.support.pressors && (
          <span className="inline-flex items-center gap-1" title={t('icu.support.pressors')}>
            <Droplets className="size-4" aria-hidden />
            {t('icu.support.pressorsShort')}
          </span>
        )}
        {s.openAlarms > 0 && (
          <span className="inline-flex items-center gap-1 font-semibold text-red-800">
            <Activity className="size-4" aria-hidden />
            {t('icu.board.alarms', { count: s.openAlarms })}
          </span>
        )}
      </div>
      <div className="mt-auto flex items-end justify-between gap-2 text-sm">
        <span>
          {t('icu.sofa.short')}: <strong className="tabular-nums">{s.sofa?.total ?? '—'}</strong>
          <Sparkline points={s.sofaTrend.map((p) => p.total)} />
        </span>
        <span className="text-right">
          {s.bundlesDue > 0 && <span className="block text-amber-800">{t('icu.board.bundlesDue', { count: s.bundlesDue })}</span>}
          <span className="block">{s.goalsDone ? t('icu.board.goalsDone') : t('icu.board.goalsDue')}</span>
        </span>
      </div>
    </Link>
  );
}

/** A tiny SOFA trend line (decorative; the number beside it carries the value). */
function Sparkline({ points }: { points: number[] }) {
  if (points.length < 2) return null;
  const max = Math.max(...points, 1);
  const step = 48 / (points.length - 1);
  const d = points.map((p, i) => `${(i * step).toFixed(1)},${(14 - (p / max) * 12).toFixed(1)}`).join(' ');
  return (
    <svg width="50" height="16" className="ml-2 inline-block align-middle" aria-hidden>
      <polyline points={d} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function StartStayDialog({
  pending,
  onClose,
}: {
  pending: IcuBoardWardsItemBedsItemNotStarted;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const navigate = useNavigate();
  const [weight, setWeight] = useState('');
  const [codeStatus, setCodeStatus] = useState<(typeof CODE_STATUSES)[number]>('FULL');
  const [diagnosis, setDiagnosis] = useState('');
  const [apache, setApache] = useState('');
  const [error, setError] = useState('');
  const { busy, run } = useIcuAction();
  const submit = async () => {
    if (!pending) return;
    const w = num(weight);
    const a = num(apache);
    if (weight && (w === undefined || w <= 0 || w > 400)) return setError(t('icu.start.errors.weight'));
    if (apache && (a === undefined || !Number.isInteger(a) || a < 0 || a > 71)) return setError(t('icu.start.errors.apache'));
    setError('');
    const stay = await run(
      () =>
        startIcuStay({
          admissionId: pending.admissionId,
          codeStatus,
          diagnosis: diagnosis.trim(),
          ...(w !== undefined ? { weightKg: w } : {}),
          ...(a !== undefined ? { apache2: a } : {}),
        }),
      t('icu.start.done'),
    );
    if (stay) {
      onClose();
      void navigate(`/icu/stays/${stay.id}`);
    }
  };
  return (
    <Dialog open={!!pending} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('icu.start.title')}</DialogTitle>
          <DialogDescription>
            {pending?.patient?.fullName} · {pending?.ipNo}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor={`${id}-w`}>{t('icu.start.weight')}</FieldLabel>
            <Input id={`${id}-w`} inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} autoFocus />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-c`}>{t('icu.start.codeStatus')}</FieldLabel>
            <NativeSelect
              id={`${id}-c`}
              value={codeStatus}
              options={CODE_STATUSES.map((c) => [c, t(`icu.codeStatus.${c}`)])}
              onChange={(e) => setCodeStatus(e.target.value as (typeof CODE_STATUSES)[number])}
            />
          </Field>
          <Field className="sm:col-span-2">
            <FieldLabel htmlFor={`${id}-d`}>{t('icu.start.diagnosis')}</FieldLabel>
            <Input id={`${id}-d`} maxLength={300} value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-a`}>{t('icu.start.apache')}</FieldLabel>
            <Input id={`${id}-a`} inputMode="numeric" value={apache} onChange={(e) => setApache(e.target.value)} />
          </Field>
        </div>
        {error && <FieldError>{error}</FieldError>}
        <DialogFooter>
          <Button variant="outline" className="min-h-11" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button className="min-h-11" disabled={busy} onClick={() => void submit()}>
            {t('icu.start.submit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
