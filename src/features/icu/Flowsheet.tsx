import { CheckCheck, Save } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  editIcuValue,
  markIcuArtefact,
  recordIcuValues,
  verifyIcuValue,
} from '@/api/generated/icu/icu';
import type {
  IcuFlowsheet,
  IcuFlowsheetEntriesItem,
  IcuParam,
  IcuRecordValuesValuesItemParam,
  IcuStay,
} from '@/api/generated/model';
import { usePermissions } from '@/auth/usePermission';
import { ErrorState } from '@/components/hms/ErrorState';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useFlowsheet } from './useFlowsheet';
import { useIcuAction } from './useIcuAction';
import {
  GROUPS,
  hourKey,
  hourLabel,
  outOfRange,
  parseValue,
  rowErrors,
  WINDOWS,
  withUnit,
} from './utils';

/**
 * W8 hourly flowsheet: parameters down (vitals, ventilator, neuro), the entry column first, then the hours newest
 * first. Type the values of this hour (Enter goes to the next box, Ctrl+Enter saves them all); MAP comes from SBP and
 * DBP by itself. A value out of range is flagged before saving and the API names the row it refuses. Click a value to
 * verify it, correct a typed value, or mark a wrong reading as an artefact (device values are never corrected).
 * Below: GCS, intake / output per hour with the balance, and the drips with their dose.
 */
export function Flowsheet({ stay }: { stay: IcuStay }) {
  const { t } = useTranslation();
  const [hours, setHours] = useState<number>(24);
  const sheet = useFlowsheet(stay, hours);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('icu.flow.window')}>
        {WINDOWS.map((h) => (
          <Button
            key={h}
            variant={h === hours ? 'default' : 'outline'}
            className="min-h-11"
            aria-pressed={h === hours}
            onClick={() => setHours(h)}
          >
            {t(`icu.flow.windows.${h}`)}
          </Button>
        ))}
      </div>
      {sheet.isError ? (
        <ErrorState error={sheet.error} onRetry={() => void sheet.refetch()} />
      ) : !sheet.data ? (
        <Skeleton className="h-96 w-full" />
      ) : (
        <Grid stay={stay} sheet={sheet.data} />
      )}
    </div>
  );
}

