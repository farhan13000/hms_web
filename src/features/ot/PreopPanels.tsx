import { Check, Minus } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { recordOtPac, saveOtPreop } from '@/api/generated/ot/ot';
import type { OtCase, OtPacInput, OtPreopInputItems } from '@/api/generated/model';
import { usePermission } from '@/auth/usePermission';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { NativeSelect } from '@/features/patients/fields';
import { formatDate, formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useOtAction } from './useOtAction';
import { nowLocal, PAC_FITNESS } from './utils';

type Mark = true | 'NA' | undefined;

/** A big three-way toggle for one checklist line: not done, done (tick) or not applicable. */
export function MarkToggle({
  label,
  value,
  allowNa,
  disabled,
  onChange,
}: {
  label: string;
  value: Mark;
  allowNa: boolean;
  disabled?: boolean;
  onChange: (v: Mark) => void;
}) {
  const { t } = useTranslation();
  return (
    <div
      className={cn(
        'flex min-h-14 items-center justify-between gap-3 rounded-lg border-2 px-3 py-2',
        value === true ? 'border-emerald-600 bg-emerald-50' : value === 'NA' ? 'border-slate-400 bg-slate-50' : 'border-input',
      )}
    >
      <span className="font-medium">{label}</span>
      <span className="flex shrink-0 gap-2">
        <Button
          type="button"
          variant={value === true ? 'default' : 'outline'}
          className={cn('min-h-12 min-w-14', value === true && 'bg-emerald-700 hover:bg-emerald-800')}
          aria-pressed={value === true}
          aria-label={t('ot.check.done', { item: label })}
          disabled={disabled}
          onClick={() => onChange(value === true ? undefined : true)}
        >
          <Check aria-hidden />
        </Button>
        {allowNa && (
          <Button
            type="button"
            variant={value === 'NA' ? 'secondary' : 'outline'}
            className="min-h-12 min-w-14"
            aria-pressed={value === 'NA'}
            aria-label={t('ot.check.na', { item: label })}
            disabled={disabled}
            onClick={() => onChange(value === 'NA' ? undefined : 'NA')}
          >
            <Minus aria-hidden />
            {t('ot.check.naShort')}
          </Button>
        )}
      </span>
    </div>
  );
}

