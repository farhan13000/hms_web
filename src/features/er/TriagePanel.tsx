import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { previewErEsi, triageErVisit, useListErBays } from '@/api/generated/er/er';
import type { ErEsiSuggestion, ErVisit, ErVitals } from '@/api/generated/model';
import { problemOf } from '@/api/problem';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { NativeSelect } from '@/features/patients/fields';
import { cn } from '@/lib/utils';
import { ActivateCodeButton } from './ActivateCode';
import {
  COMPLAINT_PICKS,
  erErrorText,
  esiClass,
  gcsTotal,
  hasVitals,
  invalidateEr,
  needsOverrideReason,
  num,
} from './utils';

type VitalKey = 'sbp' | 'dbp' | 'hr' | 'rr' | 'spo2' | 'tempC' | 'pain';
const VITALS: VitalKey[] = ['sbp', 'dbp', 'hr', 'rr', 'spo2', 'tempC', 'pain'];
const FLAGS = ['noPulse', 'apnoea', 'unresponsive', 'onOxygen'] as const;
const GCS = { gcsE: 4, gcsV: 5, gcsM: 6 } as const;

/**
 * W1 triage (and re-triage): complaint (quick picks + text), vitals or why there are none, a GCS calculator, the
 * rules' ESI suggestion and red flags (live from the API), then the nurse's ESI (a different one needs a reason) and
 * a bay. ESI 1-2 shows "Activate code" next to the save button.
 */
