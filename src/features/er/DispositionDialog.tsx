import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { disposeErVisit } from '@/api/generated/er/er';
import type { DoctorOption, ErDispositionInput, ErVisit } from '@/api/generated/model';
import { problemOf } from '@/api/problem';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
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
import { Textarea } from '@/components/ui/textarea';
import { DoctorPicker } from '@/features/opd/DoctorPicker';
import { NativeSelect } from '@/features/patients/fields';
import {
  BED_CATEGORIES,
  DISPOSITIONS,
  dispositionProblems,
  erErrorText,
  invalidateEr,
  nowLocal,
  type DispositionType,
  type DispositionValues,
} from './utils';

const EMPTY: DispositionValues = {
  summary: '',
  advice: '',
  referredTo: '',
  reason: '',
  transport: '',
  signedBy: '',
  relationship: '',
  witnessName: '',
  note: '',
  diedAt: '',
  cause: '',
  clinicalNote: '',
  provisionalDiagnosis: '',
  bedCategory: 'GENERAL',
};

/**
 * The ER disposition (spec F4): admit (a bed request to IPD; the visit waits as "boarding" until IPD admits),
 * discharge, refer, LAMA / DAMA (risk explained, signed by whom, relationship, witness), absconded, left without
 * being seen, died, brought dead. Warnings from the API (MLC record missing, inform the police) are shown after.
 */