/** Pre-anaesthetic check (ot.pac): ASA, airway, fitness. A case needs a valid FIT / FIT_WITH_RISK PAC to be ready. */
export function PacPanel({ c }: { c: OtCase }) {
  const { t } = useTranslation();
  const id = useId();
  const can = usePermission('ot.pac');
  const { busy, run } = useOtAction();
  const pac = c.pac;
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState({
    asa: String(pac?.asa ?? ''),
    asaEmergency: pac?.asaEmergency ?? false,
    mallampati: String(pac?.airway.mallampati ?? ''),
    mouthOpening: pac?.airway.mouthOpening ?? '',
    neckMovement: pac?.airway.neckMovement ?? '',
    difficultAirway: pac?.airway.difficultAirway ?? false,
    comorbidities: pac?.comorbidities.join(', ') ?? '',
    investigations: pac?.investigations ?? '',
    plan: pac?.plan ?? '',
    fitness: pac?.fitness ?? '',
    validTill: pac?.validTill?.slice(0, 10) ?? '',
  });
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));
  const closed = ['DONE', 'CANCELLED', 'PACU'].includes(c.status) || !!c.times.inOt;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!v.asa || !v.mallampati || !v.fitness) {
      setError(t('ot.pac.errors.required'));
      return;
    }
    setError(null);
    const body: OtPacInput = {
      asa: Number(v.asa),
      asaEmergency: v.asaEmergency,
      airway: {
        mallampati: Number(v.mallampati),
        mouthOpening: v.mouthOpening.trim() || null,
        neckMovement: v.neckMovement.trim() || null,
        difficultAirway: v.difficultAirway,
      },
      comorbidities: v.comorbidities
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      ...(v.investigations.trim() ? { investigations: v.investigations.trim() } : {}),
      ...(v.plan.trim() ? { plan: v.plan.trim() } : {}),
      fitness: v.fitness as OtPacInput['fitness'],
      ...(v.validTill ? { validTill: v.validTill } : {}),
    };
    if (await run(() => recordOtPac(c.id, body), t('ot.pac.saved'))) setEditing(false);
  };

  return (
    <section className="space-y-3 rounded-lg border p-4" aria-labelledby={`${id}-h`}>
      <div className="flex items-center justify-between gap-2">
        <h2 id={`${id}-h`} className="text-lg font-semibold">
          {t('ot.pac.title')}
        </h2>
        {pac && (
          <StatusBadge tone={pac.fitness === 'UNFIT' ? 'danger' : pac.fitness === 'FIT_WITH_RISK' ? 'warning' : 'success'}>
            {t(`ot.pac.fitness.${pac.fitness}`)}
          </StatusBadge>
        )}
      </div>
      {pac && !editing && (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted-foreground">{t('ot.pac.asa')}</dt>
          <dd>
            ASA {pac.asa}
            {pac.asaEmergency ? 'E' : ''}
          </dd>
          <dt className="text-muted-foreground">{t('ot.pac.mallampati')}</dt>
          <dd>
            {pac.airway.mallampati}
            {pac.airway.difficultAirway && ` · ${t('ot.pac.difficultAirway')}`}
          </dd>
          {pac.comorbidities.length > 0 && (
            <>
              <dt className="text-muted-foreground">{t('ot.pac.comorbidities')}</dt>
              <dd>{pac.comorbidities.join(', ')}</dd>
            </>
          )}
          {pac.plan && (
            <>
              <dt className="text-muted-foreground">{t('ot.pac.plan')}</dt>
              <dd>{pac.plan}</dd>
            </>
          )}
          <dt className="text-muted-foreground">{t('ot.pac.validTill')}</dt>
          <dd>{formatDate(pac.validTill)}</dd>
          <dt className="text-muted-foreground">{t('ot.pac.by')}</dt>
          <dd>
            {pac.by.name} · {formatDateTime(pac.at)}
          </dd>
        </dl>
      )}
      {!pac && !editing && <p className="text-sm text-muted-foreground">{t('ot.pac.none')}</p>}
      {can && !closed && !editing && (
        <Button type="button" variant="outline" className="min-h-11" onClick={() => setEditing(true)}>
          {pac ? t('ot.pac.redo') : t('ot.pac.record')}
        </Button>
      )}
      {editing && (
        <form onSubmit={(e) => void save(e)} className="space-y-3" noValidate aria-label={t('ot.pac.title')}>
          <div className="grid grid-cols-2 gap-3">
            <Field>
              <FieldLabel htmlFor={`${id}-asa`}>{t('ot.pac.asa')}</FieldLabel>
              <NativeSelect
                id={`${id}-asa`}
                value={v.asa}
                emptyLabel="—"
                options={['1', '2', '3', '4', '5', '6'].map((n) => [n, `ASA ${n}`])}
                onChange={set('asa')}
              />
            </Field>
            <label className="flex min-h-11 items-center gap-2 self-end">
              <Checkbox checked={v.asaEmergency} onCheckedChange={(x) => setV((s) => ({ ...s, asaEmergency: x === true }))} />
              {t('ot.pac.asaEmergency')}
            </label>
            <Field>
              <FieldLabel htmlFor={`${id}-mp`}>{t('ot.pac.mallampati')}</FieldLabel>
              <NativeSelect
                id={`${id}-mp`}
                value={v.mallampati}
                emptyLabel="—"
                options={['1', '2', '3', '4'].map((n) => [n, n])}
                onChange={set('mallampati')}
              />
            </Field>
            <label className="flex min-h-11 items-center gap-2 self-end">
              <Checkbox
                checked={v.difficultAirway}
                onCheckedChange={(x) => setV((s) => ({ ...s, difficultAirway: x === true }))}
              />
              {t('ot.pac.difficultAirway')}
            </label>
            <Field>
              <FieldLabel htmlFor={`${id}-mo`}>{t('ot.pac.mouthOpening')}</FieldLabel>
              <Input id={`${id}-mo`} className="h-11" value={v.mouthOpening} onChange={set('mouthOpening')} />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-nm`}>{t('ot.pac.neckMovement')}</FieldLabel>
              <Input id={`${id}-nm`} className="h-11" value={v.neckMovement} onChange={set('neckMovement')} />
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor={`${id}-co`}>{t('ot.pac.comorbidities')}</FieldLabel>
            <Input
              id={`${id}-co`}
              className="h-11"
              placeholder={t('ot.pac.comorbiditiesHint')}
              value={v.comorbidities}
              onChange={set('comorbidities')}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-inv`}>{t('ot.pac.investigations')}</FieldLabel>
            <Textarea id={`${id}-inv`} rows={2} value={v.investigations} onChange={set('investigations')} />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-plan`}>{t('ot.pac.plan')}</FieldLabel>
            <Textarea id={`${id}-plan`} rows={2} value={v.plan} onChange={set('plan')} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field>
              <FieldLabel htmlFor={`${id}-fit`}>{t('ot.pac.fitnessLabel')}</FieldLabel>
              <NativeSelect
                id={`${id}-fit`}
                value={v.fitness}
                emptyLabel="—"
                options={PAC_FITNESS.map((f) => [f, t(`ot.pac.fitness.${f}`)])}
                onChange={set('fitness')}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-vt`}>{t('ot.pac.validTill')}</FieldLabel>
              <Input id={`${id}-vt`} type="date" className="h-11" value={v.validTill} onChange={set('validTill')} />
            </Field>
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit" className="min-h-11" disabled={busy}>
              {busy ? t('common.saving') : t('ot.pac.save')}
            </Button>
            <Button type="button" variant="ghost" className="min-h-11" onClick={() => setEditing(false)}>
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}