export function TriagePanel({ visit, onDone }: { visit: ErVisit; onDone?: () => void }) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const bays = useListErBays({ includeInactive: 'false' });
  const last = visit.triages.at(-1);
  const [complaint, setComplaint] = useState(last?.complaint ?? visit.complaint);
  const [vitalText, setVitalText] = useState<Record<string, string>>({});
  const [flags, setFlags] = useState<Record<(typeof FLAGS)[number], boolean>>({
    noPulse: false,
    apnoea: false,
    unresponsive: false,
    onOxygen: false,
  });
  const [noVitalsReason, setNoVitalsReason] = useState('');
  const [highRisk, setHighRisk] = useState(false);
  const [resources, setResources] = useState<number | null>(null);
  const [esi, setEsi] = useState<number | null>(null);
  const [overrideReason, setOverrideReason] = useState('');
  const [bayId, setBayId] = useState(visit.bay?.id ?? '');
  const [suggestion, setSuggestion] = useState<ErEsiSuggestion | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const vitals = useMemo<ErVitals>(() => {
    const v: ErVitals = {};
    for (const k of [...VITALS, 'gcsE', 'gcsV', 'gcsM'] as const) {
      const n = num(vitalText[k] ?? '');
      if (n !== undefined) v[k] = n;
    }
    for (const f of FLAGS) if (flags[f]) v[f] = true;
    return v;
  }, [vitalText, flags]);
  const gcs = gcsTotal(vitals);

  // Ask the rules for a suggestion a moment after the nurse stops typing.
  useEffect(() => {
    const timer = setTimeout(() => {
      previewErEsi({ vitals, highRisk, ...(resources !== null ? { resources } : {}) })
        .then(setSuggestion)
        .catch(() => setSuggestion(null));
    }, 300);
    return () => clearTimeout(timer);
  }, [vitals, highRisk, resources]);

  const override = needsOverrideReason(suggestion?.esi ?? null, esi);
  const freeBays = (bays.data ?? []).filter((b) => !b.occupiedBy || b.occupiedBy.visitId === visit.id);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const need: Record<string, string> = {};
    if (complaint.trim().length < 2) need.complaint = t('er.triage.errors.complaint');
    if (!hasVitals(vitals) && noVitalsReason.trim().length < 3)
      need.noVitalsReason = t('er.triage.errors.noVitals');
    if (esi === null) need.esi = t('er.triage.errors.esi');
    if (override && overrideReason.trim().length < 3) need.overrideReason = t('er.triage.errors.override');
    setErrors(need);
    if (Object.keys(need).length || esi === null) return;
    setBusy(true);
    setError(null);
    try {
      await triageErVisit(visit.id, {
        complaint: complaint.trim(),
        ...(hasVitals(vitals) ? { vitals } : { noVitalsReason: noVitalsReason.trim() }),
        highRisk,
        ...(resources !== null ? { resources } : {}),
        esiFinal: esi,
        ...(override ? { overrideReason: overrideReason.trim() } : {}),
        ...(bayId ? { bayId } : {}),
      });
      toast.success(t('er.triage.saved', { esi }));
      await invalidateEr(queryClient);
      onDone?.();
    } catch (err) {
      const problem = problemOf(err);
      if (problem?.errors?.length) {
        setErrors(Object.fromEntries(problem.errors.map((x) => [x.path.replace('body.', ''), x.message])));
      }
      setError(erErrorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-5" noValidate aria-label={t('er.triage.title')}>
      <Field data-invalid={!!errors.complaint}>
        <FieldLabel htmlFor={`${id}-complaint`}>{t('er.triage.complaint')}</FieldLabel>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('er.triage.picks')}>
          {COMPLAINT_PICKS.map((p) => (
            <Button
              key={p}
              type="button"
              variant="outline"
              size="sm"
              className="min-h-9"
              onClick={() =>
                setComplaint((c) =>
                  c.trim() ? `${c.trim()} · ${t(`er.complaints.${p}`)}` : t(`er.complaints.${p}`),
                )
              }
            >
              {t(`er.complaints.${p}`)}
            </Button>
          ))}
        </div>
        <Input
          id={`${id}-complaint`}
          className="h-11"
          value={complaint}
          onChange={(e) => setComplaint(e.target.value)}
          aria-invalid={!!errors.complaint}
        />
        {errors.complaint && <FieldError>{errors.complaint}</FieldError>}
      </Field>

      <fieldset className="space-y-3 rounded-lg border p-4">
        <legend className="px-1 text-sm font-semibold text-muted-foreground">{t('er.triage.vitals')}</legend>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {VITALS.map((k) => (
            <Field key={k}>
              <FieldLabel htmlFor={`${id}-${k}`}>{t(`er.vitals.${k}`)}</FieldLabel>
              <Input
                id={`${id}-${k}`}
                inputMode="decimal"
                className="h-11 tabular-nums"
                value={vitalText[k] ?? ''}
                onChange={(e) => setVitalText((v) => ({ ...v, [k]: e.target.value }))}
              />
            </Field>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {(Object.keys(GCS) as (keyof typeof GCS)[]).map((k) => (
            <Field key={k} className="w-28">
              <FieldLabel htmlFor={`${id}-${k}`}>{t(`er.vitals.${k}`)}</FieldLabel>
              <NativeSelect
                id={`${id}-${k}`}
                value={vitalText[k] ?? ''}
                emptyLabel="—"
                options={Array.from({ length: GCS[k] }, (_, i) => [String(i + 1), String(i + 1)])}
                onChange={(e) => setVitalText((v) => ({ ...v, [k]: e.target.value }))}
              />
            </Field>
          ))}
          <p className="pb-2 text-lg font-semibold" data-testid="gcs-total" aria-live="polite">
            {t('er.triage.gcs', { total: gcs ?? '—' })}
          </p>
        </div>
        <div className="flex flex-wrap gap-4">
          {FLAGS.map((f) => (
            <label key={f} className="flex min-h-11 items-center gap-2">
              <Checkbox
                checked={flags[f]}
                onCheckedChange={(c) => setFlags((x) => ({ ...x, [f]: c === true }))}
              />
              {t(`er.vitals.${f}`)}
            </label>
          ))}
        </div>
        {!hasVitals(vitals) && (
          <Field data-invalid={!!errors.noVitalsReason}>
            <FieldLabel htmlFor={`${id}-novitals`}>{t('er.triage.noVitalsReason')}</FieldLabel>
            <Input
              id={`${id}-novitals`}
              className="h-11"
              value={noVitalsReason}
              onChange={(e) => setNoVitalsReason(e.target.value)}
              aria-invalid={!!errors.noVitalsReason}
            />
            {errors.noVitalsReason && <FieldError>{errors.noVitalsReason}</FieldError>}
          </Field>
        )}
      </fieldset>

      <div className="flex flex-wrap items-center gap-6">
        <label className="flex min-h-11 items-center gap-2">
          <Checkbox checked={highRisk} onCheckedChange={(c) => setHighRisk(c === true)} />
          {t('er.triage.highRisk')}
        </label>
        <fieldset className="flex flex-wrap items-center gap-2">
          <legend className="sr-only">{t('er.triage.resources')}</legend>
          <span className="text-sm font-medium">{t('er.triage.resources')}</span>
          {[0, 1, 2].map((r) => (
            <Button
              key={r}
              type="button"
              variant={resources === r ? 'default' : 'outline'}
              className="min-h-11"
              aria-pressed={resources === r}
              onClick={() => setResources(resources === r ? null : r)}
            >
              {t(`er.triage.resource${r}`)}
            </Button>
          ))}
        </fieldset>
      </div>

      <section
        aria-label={t('er.triage.suggestion')}
        className="space-y-2 rounded-lg border bg-muted/30 p-4"
        data-testid="esi-suggestion"
      >
        <p className="font-medium">
          {suggestion ? t('er.triage.suggested', { esi: suggestion.esi }) : t('er.triage.noSuggestion')}
        </p>
        {suggestion && suggestion.redFlags.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label={t('er.triage.redFlags')}>
            {suggestion.redFlags.map((f) => (
              <li
                key={f}
                className="flex items-center gap-1 rounded-md bg-red-600 px-2 py-1 text-sm font-medium text-white"
              >
                <AlertTriangle className="size-4" aria-hidden />
                {t(`er.redFlag.${f}`)}
              </li>
            ))}
          </ul>
        )}
      </section>

      <fieldset data-invalid={!!errors.esi}>
        <legend className="mb-2 text-sm font-medium">{t('er.triage.esiFinal')}</legend>
        <div className="flex flex-wrap gap-2">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={esi === n}
              aria-label={`ESI ${n}`}
              onClick={() => setEsi(n)}
              className={cn(
                'flex size-14 items-center justify-center rounded-lg border-2 text-xl font-bold',
                esiClass(n),
                esi === n ? 'ring-4 ring-foreground ring-offset-2' : 'opacity-70',
              )}
            >
              {n}
            </button>
          ))}
        </div>
        {errors.esi && <p className="mt-1 text-sm text-destructive">{errors.esi}</p>}
      </fieldset>

      {override && (
        <Field data-invalid={!!errors.overrideReason}>
          <FieldLabel htmlFor={`${id}-override`}>
            {t('er.triage.overrideReason', { suggested: suggestion?.esi, chosen: esi })}
          </FieldLabel>
          <Textarea
            id={`${id}-override`}
            rows={2}
            value={overrideReason}
            onChange={(e) => setOverrideReason(e.target.value)}
            aria-invalid={!!errors.overrideReason}
          />
          {errors.overrideReason && <FieldError>{errors.overrideReason}</FieldError>}
        </Field>
      )}

      <Field className="max-w-sm">
        <FieldLabel htmlFor={`${id}-bay`}>{t('er.triage.bay')}</FieldLabel>
        <NativeSelect
          id={`${id}-bay`}
          value={bayId}
          emptyLabel={t('er.triage.noBay')}
          options={freeBays.map((b) => [b.id, `${b.code} · ${t(`er.zone.${b.zone}`)}`])}
          onChange={(e) => setBayId(e.target.value)}
        />
      </Field>

      {error && (
        <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="h-12 px-6 text-base" disabled={busy}>
          {busy ? t('common.saving') : t('er.triage.save')}
        </Button>
        {esi !== null && esi <= 2 && (
          <ActivateCodeButton
            size="lg"
            defaultType="TRAUMA"
            visit={{
              id: visit.id,
              patientId: visit.patient.id,
              location: freeBays.find((b) => b.id === bayId)?.code ?? visit.bay?.code ?? 'ER',
            }}
          />
        )}
      </div>
    </form>
  );
}