export function DispositionDialog({ visit, onClose }: { visit: ErVisit; onClose: () => void }) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const [type, setType] = useState<DispositionType>(visit.status === 'ARRIVED' ? 'LWBS' : 'ADMIT');
  const [v, setV] = useState<DispositionValues>(EMPTY);
  const [departmentId, setDepartmentId] = useState('');
  const [doctor, setDoctor] = useState<DoctorOption | null>(null);
  const [riskExplained, setRiskExplained] = useState(false);
  const [policeInformed, setPoliceInformed] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof DispositionValues) => (e: { target: { value: string } }) =>
    setV((x) => ({ ...x, [k]: e.target.value }));
  const opt = (s: string) => (s.trim() ? s.trim() : undefined);

  const body = (): ErDispositionInput => {
    switch (type) {
      case 'ADMIT':
        return {
          type,
          doctorId: doctor?.id ?? '',
          bedCategory: v.bedCategory as (typeof BED_CATEGORIES)[number],
          ...(opt(v.clinicalNote) ? { clinicalNote: opt(v.clinicalNote) } : {}),
          ...(opt(v.provisionalDiagnosis) ? { provisionalDiagnosis: opt(v.provisionalDiagnosis) } : {}),
        };
      case 'DISCHARGE':
        return { type, summary: v.summary.trim(), advice: opt(v.advice) ?? null };
      case 'REFER':
        return {
          type,
          referredTo: v.referredTo.trim(),
          reason: v.reason.trim(),
          transport: opt(v.transport) ?? null,
        };
      case 'LAMA':
      case 'DAMA':
        return {
          type,
          riskExplained: true,
          signedBy: v.signedBy.trim(),
          relationship: v.relationship.trim(),
          witnessName: v.witnessName.trim(),
          note: opt(v.note) ?? null,
        };
      case 'ABSCONDED':
        return { type, note: v.note.trim(), policeInformed };
      case 'LWBS':
      case 'BROUGHT_DEAD':
        return { type, note: opt(v.note) ?? null };
      case 'DIED':
        return {
          type,
          ...(v.diedAt ? { diedAt: new Date(v.diedAt).toISOString() } : {}),
          cause: opt(v.cause) ?? null,
        };
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const need = dispositionProblems(type, v, { doctorId: doctor?.id ?? '', riskExplained });
    setErrors(Object.fromEntries(Object.keys(need).map((k) => [k, t(`er.dispose.errors.${k}`)])));
    if (Object.keys(need).length) return;
    setBusy(true);
    setError(null);
    try {
      const result = await disposeErVisit(visit.id, body());
      toast.success(t('er.dispose.done', { type: t(`er.disposition.${type}`) }));
      for (const w of result.warnings) toast.warning(t(`er.warnings.${w}`, { defaultValue: w }));
      await invalidateEr(queryClient);
      onClose();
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

  const text = (key: keyof DispositionValues, label: string, multiline = false, inputType = 'text') => (
    <Field data-invalid={!!errors[key]}>
      <FieldLabel htmlFor={`${id}-${key}`}>{label}</FieldLabel>
      {multiline ? (
        <Textarea
          id={`${id}-${key}`}
          rows={2}
          value={v[key]}
          onChange={set(key)}
          aria-invalid={!!errors[key]}
        />
      ) : (
        <Input
          id={`${id}-${key}`}
          type={inputType}
          className="h-11"
          value={v[key]}
          onChange={set(key)}
          aria-invalid={!!errors[key]}
        />
      )}
      {errors[key] && <FieldError>{errors[key]}</FieldError>}
    </Field>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <form onSubmit={(e) => void submit(e)} className="space-y-4" noValidate>
          <DialogHeader>
            <DialogTitle>{t('er.dispose.title', { name: visit.patient.fullName })}</DialogTitle>
            <DialogDescription>{t('er.dispose.text')}</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor={`${id}-type`}>{t('er.dispose.type')}</FieldLabel>
            <NativeSelect
              id={`${id}-type`}
              value={type}
              onChange={(e) => {
                setType(e.target.value as DispositionType);
                setErrors({});
                if (e.target.value === 'DIED') setV((x) => ({ ...x, diedAt: x.diedAt || nowLocal() }));
              }}
              options={DISPOSITIONS.map((d) => [d, t(`er.disposition.${d}`)])}
            />
          </Field>

          {type === 'ADMIT' && (
            <>
              <DoctorPicker
                departmentId={departmentId}
                doctorId={doctor?.id ?? ''}
                onDepartment={setDepartmentId}
                onDoctor={setDoctor}
              />
              {errors.doctor && <p className="text-sm text-destructive">{errors.doctor}</p>}
              <Field>
                <FieldLabel htmlFor={`${id}-cat`}>{t('er.dispose.bedCategory')}</FieldLabel>
                <NativeSelect
                  id={`${id}-cat`}
                  value={v.bedCategory}
                  options={BED_CATEGORIES.map((c) => [c, t(`ipd.category.${c}`)])}
                  onChange={set('bedCategory')}
                />
              </Field>
              {text('provisionalDiagnosis', t('er.dispose.diagnosis'))}
              {text('clinicalNote', t('er.dispose.clinicalNote'), true)}
            </>
          )}
          {type === 'DISCHARGE' && (
            <>
              {text('summary', t('er.dispose.summary'), true)}
              {text('advice', t('er.dispose.advice'), true)}
            </>
          )}
          {type === 'REFER' && (
            <>
              {text('referredTo', t('er.dispose.referredTo'))}
              {text('reason', t('er.dispose.reason'), true)}
              {text('transport', t('er.dispose.transport'))}
            </>
          )}
          {(type === 'LAMA' || type === 'DAMA') && (
            <>
              <label className="flex min-h-11 items-start gap-2" data-invalid={!!errors.riskExplained}>
                <Checkbox
                  checked={riskExplained}
                  onCheckedChange={(c) => setRiskExplained(c === true)}
                  aria-invalid={!!errors.riskExplained}
                  className="mt-1"
                />
                <span>{t('er.dispose.riskExplained')}</span>
              </label>
              {errors.riskExplained && <p className="text-sm text-destructive">{errors.riskExplained}</p>}
              <div className="grid gap-3 sm:grid-cols-2">
                {text('signedBy', t('er.dispose.signedBy'))}
                {text('relationship', t('er.dispose.relationship'))}
                {text('witnessName', t('er.dispose.witnessName'))}
              </div>
              {text('note', t('er.dispose.note'), true)}
            </>
          )}
          {type === 'ABSCONDED' && (
            <>
              {text('note', t('er.dispose.lastSeen'), true)}
              <label className="flex min-h-11 items-center gap-2">
                <Checkbox checked={policeInformed} onCheckedChange={(c) => setPoliceInformed(c === true)} />
                {t('er.dispose.policeInformed')}
              </label>
            </>
          )}
          {(type === 'LWBS' || type === 'BROUGHT_DEAD') && text('note', t('er.dispose.note'), true)}
          {type === 'DIED' && (
            <>
              {text('diedAt', t('er.dispose.diedAt'), false, 'datetime-local')}
              {text('cause', t('er.dispose.cause'), true)}
            </>
          )}

          {error && (
            <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" className="min-h-11" onClick={onClose} disabled={busy}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="min-h-11" disabled={busy}>
              {busy ? t('common.saving') : t('er.dispose.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