/** Ward pre-op checklist (ot.preop): each line ticked or N/A where allowed, plus nil-by-mouth since. */
export function PreopPanel({ c }: { c: OtCase }) {
  const { t } = useTranslation();
  const id = useId();
  const can = usePermission('ot.preop');
  const { busy, run } = useOtAction();
  const saved = (c.preop?.items ?? {}) as Record<string, unknown>;
  const [items, setItems] = useState<Record<string, Mark>>(() =>
    Object.fromEntries(
      c.preopItems.map((i) => [i.key, saved[i.key] === true ? true : saved[i.key] === 'NA' ? 'NA' : undefined]),
    ),
  );
  const [npo, setNpo] = useState(c.preop?.npoSince ? nowLocal(new Date(c.preop.npoSince)) : '');
  const locked = !can || !!c.times.inOt || ['DONE', 'CANCELLED', 'PACU'].includes(c.status);

  const save = async () => {
    const body: OtPreopInputItems = {};
    for (const [k, mark] of Object.entries(items)) if (mark) (body as Record<string, true | 'NA'>)[k] = mark;
    await run(
      () => saveOtPreop(c.id, { items: body, npoSince: npo ? new Date(npo).toISOString() : null }),
      t('ot.preop.saved'),
    );
  };

  return (
    <section className="space-y-3 rounded-lg border p-4" aria-labelledby={`${id}-h`}>
      <div className="flex items-center justify-between gap-2">
        <h2 id={`${id}-h`} className="text-lg font-semibold">
          {t('ot.preop.title')}
        </h2>
        {c.preop && (
          <StatusBadge tone={c.preop.complete ? 'success' : 'warning'}>
            {c.preop.complete ? t('ot.preop.complete') : t('ot.preop.incomplete')}
          </StatusBadge>
        )}
      </div>
      <div className="space-y-2">
        {c.preopItems.map((i) => (
          <MarkToggle
            key={i.key}
            label={t(`ot.preop.items.${i.key}`, { defaultValue: i.label })}
            value={items[i.key]}
            allowNa={i.allowNa}
            disabled={locked}
            onChange={(m) => setItems((x) => ({ ...x, [i.key]: m }))}
          />
        ))}
      </div>
      <Field>
        <FieldLabel htmlFor={`${id}-npo`}>{t('ot.preop.npoSince')}</FieldLabel>
        <Input
          id={`${id}-npo`}
          type="datetime-local"
          className="h-11 max-w-60"
          value={npo}
          disabled={locked}
          onChange={(e) => setNpo(e.target.value)}
        />
      </Field>
      {c.preop && c.preop.problems.length > 0 && (
        <ul className="list-disc pl-5 text-sm text-amber-800" aria-label={t('ot.preop.problems')}>
          {c.preop.problems.map((p) => (
            <li key={p.key}>{p.message}</li>
          ))}
        </ul>
      )}
      {c.preop && (
        <p className="text-xs text-muted-foreground">
          {t('ot.preop.by', { name: c.preop.by.name, at: formatDateTime(c.preop.updatedAt) })}
        </p>
      )}
      {!locked && (
        <Button type="button" className="min-h-11" disabled={busy} onClick={() => void save()}>
          {busy ? t('common.saving') : t('ot.preop.save')}
        </Button>
      )}
    </section>
  );
}
