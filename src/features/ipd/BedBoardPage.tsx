import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, BedDouble, Clock } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { setIpdBedStatus, useGetIpdBedBoard, useListIpdWards } from '@/api/generated/ipd/ipd';
import type { IpdBedBoard, IpdBoardBed, IpdWard } from '@/api/generated/model';
import { usePermission } from '@/auth/usePermission';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { PageHeader } from '@/components/hms/PageHeader';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { NativeSelect } from '@/features/patients/fields';
import { formatDate, formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { IpdTabs } from './IpdTabs';
import {
  BED_CATEGORIES,
  BED_LOOK_CLASS,
  BED_LOOKS,
  BED_STATUSES,
  bedLook,
  elapsed,
  GENDER_RULES,
  invalidateIpd,
  ipdErrorText,
  minutesSince,
  POLL_MS,
  type BedStatus,
} from './utils';

type Filters = { block: string; wardId: string; category: string; status: string; gender: string };
const NO_FILTERS: Filters = { block: '', wardId: '', category: '', status: '', gender: '' };

/**
 * W1 live bed board: summary per category (decisions are made from it), the waitlist, then every ward as a grid of
 * small bed boxes. Colour and pattern by status; click a bed for the patient or the bed. Refreshes every 15 s.
 * Boxes are small (≈ 4.5 rem) so 100+ beds fit on one 1080p screen.
 */
export function BedBoardPage() {
  const { t } = useTranslation();
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [openBed, setOpenBed] = useState<string | null>(null);
  const wards = useListIpdWards({ includeInactive: 'false' });
  const board = useGetIpdBedBoard(
    {
      block: filters.block || undefined,
      wardId: filters.wardId || undefined,
      category: (filters.category || undefined) as IpdBoardBed['category'] | undefined,
      status: (filters.status || undefined) as BedStatus | undefined,
    },
    { query: { refetchInterval: POLL_MS } },
  );
  const wardById = useMemo(() => new Map((wards.data?.items ?? []).map((w) => [w.id, w])), [wards.data]);
  const blocks = useMemo(
    () => [...new Set((wards.data?.items ?? []).flatMap((w) => (w.block ? [w.block] : [])))].sort(),
    [wards.data],
  );
  const beds = useMemo(
    () =>
      (board.data?.beds ?? []).filter(
        (b) => !filters.gender || wardById.get(b.ward.id)?.genderRule === filters.gender,
      ),
    [board.data, filters.gender, wardById],
  );
  const byWard = useMemo(() => {
    const groups = new Map<string, IpdBoardBed[]>();
    for (const b of beds) groups.set(b.ward.id, [...(groups.get(b.ward.id) ?? []), b]);
    return [...groups.values()];
  }, [beds]);
  const selected = beds.find((b) => b.id === openBed) ?? null;
  const set = (key: keyof Filters) => (e: { target: { value: string } }) =>
    setFilters((f) => ({ ...f, [key]: e.target.value, ...(key === 'block' ? { wardId: '' } : {}) }));

  return (
    <>
      <PageHeader
        title={t('ipd.board.title')}
        description={
          board.data
            ? t('ipd.board.updated', { time: formatDateTime(board.data.generatedAt) })
            : t('ipd.board.description')
        }
      />
      <IpdTabs />
      <div className="grid gap-3 pb-4 sm:grid-cols-3 lg:grid-cols-5">
        <FilterSelect
          label={t('ipd.board.block')}
          value={filters.block}
          onChange={set('block')}
          options={blocks.map((b) => [b, b])}
        />
        <FilterSelect
          label={t('ipd.board.ward')}
          value={filters.wardId}
          onChange={set('wardId')}
          options={(wards.data?.items ?? [])
            .filter((w) => !filters.block || w.block === filters.block)
            .map((w) => [w.id, `${w.code} · ${w.name}`])}
        />
        <FilterSelect
          label={t('ipd.board.category')}
          value={filters.category}
          onChange={set('category')}
          options={BED_CATEGORIES.map((c) => [c, t(`ipd.category.${c}`)])}
        />
        <FilterSelect
          label={t('ipd.board.status')}
          value={filters.status}
          onChange={set('status')}
          options={BED_STATUSES.map((s) => [s, t(`ipd.status.${s}`)])}
        />
        <FilterSelect
          label={t('ipd.board.gender')}
          value={filters.gender}
          onChange={set('gender')}
          options={GENDER_RULES.map((g) => [g, t(`ipd.gender.${g}`)])}
        />
      </div>

      {board.isError ? (
        <ErrorState error={board.error} onRetry={() => void board.refetch()} />
      ) : !board.data ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <div className="space-y-4">
          <Summary board={board.data} />
          <Legend />
          {byWard.length === 0 ? (
            <EmptyState icon={BedDouble} title={t('ipd.board.emptyTitle')} description={t('ipd.board.emptyText')} />
          ) : (
            byWard.map((group) => (
              <WardGrid key={group[0]!.ward.id} beds={group} ward={wardById.get(group[0]!.ward.id)} onOpen={setOpenBed} />
            ))
          )}
        </div>
      )}
      <BedSheet bed={selected} onClose={() => setOpenBed(null)} />
    </>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (e: { target: { value: string } }) => void;
  options: [string, string][];
}) {
  const { t } = useTranslation();
  return (
    <Field>
      <FieldLabel className="text-sm">{label}</FieldLabel>
      <NativeSelect aria-label={label} value={value} onChange={onChange} emptyLabel={t('ipd.board.all')} options={options} />
    </Field>
  );
}

