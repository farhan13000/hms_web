import { useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { createIpdAdmissionRequest } from '@/api/generated/ipd/ipd';
import { useGetPatient } from '@/api/generated/patients/patients';
import type { DoctorOption, IpdAdmissionRequest, IpdCreateAdmissionRequest } from '@/api/generated/model';
import { RupeeInput } from '@/components/hms/RupeeInput';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { DoctorPicker } from '@/features/opd/DoctorPicker';
import { PatientPicker } from '@/features/opd/PatientPicker';
import { ageSex } from '@/features/patients/display';
import { NativeSelect } from '@/features/patients/fields';
import { parseRupees } from '@/lib/rupees';
import { BED_CATEGORIES, invalidateIpd, ipdErrorText, NEEDS, PRIORITIES } from './utils';

const SOURCES = ['OPD', 'ER', 'DIRECT', 'DAYCARE', 'OT', 'TRANSFER_IN'] as const;

/**
 * W2 admission request: patient, admitting doctor (the department follows), bed category and needs (hard filters
 * for the bed suggestion), priority (emergency goes to the top), planned time, estimate and the deposit to ask
 * for (collected in billing from A14), one or two clinical lines.
 */
export function RequestForm({
  onCreated,
  onCancel,
}: {
  onCreated: (request: IpdAdmissionRequest) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const [patientId, setPatientId] = useState<string | null>(null);
  const [departmentId, setDepartmentId] = useState('');
  const [doctor, setDoctor] = useState<DoctorOption | null>(null);
  const [source, setSource] = useState<(typeof SOURCES)[number]>('OPD');
  const [category, setCategory] = useState<(typeof BED_CATEGORIES)[number]>('GENERAL');
  const [priority, setPriority] = useState<(typeof PRIORITIES)[number]>('URGENT');
  const [needs, setNeeds] = useState<string[]>([]);
  const [plannedAt, setPlannedAt] = useState('');
  const [stay, setStay] = useState('');
  const [estimate, setEstimate] = useState('');
  const [deposit, setDeposit] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const patient = useGetPatient(patientId ?? '', { query: { enabled: !!patientId } });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (!patientId) next.patient = t('ipd.request.errors.patient');
    if (!doctor) next.doctor = t('ipd.request.errors.doctor');
    const est = estimate.trim() ? parseRupees(estimate) : undefined;
    const dep = deposit.trim() ? parseRupees(deposit) : undefined;
    if (est === null) next.estimate = t('masters.errors.rupees');
    if (dep === null) next.deposit = t('masters.errors.rupees');
    const days = stay.trim() ? Number(stay) : undefined;
    if (days !== undefined && (!Number.isInteger(days) || days < 1 || days > 365)) {
      next.stay = t('ipd.request.errors.stay');
    }
    setErrors(next);
    if (Object.keys(next).length) return;
    const body: IpdCreateAdmissionRequest = {
      patientId: patientId!,
      source,
      doctorId: doctor!.id,
      bedCategory: category,
      needs: needs as IpdCreateAdmissionRequest['needs'],
      priority,
      clinicalNote: note.trim(),
      ...(plannedAt ? { plannedAt: new Date(plannedAt).toISOString() } : {}),
      ...(days !== undefined ? { expectedStayDays: days } : {}),
      ...(est != null ? { estimate: est } : {}),
      ...(dep != null ? { deposit: dep } : {}),
    };
    setSaving(true);
    setFormError(null);
    try {
      const created = await createIpdAdmissionRequest(body);
      await invalidateIpd(queryClient);
      onCreated(created);
    } catch (error) {
      setFormError(ipdErrorText(t, error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-4" aria-label={t('ipd.request.title')} noValidate>
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">{t('ipd.request.title')}</h2>
        <Button type="button" variant="ghost" size="icon-lg" aria-label={t('common.cancel')} onClick={onCancel}>
          <X aria-hidden />
        </Button>
      </div>
      {patientId && patient.data ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3" data-testid="request-patient">
          <div>
            <p className="font-semibold">{patient.data.fullName}</p>
            <p className="text-sm text-muted-foreground">
              <span className="font-mono">{patient.data.uhid}</span> · {ageSex(t, patient.data)}
              {patient.data.isMlc && <span className="ml-2 font-semibold text-red-700">MLC</span>}
            </p>
          </div>
          <Button type="button" variant="outline" className="min-h-11" onClick={() => setPatientId(null)}>
            {t('ipd.request.changePatient')}
          </Button>
        </div>
      ) : (
        <Field data-invalid={!!errors.patient}>
          <PatientPicker onPick={setPatientId} />
          {errors.patient && <FieldError>{errors.patient}</FieldError>}
        </Field>
      )}

      <DoctorPicker
        departmentId={departmentId}
        doctorId={doctor?.id ?? ''}
        onDepartment={setDepartmentId}
        onDoctor={setDoctor}
      />
      {errors.doctor && <p className="text-sm text-destructive">{errors.doctor}</p>}

      <div className="grid gap-3 sm:grid-cols-3">
        <Field>
          <FieldLabel htmlFor={`${id}-source`}>{t('ipd.request.source')}</FieldLabel>
          <NativeSelect
            id={`${id}-source`}
            value={source}
            onChange={(e) => setSource(e.target.value as typeof source)}
            options={SOURCES.map((s) => [s, t(`ipd.source.${s}`)])}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-category`}>{t('ipd.request.category')}</FieldLabel>
          <NativeSelect
            id={`${id}-category`}
            value={category}
            onChange={(e) => setCategory(e.target.value as typeof category)}
            options={BED_CATEGORIES.map((c) => [c, t(`ipd.category.${c}`)])}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-priority`}>{t('ipd.request.priority')}</FieldLabel>
          <NativeSelect
            id={`${id}-priority`}
            value={priority}
            onChange={(e) => setPriority(e.target.value as typeof priority)}
            options={PRIORITIES.map((p) => [p, t(`ipd.priority.${p}`)])}
          />
        </Field>
      </div>

      <fieldset>
        <legend className="pb-1 text-sm font-medium">{t('ipd.request.needs')}</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {NEEDS.map((n) => (
            <label key={n} className="flex min-h-11 items-center gap-2 text-sm">
              <Checkbox
                checked={needs.includes(n)}
                onCheckedChange={(on) => setNeeds((v) => (on ? [...v, n] : v.filter((x) => x !== n)))}
              />
              {t(`ipd.need.${n}`)}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field>
          <FieldLabel htmlFor={`${id}-planned`}>{t('ipd.request.plannedAt')}</FieldLabel>
          <Input
            id={`${id}-planned`}
            type="datetime-local"
            className="h-11"
            value={plannedAt}
            onChange={(e) => setPlannedAt(e.target.value)}
          />
        </Field>
        <Field data-invalid={!!errors.stay}>
          <FieldLabel htmlFor={`${id}-stay`}>{t('ipd.request.stay')}</FieldLabel>
          <Input
            id={`${id}-stay`}
            inputMode="numeric"
            className="h-11"
            value={stay}
            aria-invalid={!!errors.stay}
            onChange={(e) => setStay(e.target.value)}
          />
          {errors.stay && <FieldError>{errors.stay}</FieldError>}
        </Field>
        <Field data-invalid={!!errors.estimate}>
          <FieldLabel htmlFor={`${id}-estimate`}>{t('ipd.request.estimate')}</FieldLabel>
          <RupeeInput id={`${id}-estimate`} value={estimate} onChange={(e) => setEstimate(e.target.value)} />
          {errors.estimate && <FieldError>{errors.estimate}</FieldError>}
        </Field>
        <Field data-invalid={!!errors.deposit}>
          <FieldLabel htmlFor={`${id}-deposit`}>{t('ipd.request.deposit')}</FieldLabel>
          <RupeeInput id={`${id}-deposit`} value={deposit} onChange={(e) => setDeposit(e.target.value)} />
          {errors.deposit && <FieldError>{errors.deposit}</FieldError>}
        </Field>
      </div>
      <p className="text-sm text-muted-foreground">{t('ipd.request.depositHint')}</p>

      <Field>
        <FieldLabel htmlFor={`${id}-note`}>{t('ipd.request.note')}</FieldLabel>
        <Textarea id={`${id}-note`} rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>

      {formError && (
        <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          {formError}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" className="min-h-11" disabled={saving}>
          {t('ipd.request.submit')}
        </Button>
        <Button type="button" variant="outline" className="min-h-11" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  );
}
