import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Pill, RotateCcw } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type { IpdAdmissionDetail, NursingMarDose, NursingMarOrdersItem } from '@/api/generated/model';
import { useNotGivenNursingDose, useNursingMar } from '@/api/generated/nursing/nursing';
import { usePermissions } from '@/auth/usePermission';
import { EmptyState } from '@/components/hms/EmptyState';
import { ErrorState } from '@/components/hms/ErrorState';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { ScanInput, type ScanState } from '@/components/hms/ScanInput';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDate, formatTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { GiveDoseDialog, type GiveTarget } from './GiveDoseDialog';
import {
  CELL_CLASS,
  cellLook,
  findScannedDose,
  invalidateNursing,
  isActionable,
  WARD_POLL_MS,
  wardErrorText,
  wristbandMatches,
} from './utils';

type Selected = { order: NursingMarOrdersItem; dose: NursingMarDose };

/**
 * The MAR (M04 W6): scan the wristband, then the medicine; its barcode finds the due dose and the give box opens,
 * Enter records it. Below, the drug × time grid: green given, yellow held / refused, red missed, a thick yellow
 * border = due now, dashed red = overdue, grey = later. Tapping a due dose offers hold / refused (with a reason).
 */
export function MarTab({ a, live }: { a: IpdAdmissionDetail; live: boolean }) {
  const { t } = useTranslation();
  const has = usePermissions();
  const queryClient = useQueryClient();
  const canGive = live && has('nursing.mar.administer');
  const mar = useNursingMar(a.id, undefined, { query: { refetchInterval: WARD_POLL_MS } });
  const [band, setBand] = useState<string | null>(null);
  const [bandState, setBandState] = useState<ScanState>(null);
  const [drugState, setDrugState] = useState<ScanState>(null);
  const [selected, setSelected] = useState<Selected | null>(null);
  const [give, setGive] = useState<GiveTarget | null>(null);
  const [notGiven, setNotGiven] = useState<'HELD' | 'REFUSED' | null>(null);
  const drugRef = useRef<HTMLInputElement>(null);
  const bandRef = useRef<HTMLInputElement>(null);
  const hold = useNotGivenNursingDose();

  const scanBand = (code: string) => {
    if (wristbandMatches(code, { ipNo: a.ipNo, uhid: a.patient.uhid })) {
      setBand(code);
      setBandState({ tone: 'ok', message: t('ward.mar.bandOk', { name: a.patient.fullName }) });
      setDrugState(null);
      setTimeout(() => drugRef.current?.focus(), 0);
    } else {
      setBand(null);
      setBandState({ tone: 'error', message: t('ward.mar.wrongPatient') });
    }
  };

  const scanDrug = (code: string) => {
    if (!band || !mar.data) return;
    const hit = findScannedDose(mar.data, code);
    if (hit.kind === 'dose') {
      setDrugState({ tone: 'ok', message: hit.order.drugName });
      setGive({ order: hit.order, dose: hit.dose, wristbandCode: band, drugCode: code });
    } else if (hit.kind === 'prn') {
      setDrugState({ tone: 'ok', message: hit.order.drugName });
      setGive({ order: hit.order, dose: null, wristbandCode: band, drugCode: code });
    } else if (hit.kind === 'notDue') {
      setDrugState({ tone: 'error', message: t('ward.mar.notDue', { drug: hit.order.drugName }) });
    } else if (selected && isActionable(selected.dose)) {
      // Not this order's own barcode: maybe the same medicine from another brand. The API checks the generic.
      setGive({ order: selected.order, dose: selected.dose, wristbandCode: band, drugCode: code });
    } else {
      setDrugState({ tone: 'error', message: t('ward.mar.notOnChart') });
    }
  };

  const reset = () => {
    setBand(null);
    setBandState(null);
    setDrugState(null);
    setSelected(null);
    setTimeout(() => bandRef.current?.focus(), 0);
  };

  const recordNotGiven = (reason: string) => {
    if (!selected || !notGiven) return;
    hold.mutate(
      { id: selected.dose.id, data: { status: notGiven, reason } },
      {
        onSuccess: () => {
          toast.success(t(notGiven === 'HELD' ? 'ward.mar.heldDone' : 'ward.mar.refusedDone'));
          setNotGiven(null);
          setSelected(null);
          void invalidateNursing(queryClient);
        },
        onError: (err) => toast.error(wardErrorText(t, err)),
      },
    );
  };

  return (
    <div className="space-y-4">
      {canGive && (
        <section
          aria-label={t('ward.mar.scanTitle')}
          className="grid gap-3 rounded-lg border bg-background p-4 md:grid-cols-[1fr_1fr_auto]"
        >
          <ScanInput
            ref={bandRef}
            autoFocus
            label={t('ward.mar.scanBand')}
            placeholder={t('ward.mar.scanBandHint')}
            onScan={scanBand}
            state={bandState}
          />
          <ScanInput
            ref={drugRef}
            label={t('ward.mar.scanDrug')}
            placeholder={band ? t('ward.mar.scanDrugHint') : t('ward.mar.scanBandFirst')}
            onScan={scanDrug}
            state={drugState}
            disabled={!band}
          />
          <Button type="button" variant="outline" className="min-h-11 self-end" onClick={reset}>
            <RotateCcw className="size-4" aria-hidden />
            {t('ward.mar.nextPatient')}
          </Button>
        </section>
      )}
      {mar.isPending ? (
        <Skeleton className="h-64" />
      ) : mar.isError ? (
        <ErrorState error={mar.error} onRetry={() => void mar.refetch()} />
      ) : mar.data.orders.length === 0 ? (
        <EmptyState icon={Pill} title={t('ward.mar.empty')} />
      ) : (
        <MarGrid
          orders={mar.data.orders}
          selectedId={selected?.dose.id}
          onSelect={(order, dose) => setSelected(isActionable(dose) ? { order, dose } : null)}
          onPrn={
            canGive
              ? (order) => {
                  if (!band) {
                    setBandState({ tone: 'error', message: t('ward.mar.scanBandFirst') });
                    bandRef.current?.focus();
                    return;
                  }
                  setDrugState({ tone: 'ok', message: t('ward.mar.prnScan', { drug: order.drugName }) });
                  drugRef.current?.focus();
                }
              : undefined
          }
        />
      )}
      {selected && canGive && (
        <section
          aria-label={t('ward.mar.selected')}
          className="sticky bottom-2 flex flex-wrap items-center gap-3 rounded-lg border-2 border-amber-500 bg-background p-3 shadow-lg"
        >
          <p className="min-w-0 flex-1">
            <span className="font-semibold">{selected.order.drugName}</span> {selected.dose.dose}{' '}
            {selected.order.doseUnit} · {formatTime(selected.dose.scheduledAt)}
            <span className="block text-sm text-muted-foreground">
              {band ? t('ward.mar.scanToGive') : t('ward.mar.scanBandFirst')}
            </span>
          </p>
          <Button type="button" variant="outline" className="min-h-11" onClick={() => setNotGiven('HELD')}>
            {t('ward.mar.hold')}
          </Button>
          <Button type="button" variant="outline" className="min-h-11" onClick={() => setNotGiven('REFUSED')}>
            {t('ward.mar.refused')}
          </Button>
          <Button type="button" variant="ghost" className="min-h-11" onClick={() => setSelected(null)}>
            {t('common.cancel')}
          </Button>
        </section>
      )}
      <GiveDoseDialog
        target={give}
        admissionId={a.id}
        windowMinutes={mar.data?.windowMinutes ?? 60}
        onClose={() => {
          setGive(null);
          setTimeout(() => drugRef.current?.focus(), 0);
        }}
        onGiven={() => {
          setGive(null);
          setSelected(null);
          setDrugState({ tone: 'ok', message: t('ward.mar.nextDrug') });
          setTimeout(() => drugRef.current?.focus(), 0);
        }}
      />
      <ReasonDialog
        open={notGiven !== null}
        onOpenChange={(open) => !open && setNotGiven(null)}
        title={notGiven === 'REFUSED' ? t('ward.mar.refusedTitle') : t('ward.mar.holdTitle')}
        description={
          selected ? `${selected.order.drugName} · ${formatTime(selected.dose.scheduledAt)}` : undefined
        }
        confirmLabel={notGiven === 'REFUSED' ? t('ward.mar.refused') : t('ward.mar.hold')}
        minLength={3}
        pending={hold.isPending}
        onConfirm={recordNotGiven}
      />
    </div>
  );
}

