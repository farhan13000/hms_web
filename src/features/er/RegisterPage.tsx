import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { createErVisit, useListErPreAlerts } from '@/api/generated/er/er';
import { useGetPatient } from '@/api/generated/patients/patients';
import type { ErCreateVisit, ErCreateVisitArrivalMode, ErCreateVisitPatient } from '@/api/generated/model';
import { problemOf } from '@/api/problem';
import { PageHeader } from '@/components/hms/PageHeader';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { PatientPicker } from '@/features/opd/PatientPicker';
import { NativeSelect } from '@/features/patients/fields';
import { cn } from '@/lib/utils';
import { ErTabs } from './ErTabs';
import { ARRIVAL_MODES, COMPLAINT_PICKS, erErrorText, GENDERS, invalidateEr, num } from './utils';

type Kind = 'UNKNOWN' | 'NEW' | 'EXISTING';
const KINDS: Kind[] = ['UNKNOWN', 'NEW', 'EXISTING'];

/**
 * W1 ER registration: three ways in (spec note 1), the fastest first. Unknown needs only gender and an approximate
 * age (the system names the patient "Unknown Male 4"); new needs name, gender, age and mobile; registered = scan or
 * search. Then arrival mode, complaint and the MLC tick; save goes straight to triage. Registration never holds up
 * treatment, so nothing else is asked here.
 */