function Grid({ stay, sheet }: { stay: IcuStay; sheet: IcuFlowsheet }) {
  const { t } = useTranslation();
  const has = usePermissions();
  const canWrite = has('icu.chart.write') && !stay.closedAt;
  const hours = useMemo(() => [...sheet.hours].reverse(), [sheet.hours]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [cell, setCell] = useState<{ param: IcuParam; hour: string } | null>(null);
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const { busy, run } = useIcuAction();
  // parameters by group; the first of each group carries the group heading row
  const params = useMemo(
    () =>
      GROUPS.flatMap((g) => sheet.params.filter((p) => p.group === g).map((p, j) => ({ ...p, header: j === 0 }))),
    [sheet.params],
  );

  const save = async () => {
    const sent = params.flatMap((p) => {
      const v = parseValue(p, values[p.code] ?? '');
      return v === undefined ? [] : [{ param: p.code as IcuRecordValuesValuesItemParam, value: v }];
    });
    if (!sent.length) return toast.error(t('icu.flow.nothing'));
    const result = await run(
      () => recordIcuValues(stay.id, { values: sent }),
      t('icu.flow.saved', { count: sent.length }),
      (err) => {
        const rows = rowErrors(sent, err);
        if (!Object.keys(rows).length) return false;
        setErrors(rows);
        toast.error(t('icu.flow.fixRows'));
        return true;
      },
    );
    if (!result) return;
    setValues({});
    setErrors({});
    for (const a of result.alarms) {
      toast.error(
        t('icu.flow.alarm', {
          priority: t(`icu.priority.${a.priority}`),
          param: t(`icu.param.${a.param}`, { defaultValue: a.param }),
          value: a.value,
        }),
      );
    }
    inputs.current[0]?.focus();
  };
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>, i: number) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) return void save();
    const next = inputs.current.slice(i + 1).find(Boolean);
    if (next) next.focus();
    else void save();
  };

  return (
    <div className="space-y-4">
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full border-collapse text-sm" aria-label={t('icu.flow.title')}>
          <thead className="bg-muted/60">
            <tr>
              <th className="sticky left-0 z-10 bg-muted px-2 py-2 text-left font-medium">{t('icu.flow.param')}</th>
              {canWrite && <th className="min-w-28 bg-sky-50 px-2 py-2 text-left font-medium">{t('icu.flow.now')}</th>}
              {hours.map((h) => (
                <th key={h} className="min-w-14 px-2 py-2 text-right font-medium tabular-nums">
                  {hourLabel(h)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {params.map((p, i) => {
              const typed = parseValue(p, values[p.code] ?? '');
              const flagged = outOfRange(p, typed) || !!errors[p.code];
              return [
                p.header && (
                  <tr key={`g-${p.group}`} className="bg-muted/30">
                    <th colSpan={hours.length + 2} className="px-2 py-1 text-left text-xs font-semibold uppercase">
                      {t(`icu.group.${p.group}`)}
                    </th>
                  </tr>
                ),
                <tr key={p.code} className="border-t">
                  <th scope="row" className="sticky left-0 z-10 bg-background px-2 py-1 text-left font-normal">
                    {t(`icu.param.${p.code}`, { defaultValue: p.label })}
                    {p.unit && <span className="ml-1 text-xs text-muted-foreground">{p.unit}</span>}
                  </th>
                  {canWrite && (
                    <td className="bg-sky-50/60 px-1 py-1">
                      <Input
                        ref={(el) => {
                          inputs.current[i] = el;
                        }}
                        aria-label={t(`icu.param.${p.code}`, { defaultValue: p.label })}
                        aria-invalid={flagged || undefined}
                        inputMode={p.kind === 'number' && p.code !== 'GCS_V' ? 'decimal' : 'text'}
                        className={cn('h-9 w-24', flagged && 'border-red-600 bg-red-50')}
                        value={values[p.code] ?? ''}
                        onChange={(e) => setValues((v) => ({ ...v, [p.code]: e.target.value }))}
                        onKeyDown={(e) => onKey(e, i)}
                      />
                      {errors[p.code] && (
                        <span className="block text-xs text-red-700" role="alert">
                          {errors[p.code]}
                        </span>
                      )}
                    </td>
                  )}
                  {hours.map((h) => {
                    const v = sheet.grid[p.code]?.[h];
                    return (
                      <td key={h} className="px-1 py-1 text-right tabular-nums">
                        {v !== undefined ? (
                          <button
                            type="button"
                            className={cn(
                              'min-h-9 w-full rounded px-1 hover:bg-muted',
                              outOfRange(p, v) && 'font-semibold text-red-700',
                            )}
                            onClick={() => setCell({ param: p, hour: h })}
                          >
                            {v}
                          </button>
                        ) : (
                          <span className="text-muted-foreground/50">·</span>
                        )}
                      </td>
                    );
                  })}
                </tr>,
              ];
            })}
            <tr className="border-t bg-muted/20">
              <th scope="row" className="sticky left-0 bg-muted px-2 py-1 text-left font-medium">
                {t('icu.flow.gcs')}
              </th>
              {canWrite && <td />}
              {hours.map((h) => (
                <td key={h} className="px-2 py-1 text-right font-medium tabular-nums">
                  {sheet.gcs[h] ?? ''}
                </td>
              ))}
            </tr>
            {(['in', 'out'] as const).map((k) => (
              <tr key={k} className="border-t">
                <th scope="row" className="sticky left-0 bg-background px-2 py-1 text-left font-normal">
                  {t(`icu.flow.io.${k}`)}
                </th>
                {canWrite && <td />}
                {hours.map((h) => (
                  <td key={h} className="px-2 py-1 text-right tabular-nums">
                    {sheet.io.byHour[h]?.[k] || ''}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {canWrite && (
        <div className="flex flex-wrap items-center gap-3">
          <Button className="min-h-11" disabled={busy} onClick={() => void save()}>
            <Save aria-hidden />
            {t('icu.flow.save')}
          </Button>
          <span className="text-sm text-muted-foreground">{t('icu.flow.keys')}</span>
        </div>
      )}
      <dl className="flex flex-wrap gap-4 rounded-lg border p-3 text-sm" aria-label={t('icu.flow.io.title')}>
        {(['intakeMl', 'outputMl', 'urineMl', 'balanceMl'] as const).map((k) => (
          <div key={k}>
            <dt className="text-muted-foreground">{t(`icu.flow.io.${k}`)}</dt>
            <dd className="text-lg font-semibold tabular-nums" data-testid={`io-${k}`}>
              {sheet.io[k]} ml
            </dd>
          </div>
        ))}
      </dl>
      {sheet.infusions.length > 0 && (
        <section aria-label={t('icu.flow.drips')} className="rounded-lg border p-3">
          <h3 className="mb-2 font-semibold">{t('icu.flow.drips')}</h3>
          <ul className="space-y-1 text-sm">
            {sheet.infusions.map((i) => (
              <li key={i.id} className={cn(i.stoppedAt && 'text-muted-foreground line-through')}>
                {i.drug}: {i.rateMlH} ml/h
                {i.doseMcgKgMin !== null && ` = ${i.doseMcgKgMin} mcg/kg/min`}
              </li>
            ))}
          </ul>
        </section>
      )}
      <CellDialog
        cell={cell}
        entries={sheet.entries}
        canWrite={canWrite}
        onClose={() => setCell(null)}
      />
    </div>
  );
}

function CellDialog({
  cell,
  entries,
  canWrite,
  onClose,
}: {
  cell: { param: IcuParam; hour: string } | null;
  entries: IcuFlowsheetEntriesItem[];
  canWrite: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [artefact, setArtefact] = useState<IcuFlowsheetEntriesItem | null>(null);
  const [editing, setEditing] = useState<{ id: string; value: string } | null>(null);
  const { busy, run } = useIcuAction();
  const rows = cell ? entries.filter((e) => e.param === cell.param.code && hourKey(e.at) === cell.hour) : [];
  const label = cell ? t(`icu.param.${cell.param.code}`, { defaultValue: cell.param.label }) : '';
  const saveEdit = async () => {
    if (!editing || !cell) return;
    const v = parseValue(cell.param, editing.value);
    if (v === undefined) return;
    if (await run(() => editIcuValue(editing.id, { value: v }), t('icu.flow.corrected'))) setEditing(null);
  };
  return (
    <>
      <Dialog open={!!cell && !artefact} onOpenChange={(o) => !o && onClose()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{label}</DialogTitle>
            <DialogDescription>{cell && hourLabel(cell.hour)}</DialogDescription>
          </DialogHeader>
          <ul className="space-y-3">
            {rows.map((e) => (
              <li key={e.id} className="space-y-1 rounded-md border p-2" data-testid={`entry-${e.id}`}>
                <div className={cn('flex flex-wrap items-center gap-2', e.artefact && 'line-through')}>
                  <strong className="text-lg tabular-nums">{withUnit(e.value, cell?.param.unit ?? '')}</strong>
                  <span className="text-sm text-muted-foreground">
                    {formatDateTime(e.at)} · {t(`icu.source.${e.source}`)} · {e.enteredBy?.name ?? ''}
                  </span>
                </div>
                {e.artefact && (
                  <p className="text-sm text-amber-800">{t('icu.flow.artefactReason', { reason: e.artefactReason ?? '' })}</p>
                )}
                {e.verifiedAt && (
                  <p className="text-sm text-emerald-800">
                    {t('icu.flow.verifiedBy', { name: e.verifiedBy?.name ?? '', at: formatDateTime(e.verifiedAt) })}
                  </p>
                )}
                {canWrite && !e.artefact && (
                  <div className="flex flex-wrap gap-2">
                    {!e.verifiedAt && (
                      <Button
                        variant="outline"
                        className="min-h-11"
                        disabled={busy}
                        onClick={() => void run(() => verifyIcuValue(e.id), t('icu.flow.verified'))}
                      >
                        <CheckCheck aria-hidden />
                        {t('icu.flow.verify')}
                      </Button>
                    )}
                    {e.source === 'MANUAL' &&
                      (editing?.id === e.id ? (
                        <span className="flex gap-2">
                          <Input
                            aria-label={t('icu.flow.newValue')}
                            className="h-11 w-28"
                            value={editing.value}
                            autoFocus
                            onChange={(ev) => setEditing({ id: e.id, value: ev.target.value })}
                            onKeyDown={(ev) => ev.key === 'Enter' && void saveEdit()}
                          />
                          <Button className="min-h-11" disabled={busy} onClick={() => void saveEdit()}>
                            {t('common.save')}
                          </Button>
                        </span>
                      ) : (
                        <Button
                          variant="outline"
                          className="min-h-11"
                          onClick={() => setEditing({ id: e.id, value: String(e.value) })}
                        >
                          {t('icu.flow.correct')}
                        </Button>
                      ))}
                    {e.source === 'DEVICE' && (
                      <span className="self-center text-sm text-muted-foreground">{t('icu.flow.deviceReadonly')}</span>
                    )}
                    <Button variant="outline" className="min-h-11" onClick={() => setArtefact(e)}>
                      {t('icu.flow.artefact')}
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
      <ReasonDialog
        open={!!artefact}
        onOpenChange={(o) => !o && setArtefact(null)}
        title={t('icu.flow.artefactTitle', { param: label })}
        description={t('icu.flow.artefactText')}
        confirmLabel={t('icu.flow.artefact')}
        minLength={3}
        pending={busy}
        onConfirm={(reason) => {
          const e = artefact;
          if (!e) return;
          void run(() => markIcuArtefact(e.id, { reason }), t('icu.flow.artefactDone')).then((ok) => {
            if (ok) setArtefact(null);
          });
        }}
      />
    </>
  );
}