/** Column key per dose: its date + time (doses of all orders at the same time share a column). */
const slotKey = (iso: string) => iso.slice(0, 16);

export function MarGrid({
  orders,
  selectedId,
  onSelect,
  onPrn,
}: {
  orders: NursingMarOrdersItem[];
  selectedId?: string;
  onSelect: (order: NursingMarOrdersItem, dose: NursingMarDose) => void;
  onPrn?: (order: NursingMarOrdersItem) => void;
}) {
  const { t } = useTranslation();
  const slots = useMemo(() => {
    const keys = new Map<string, string>();
    for (const o of orders)
      for (const d of o.doses) if (!d.prn) keys.set(slotKey(d.scheduledAt), d.scheduledAt);
    return [...keys.entries()].sort(([x], [y]) => x.localeCompare(y)).map(([key, at]) => ({ key, at }));
  }, [orders]);

  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full border-separate border-spacing-1 text-sm">
        <caption className="sr-only">{t('ward.mar.gridCaption')}</caption>
        <thead>
          <tr>
            <th scope="col" className="sticky left-0 z-10 min-w-56 bg-background p-2 text-left">
              {t('ward.mar.drug')}
            </th>
            {slots.map((s, i) => (
              <th key={s.key} scope="col" className="min-w-16 p-1 text-center text-xs font-medium">
                {(i === 0 || formatDate(slots[i - 1]?.at ?? '') !== formatDate(s.at)) && (
                  <span className="block text-muted-foreground">{formatDate(s.at)}</span>
                )}
                {formatTime(s.at)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {orders.map((o) => {
            const stopped = o.status !== 'ACTIVE';
            const bySlot = new Map(o.doses.filter((d) => !d.prn).map((d) => [slotKey(d.scheduledAt), d]));
            const prnGiven = o.doses.filter((d) => d.prn);
            return (
              <tr key={o.orderId} className={cn(stopped && 'opacity-60')}>
                <th scope="row" className="sticky left-0 z-10 bg-background p-2 text-left font-normal">
                  <span className={cn('block font-semibold', stopped && 'line-through')}>{o.drugName}</span>
                  <span className="block text-xs text-muted-foreground">
                    {o.dose} {o.doseUnit} · {o.route} · {o.frequency}
                  </span>
                  <span className="mt-1 flex flex-wrap gap-1">
                    {o.highRisk && <StatusBadge tone="danger">{t('ward.mar.highRisk')}</StatusBadge>}
                    {o.prn && <StatusBadge tone="info">{t('ward.mar.prn')}</StatusBadge>}
                    {stopped && <StatusBadge tone="neutral">{t('ward.mar.stopped')}</StatusBadge>}
                  </span>
                  {o.prn && (
                    <span className="mt-1 block text-xs">
                      {prnGiven.length > 0
                        ? t('ward.mar.prnLast', {
                            time: formatTime(prnGiven.at(-1)!.givenAt ?? prnGiven.at(-1)!.scheduledAt),
                            count: prnGiven.length,
                          })
                        : t('ward.mar.prnNone')}
                    </span>
                  )}
                  {o.prn && !stopped && onPrn && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="mt-1 min-h-11"
                      onClick={() => onPrn(o)}
                    >
                      {t('ward.mar.givePrn')}
                    </Button>
                  )}
                </th>
                {slots.map((s) => {
                  const d = bySlot.get(s.key);
                  if (!d) return <td key={s.key} />;
                  const look = cellLook(d);
                  return (
                    <td key={s.key} className="p-0">
                      <button
                        type="button"
                        onClick={() => onSelect(o, d)}
                        aria-pressed={selectedId === d.id}
                        aria-label={`${o.drugName} ${formatTime(d.scheduledAt)}: ${t(`ward.mar.look.${look}`)}`}
                        title={d.reason ?? undefined}
                        className={cn(
                          'flex min-h-11 w-full min-w-14 flex-col items-center justify-center rounded border px-1 text-xs',
                          CELL_CLASS[look],
                          selectedId === d.id && 'ring-4 ring-sky-500',
                        )}
                      >
                        {look === 'given' ? (
                          <>
                            <CheckCircle2 className="size-4" aria-hidden />
                            {d.givenAt && formatTime(d.givenAt)}
                          </>
                        ) : (
                          <span>{t(`ward.mar.short.${look}`)}</span>
                        )}
                        {d.late && <span className="font-bold">{t('ward.mar.lateShort')}</span>}
                      </button>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