export function RegisterPage() {
  const { t } = useTranslation();
  const id = useId();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const preAlerts = useListErPreAlerts();
  const [kind, setKind] = useState<Kind>('UNKNOWN');
  const [patientId, setPatientId] = useState('');
  const picked = useGetPatient(patientId, { query: { enabled: !!patientId } });
  const [v, setV] = useState({
    firstName: '',
    lastName: '',
    gender: '',
    age: '',
    mobile: '',
    arrivalMode: 'WALK_IN' as ErCreateVisitArrivalMode,
    broughtBy: '',
    complaint: '',
    preAlertId: '',
  });
  const [mlc, setMlc] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) =>
    setV((x) => ({ ...x, [k]: e.target.value }));
  const openAlerts = (preAlerts.data ?? []).filter((a) => a.status === 'EXPECTED');

  const patientBody = (need: Record<string, string>): ErCreateVisitPatient | null => {
    const age = num(v.age);
    const gender = v.gender as (typeof GENDERS)[number] | '';
    if (kind === 'EXISTING') {
      if (!patientId) need.patient = t('er.register.errors.patient');
      return patientId ? { kind: 'EXISTING', patientId } : null;
    }
    if (!gender) need.gender = t('er.register.errors.gender');
    if (age === undefined || age < 0 || age > 120) need.age = t('er.register.errors.age');
    if (kind === 'UNKNOWN') {
      return gender && age !== undefined
        ? { kind: 'UNKNOWN', gender, approxAgeYears: Math.round(age) }
        : null;
    }
    if (v.firstName.trim().length < 1) need.firstName = t('er.register.errors.firstName');
    if (!/^[6-9]\d{9}$/.test(v.mobile.trim())) need.mobile = t('er.register.errors.mobile');
    return gender && age !== undefined
      ? {
          kind: 'NEW',
          firstName: v.firstName.trim(),
          ...(v.lastName.trim() ? { lastName: v.lastName.trim() } : {}),
          gender,
          ageYears: Math.round(age),
          mobile: v.mobile.trim(),
        }
      : null;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const need: Record<string, string> = {};
    const patient = patientBody(need);
    setErrors(need);
    if (Object.keys(need).length || !patient) return;
    const body: ErCreateVisit = {
      patient,
      arrivalMode: v.arrivalMode,
      ...(v.broughtBy.trim() ? { broughtBy: v.broughtBy.trim() } : {}),
      ...(v.complaint.trim() ? { complaint: v.complaint.trim() } : {}),
      ...(v.preAlertId ? { preAlertId: v.preAlertId } : {}),
      mlc,
    };
    setBusy(true);
    setError(null);
    try {
      const visit = await createErVisit(body);
      toast.success(t('er.register.done', { name: visit.patient.fullName, no: visit.visitNo }));
      void invalidateEr(queryClient);
      void navigate(`/er/visits/${visit.id}?triage=1`);
    } catch (err) {
      const problem = problemOf(err);
      if (problem?.errors?.length) {
        setErrors(
          Object.fromEntries(
            problem.errors.map((x) => [
              x.path.replace(/^body\.(patient\.)?/, '').replace('approxAgeYears', 'age'),
              x.message,
            ]),
          ),
        );
      }
      setError(erErrorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  const text = (
    key: 'firstName' | 'lastName' | 'age' | 'mobile' | 'broughtBy',
    label: string,
    extra = {},
  ) => (
    <Field data-invalid={!!errors[key]}>
      <FieldLabel htmlFor={`${id}-${key}`}>{label}</FieldLabel>
      <Input
        id={`${id}-${key}`}
        className="h-11"
        value={v[key]}
        onChange={set(key)}
        aria-invalid={!!errors[key]}
        {...extra}
      />
      {errors[key] && <FieldError>{errors[key]}</FieldError>}
    </Field>
  );

  return (
    <>
      <PageHeader title={t('er.register.title')} description={t('er.register.description')} />
      <ErTabs />
      <form onSubmit={(e) => void submit(e)} className="max-w-3xl space-y-5" noValidate>
        <fieldset>
          <legend className="mb-2 text-sm font-medium">{t('er.register.kind')}</legend>
          <div className="grid grid-cols-3 gap-2">
            {KINDS.map((k) => (
              <label
                key={k}
                className={cn(
                  'flex min-h-14 cursor-pointer flex-col items-center justify-center rounded-lg border-2 px-2 text-center',
                  kind === k ? 'border-clinical bg-clinical/5 font-semibold' : 'border-input',
                )}
              >
                <input
                  type="radio"
                  name={`${id}-kind`}
                  value={k}
                  checked={kind === k}
                  onChange={() => {
                    setKind(k);
                    setErrors({});
                  }}
                  className="sr-only"
                />
                {t(`er.register.kinds.${k}`)}
                <span className="text-xs font-normal text-muted-foreground">
                  {t(`er.register.kindHint.${k}`)}
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {kind === 'EXISTING' ? (
          <Field data-invalid={!!errors.patient}>
            {picked.data ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
                <span>
                  <span className="font-semibold">{picked.data.fullName}</span>{' '}
                  <span className="font-mono text-sm">{picked.data.uhid}</span>
                </span>
                <Button type="button" variant="outline" className="min-h-11" onClick={() => setPatientId('')}>
                  {t('er.register.change')}
                </Button>
              </div>
            ) : (
              <PatientPicker onPick={setPatientId} />
            )}
            {errors.patient && <FieldError>{errors.patient}</FieldError>}
          </Field>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {kind === 'NEW' && text('firstName', t('er.register.firstName'), { autoFocus: true })}
            {kind === 'NEW' && text('lastName', t('er.register.lastName'))}
            <Field data-invalid={!!errors.gender}>
              <FieldLabel htmlFor={`${id}-gender`}>{t('er.register.gender')}</FieldLabel>
              <NativeSelect
                id={`${id}-gender`}
                value={v.gender}
                emptyLabel="—"
                autoFocus={kind === 'UNKNOWN'}
                aria-invalid={!!errors.gender}
                options={GENDERS.map((g) => [g, t(`patients.gender.${g}`)])}
                onChange={set('gender')}
              />
              {errors.gender && <FieldError>{errors.gender}</FieldError>}
            </Field>
            {text('age', kind === 'UNKNOWN' ? t('er.register.approxAge') : t('er.register.age'), {
              inputMode: 'numeric',
            })}
            {kind === 'NEW' && text('mobile', t('er.register.mobile'), { inputMode: 'tel', maxLength: 10 })}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor={`${id}-arrival`}>{t('er.register.arrivalMode')}</FieldLabel>
            <NativeSelect
              id={`${id}-arrival`}
              value={v.arrivalMode}
              options={ARRIVAL_MODES.map((m) => [m, t(`er.arrival.${m}`)])}
              onChange={set('arrivalMode')}
            />
          </Field>
          {text('broughtBy', t('er.register.broughtBy'))}
          {openAlerts.length > 0 && (
            <Field className="sm:col-span-2">
              <FieldLabel htmlFor={`${id}-alert`}>{t('er.register.preAlert')}</FieldLabel>
              <NativeSelect
                id={`${id}-alert`}
                value={v.preAlertId}
                emptyLabel={t('er.register.noPreAlert')}
                options={openAlerts.map((a) => [
                  a.id,
                  `${t(`er.arrival.${a.source}`)}${a.unitNo ? ` ${a.unitNo}` : ''} · ${a.complaint}`,
                ])}
                onChange={set('preAlertId')}
              />
            </Field>
          )}
        </div>

        <Field>
          <FieldLabel htmlFor={`${id}-complaint`}>{t('er.register.complaint')}</FieldLabel>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('er.triage.picks')}>
            {COMPLAINT_PICKS.map((p) => (
              <Button
                key={p}
                type="button"
                variant="outline"
                size="sm"
                className="min-h-9"
                onClick={() =>
                  setV((x) => ({
                    ...x,
                    complaint: x.complaint.trim()
                      ? `${x.complaint.trim()} · ${t(`er.complaints.${p}`)}`
                      : t(`er.complaints.${p}`),
                  }))
                }
              >
                {t(`er.complaints.${p}`)}
              </Button>
            ))}
          </div>
          <Input id={`${id}-complaint`} className="h-11" value={v.complaint} onChange={set('complaint')} />
        </Field>

        <label className="flex min-h-11 items-center gap-2">
          <Checkbox checked={mlc} onCheckedChange={(c) => setMlc(c === true)} />
          {t('er.register.mlc')}
        </label>

        {error && (
          <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" className="h-12 px-6 text-base" disabled={busy}>
          {busy ? t('common.saving') : t('er.register.save')}
        </Button>
      </form>
    </>
  );
}