function Summary({ board }: { board: IpdBedBoard }) {
  const { t } = useTranslation();
  const freeSoon = (category: string) =>
    board.beds.filter((b) => b.category === category && b.occupant?.status === 'DISCHARGE_ADVISED').length;
  const allSoon = board.beds.filter((b) => b.occupant?.status === 'DISCHARGE_ADVISED').length;
  const cols = ['total', 'AVAILABLE', 'RESERVED', 'OCCUPIED', 'soon', 'CLEANING', 'BLOCKED', 'TEMP_ABSENT'] as const;
  return (
    <div className="flex flex-wrap items-start gap-4">
      <div className="overflow-x-auto rounded-lg border">
        <table className="text-sm" aria-label={t('ipd.board.summary')}>
          <thead className="bg-muted/60">
            <tr>
              <th className="px-3 py-1.5 text-left font-medium">{t('ipd.board.category')}</th>
              {cols.map((c) => (
                <th key={c} className="px-3 py-1.5 text-right font-medium">
                  {t(`ipd.board.cols.${c}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {board.summary.map((s) => (
              <tr key={s.category} className="border-t">
                <td className="px-3 py-1">{t(`ipd.category.${s.category}`)}</td>
                {cols.map((c) => (
                  <td key={c} className={cn('px-3 py-1 text-right tabular-nums', c === 'AVAILABLE' && 'font-semibold')}>
                    {c === 'total' ? s.total : c === 'soon' ? freeSoon(s.category) : s[c]}
                  </td>
                ))}
              </tr>
            ))}
            <tr className="border-t bg-muted/30 font-semibold">
              <td className="px-3 py-1">{t('ipd.board.allBeds')}</td>
              {cols.map((c) => (
                <td key={c} className="px-3 py-1 text-right tabular-nums" data-testid={`total-${c}`}>
                  {c === 'total' ? board.totals.total : c === 'soon' ? allSoon : board.totals[c]}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <div className="rounded-lg border px-4 py-2 text-sm" aria-label={t('ipd.board.waitlist')}>
        <p className="font-medium">{t('ipd.board.waitlist')}</p>
        <p className="tabular-nums">
          <span className="font-semibold text-red-700">
            {t('ipd.priority.EMERGENCY')} {board.waitlist.EMERGENCY}
          </span>
          {' · '}
          {t('ipd.priority.URGENT')} {board.waitlist.URGENT}
          {' · '}
          {t('ipd.priority.ELECTIVE')} {board.waitlist.ELECTIVE}
        </p>
        {board.totals.virtual > 0 && (
          <p className="text-muted-foreground">{t('ipd.board.virtualInUse', { count: board.totals.virtual })}</p>
        )}
      </div>
    </div>
  );
}

function Legend() {
  const { t } = useTranslation();
  return (
    <ul className="flex flex-wrap gap-3 text-sm" aria-label={t('ipd.board.legend')}>
      {BED_LOOKS.map((look) => (
        <li key={look} className="flex items-center gap-1.5">
          <span aria-hidden className={cn('inline-block size-5 rounded border-2', BED_LOOK_CLASS[look])} />
          {t(`ipd.look.${look}`)}
        </li>
      ))}
    </ul>
  );
}

function WardGrid({
  beds,
  ward,
  onOpen,
}: {
  beds: IpdBoardBed[];
  ward: IpdWard | undefined;
  onOpen: (id: string) => void;
}) {
  const { t } = useTranslation();
  const w = beds[0]!.ward;
  const free = beds.filter((b) => b.status === 'AVAILABLE').length;
  return (
    <section aria-labelledby={`ward-${w.id}`} className="rounded-lg border p-2">
      <h2 id={`ward-${w.id}`} className="flex flex-wrap items-baseline gap-x-3 px-1 pb-1.5 text-sm">
        <span className="font-semibold">
          {w.code} · {w.name}
        </span>
        <span className="text-muted-foreground">
          {[w.block, w.floor && t('ipd.board.floor', { floor: w.floor }), ward && t(`ipd.gender.${ward.genderRule}`)]
            .filter(Boolean)
            .join(' · ')}
        </span>
        <span className="ml-auto tabular-nums">{t('ipd.board.freeOf', { free, total: beds.length })}</span>
      </h2>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(4.5rem,1fr))] gap-1">
        {beds.map((b) => (
          <li key={b.id}>
            <BedTile bed={b} onOpen={onOpen} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function BedTile({ bed, onOpen }: { bed: IpdBoardBed; onOpen: (id: string) => void }) {
  const { t } = useTranslation();
  const look = bedLook(bed);
  const who = bed.occupant?.patient.fullName ?? bed.reservation?.patient?.fullName;
  const flagged = bed.flags.cleaningOverdue || bed.flags.absenceOverdue;
  return (
    <button
      type="button"
      onClick={() => onOpen(bed.id)}
      data-testid={`bed-${bed.code}`}
      data-status={bed.status}
      aria-label={`${bed.code}: ${t(`ipd.look.${look}`)}${who ? `, ${who}` : ''}`}
      className={cn(
        'relative flex min-h-11 w-full flex-col items-center justify-center rounded border-2 px-0.5 py-0.5 text-center leading-tight',
        'focus-visible:ring-[3px] focus-visible:ring-ring/60 focus-visible:outline-none',
        BED_LOOK_CLASS[look],
        bed.isVirtual && 'outline outline-1 outline-offset-1 outline-slate-500',
      )}
    >
      <span className="font-mono text-xs font-semibold">{bed.code}</span>
      {who && <span className="w-full truncate text-[10px]">{who.split(' ')[0]}</span>}
      {flagged && <AlertTriangle aria-hidden className="absolute top-0.5 right-0.5 size-3" />}
    </button>
  );
}

function BedSheet({ bed, onClose }: { bed: IpdBoardBed | null; onClose: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const canManage = usePermission('ipd.bed.manage');
  const canChart = usePermission('nursing.view');
  const canClean = usePermission('ipd.bed.status');
  const canAdmit = usePermission('ipd.admit');
  const [blocking, setBlocking] = useState(false);
  const [pending, setPending] = useState(false);
  const act = async (action: 'BLOCK' | 'UNBLOCK' | 'START_CLEANING' | 'READY', reason?: string) => {
    if (!bed) return;
    setPending(true);
    try {
      await setIpdBedStatus(bed.id, { action, reason });
      toast.success(t(`ipd.bedActions.done.${action}`, { bed: bed.code }));
      setBlocking(false);
      await invalidateIpd(queryClient);
    } catch (error) {
      toast.error(ipdErrorText(t, error));
    } finally {
      setPending(false);
    }
  };
  return (
    <Sheet open={!!bed} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full sm:max-w-md">
        {bed && (
          <>
            <SheetHeader>
              <SheetTitle>
                {t('ipd.bed.title', { bed: bed.code })} · {t(`ipd.look.${bedLook(bed)}`)}
              </SheetTitle>
              <SheetDescription>
                {bed.ward.code} · {bed.ward.name} · {t(`ipd.category.${bed.category}`)}
                {bed.roomCode ? ` · ${t('ipd.bed.room', { room: bed.roomCode })}` : ''}
              </SheetDescription>
            </SheetHeader>
            <div className="space-y-4 px-4 text-sm">
              {bed.occupant && (
                <div className="space-y-1 rounded-md border p-3">
                  <p className="text-base font-semibold">{bed.occupant.patient.fullName}</p>
                  <p>
                    <span className="font-mono">{bed.occupant.patient.uhid}</span> ·{' '}
                    <span className="font-mono">{bed.occupant.ipNo}</span>
                    {bed.occupant.mlc && <span className="ml-2 font-semibold text-red-700">MLC</span>}
                  </p>
                  <p>{t('ipd.bed.admittedAt', { at: formatDateTime(bed.occupant.admittedAt) })}</p>
                  {bed.occupant.expectedDischargeDate && (
                    <p>{t('ipd.bed.edd', { date: formatDate(bed.occupant.expectedDischargeDate) })}</p>
                  )}
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button asChild variant="outline" className="min-h-11">
                      <Link to={`/ipd/admissions/${bed.occupant.admissionId}`}>{t('ipd.bed.openAdmission')}</Link>
                    </Button>
                    {canChart && (
                      <Button asChild variant="outline" className="min-h-11">
                        <Link to={`/ward/${bed.occupant.admissionId}`}>{t('ipd.bed.openChart')}</Link>
                      </Button>
                    )}
                  </div>
                </div>
              )}
              {bed.reservation && (
                <p className="rounded-md bg-violet-50 p-3">
                  {t('ipd.bed.reservedFor', {
                    name: bed.reservation.patient?.fullName ?? '—',
                    time: formatDateTime(bed.reservation.holdUntil),
                  })}
                </p>
              )}
              {bed.status === 'BLOCKED' && bed.blockReason && (
                <p className="rounded-md bg-red-50 p-3">{t('ipd.bed.blockedBecause', { reason: bed.blockReason })}</p>
              )}
              {bed.status === 'CLEANING' && (
                <p className="flex items-center gap-2">
                  <Clock aria-hidden className="size-4" />
                  {t(bed.cleaningType === 'TERMINAL' ? 'ipd.bed.terminal' : 'ipd.bed.cleaning', {
                    time: elapsed(t, minutesSince(bed.statusSince)),
                  })}
                </p>
              )}
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                <dt className="text-muted-foreground">{t('ipd.bed.tariff')}</dt>
                <dd>{bed.tariffClass}</dd>
                <dt className="text-muted-foreground">{t('ipd.bed.equipment')}</dt>
                <dd>{bed.equipment.length ? bed.equipment.map((e) => t(`ipd.need.${e}`)).join(', ') : '—'}</dd>
                <dt className="text-muted-foreground">{t('ipd.bed.since')}</dt>
                <dd>{formatDateTime(bed.statusSince)}</dd>
              </dl>
              <div className="flex flex-wrap gap-2">
                {bed.status === 'AVAILABLE' && canAdmit && (
                  <Button asChild className="min-h-11">
                    <Link to={`/ipd/admit?bedId=${bed.id}`}>{t('ipd.bed.admitHere')}</Link>
                  </Button>
                )}
                {canManage && (bed.status === 'AVAILABLE' || bed.status === 'CLEANING') && (
                  <Button variant="outline" className="min-h-11" onClick={() => setBlocking(true)}>
                    {t('ipd.bedActions.BLOCK')}
                  </Button>
                )}
                {canManage && bed.status === 'BLOCKED' && (
                  <Button variant="outline" className="min-h-11" disabled={pending} onClick={() => void act('UNBLOCK')}>
                    {t('ipd.bedActions.UNBLOCK')}
                  </Button>
                )}
                {canClean && bed.status === 'CLEANING' && !bed.cleaningStartedAt && (
                  <Button variant="outline" className="min-h-11" disabled={pending} onClick={() => void act('START_CLEANING')}>
                    {t('ipd.bedActions.START_CLEANING')}
                  </Button>
                )}
                {canClean && bed.status === 'CLEANING' && (
                  <Button className="min-h-11" disabled={pending} onClick={() => void act('READY')}>
                    {t('ipd.bedActions.READY')}
                  </Button>
                )}
              </div>
            </div>
            <ReasonDialog
              open={blocking}
              onOpenChange={setBlocking}
              title={t('ipd.bedActions.blockTitle', { bed: bed.code })}
              description={t('ipd.bedActions.blockText')}
              confirmLabel={t('ipd.bedActions.BLOCK')}
              minLength={3}
              pending={pending}
              onConfirm={(reason) => void act('BLOCK', reason)}
            />
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
