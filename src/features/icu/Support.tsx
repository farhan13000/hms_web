import { Plus } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  addIcuDevice,
  changeIcuInfusionRate,
  removeIcuDevice,
  startIcuInfusion,
  stopIcuInfusion,
} from '@/api/generated/icu/icu';
import type { IcuStay, IcuStayInfusionsItem } from '@/api/generated/model';
import { usePermissions } from '@/auth/usePermission';
import { ConfirmDialog } from '@/components/hms/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/features/patients/fields';
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useIcuAction } from './useIcuAction';
import { DEVICE_KINDS, doseOf, num } from './utils';

/** Devices in / out (device days count for infection rates) and drips with the dose in mcg/kg/min. */
export function Support({ stay }: { stay: IcuStay }) {
  const has = usePermissions();
  const canWrite = has('icu.chart.write') && !stay.closedAt;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Devices stay={stay} canWrite={canWrite} />
      <Infusions stay={stay} canWrite={canWrite} />
    </div>
  );
}

function Devices({ stay, canWrite }: { stay: IcuStay; canWrite: boolean }) {
  const { t } = useTranslation();
  const id = useId();
  const [kind, setKind] = useState<(typeof DEVICE_KINDS)[number]>('VENTILATOR');
  const [site, setSite] = useState('');
  const [removing, setRemoving] = useState<string | null>(null);
  const { busy, run } = useIcuAction();
  const add = async () => {
    if (await run(() => addIcuDevice(stay.id, { kind, site: site.trim() }), t('icu.devices.added'))) setSite('');
  };
  return (
    <section className="space-y-3 rounded-lg border p-3" aria-label={t('icu.devices.title')}>
      <h3 className="font-semibold">{t('icu.devices.title')}</h3>
      <ul className="space-y-2">
        {stay.devices.map((d) => (
          <li key={d.id} className={cn('flex flex-wrap items-center gap-2 text-sm', d.removedAt && 'text-muted-foreground')}>
            <strong>{t(`icu.device.${d.kind}`)}</strong>
            {d.site && <span>· {d.site}</span>}
            <span>· {t('icu.devices.days', { count: d.days })}</span>
            <span>· {formatDateTime(d.insertedAt)}</span>
            {d.removedAt ? (
              <span>→ {formatDateTime(d.removedAt)}</span>
            ) : (
              canWrite && (
                <Button variant="outline" className="ml-auto min-h-11" onClick={() => setRemoving(d.id)}>
                  {t('icu.devices.remove')}
                </Button>
              )
            )}
          </li>
        ))}
        {stay.devices.length === 0 && <li className="text-sm text-muted-foreground">{t('icu.devices.none')}</li>}
      </ul>
      {canWrite && (
        <div className="flex flex-wrap items-end gap-2">
          <Field className="w-44">
            <FieldLabel htmlFor={`${id}-k`}>{t('icu.devices.kind')}</FieldLabel>
            <NativeSelect
              id={`${id}-k`}
              value={kind}
              options={DEVICE_KINDS.map((k) => [k, t(`icu.device.${k}`)])}
              onChange={(e) => setKind(e.target.value as (typeof DEVICE_KINDS)[number])}
            />
          </Field>
          <Field className="w-44">
            <FieldLabel htmlFor={`${id}-s`}>{t('icu.devices.site')}</FieldLabel>
            <Input id={`${id}-s`} maxLength={60} value={site} onChange={(e) => setSite(e.target.value)} />
          </Field>
          <Button className="min-h-11" disabled={busy} onClick={() => void add()}>
            <Plus aria-hidden />
            {t('icu.devices.add')}
          </Button>
        </div>
      )}
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={t('icu.devices.removeTitle')}
        confirmLabel={t('icu.devices.remove')}
        onConfirm={() => {
          const d = removing;
          if (d) void run(() => removeIcuDevice(d, {}), t('icu.devices.removed')).then(() => setRemoving(null));
        }}
      />
    </section>
  );
}

function Infusions({ stay, canWrite }: { stay: IcuStay; canWrite: boolean }) {
  const { t } = useTranslation();
  const id = useId();
  const [drug, setDrug] = useState('');
  const [conc, setConc] = useState('');
  const [rate, setRate] = useState('');
  const [error, setError] = useState('');
  const { busy, run } = useIcuAction();
  const c = num(conc);
  const r = num(rate);
  const preview = c !== undefined && r !== undefined ? doseOf(r, c, stay.weightKg) : null;
  const start = async () => {
    if (drug.trim().length < 2 || c === undefined || c <= 0 || r === undefined || r < 0) {
      return setError(t('icu.drips.errors.fields'));
    }
    setError('');
    const ok = await run(
      () => startIcuInfusion(stay.id, { drug: drug.trim(), concentrationMcgPerMl: c, rateMlH: r }),
      t('icu.drips.started'),
    );
    if (ok) {
      setDrug('');
      setConc('');
      setRate('');
    }
  };
  return (
    <section className="space-y-3 rounded-lg border p-3" aria-label={t('icu.drips.title')}>
      <h3 className="font-semibold">{t('icu.drips.title')}</h3>
      {stay.weightKg === null && <p className="text-sm text-amber-800">{t('icu.stay.weightForDose')}</p>}
      <ul className="space-y-2">
        {stay.infusions.map((i) => (
          <InfusionRow key={i.id} infusion={i} weightKg={stay.weightKg} canWrite={canWrite} />
        ))}
        {stay.infusions.length === 0 && <li className="text-sm text-muted-foreground">{t('icu.drips.none')}</li>}
      </ul>
      {canWrite && (
        <div className="grid gap-2 sm:grid-cols-3">
          <Field className="sm:col-span-3">
            <FieldLabel htmlFor={`${id}-d`}>{t('icu.drips.drug')}</FieldLabel>
            <Input id={`${id}-d`} maxLength={80} value={drug} onChange={(e) => setDrug(e.target.value)} />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-c`}>{t('icu.drips.concentration')}</FieldLabel>
            <Input id={`${id}-c`} inputMode="decimal" value={conc} onChange={(e) => setConc(e.target.value)} />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-r`}>{t('icu.drips.rate')}</FieldLabel>
            <Input id={`${id}-r`} inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} />
          </Field>
          <div className="flex items-end">
            <Button className="min-h-11 w-full" disabled={busy} onClick={() => void start()}>
              {t('icu.drips.start')}
            </Button>
          </div>
          {preview !== null && (
            <p className="text-sm sm:col-span-3" data-testid="dose-preview">
              {t('icu.drips.dose', { dose: preview })}
            </p>
          )}
          {error && <FieldError className="sm:col-span-3">{error}</FieldError>}
        </div>
      )}
    </section>
  );
}

function InfusionRow({
  infusion: i,
  weightKg,
  canWrite,
}: {
  infusion: IcuStayInfusionsItem;
  weightKg: number | null;
  canWrite: boolean;
}) {
  const { t } = useTranslation();
  const [rate, setRate] = useState('');
  const { busy, run } = useIcuAction();
  const r = num(rate);
  const change = async () => {
    if (r === undefined || r < 0) return;
    if (await run(() => changeIcuInfusionRate(i.id, { rateMlH: r }), t('icu.drips.rateChanged'))) setRate('');
  };
  return (
    <li className={cn('space-y-1 rounded-md border p-2 text-sm', i.stoppedAt && 'text-muted-foreground')} data-testid={`drip-${i.id}`}>
      <div className="flex flex-wrap items-baseline gap-2">
        <strong>{i.drug}</strong>
        <span>{i.concentrationMcgPerMl} mcg/ml</span>
        <span>· {i.rateMlH} ml/h</span>
        {i.doseMcgKgMin !== null && <strong>= {i.doseMcgKgMin} mcg/kg/min</strong>}
        {i.stoppedAt && <span>· {t('icu.drips.stoppedAt', { at: formatDateTime(i.stoppedAt) })}</span>}
      </div>
      {canWrite && !i.stoppedAt && (
        <div className="flex flex-wrap items-center gap-2">
          <Input
            aria-label={t('icu.drips.newRate', { drug: i.drug })}
            inputMode="decimal"
            className="h-11 w-24"
            value={rate}
            onChange={(e) => setRate(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void change()}
          />
          <Button variant="outline" className="min-h-11" disabled={busy || r === undefined} onClick={() => void change()}>
            {t('icu.drips.changeRate')}
          </Button>
          {r !== undefined && doseOf(r, i.concentrationMcgPerMl, weightKg) !== null && (
            <span>→ {doseOf(r, i.concentrationMcgPerMl, weightKg)} mcg/kg/min</span>
          )}
          <Button
            variant="outline"
            className="ml-auto min-h-11"
            disabled={busy}
            onClick={() => void run(() => stopIcuInfusion(i.id, {}), t('icu.drips.stopped'))}
          >
            {t('icu.drips.stop')}
          </Button>
        </div>
      )}
    </li>
  );
}
