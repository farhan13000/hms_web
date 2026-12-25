import { useQueryClient } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { useListIpdAdmissions } from '@/api/generated/ipd/ipd';
import type { DoctorOption, OtCreateCase } from '@/api/generated/model';
import { createOtCase, useListOtProcedures } from '@/api/generated/ot/ot';
import { problemOf } from '@/api/problem';
import { PageHeader } from '@/components/hms/PageHeader';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Textarea } from '@/components/ui/textarea';
import { DoctorPicker } from '@/features/opd/DoctorPicker';
import { useOpdDoctors } from '@/features/opd/useOpdDoctors';
import { NativeSelect } from '@/features/patients/fields';
import { cn } from '@/lib/utils';
import { OtTabs } from './OtTabs';
import { ANAESTHESIA_TYPES, invalidateOt, num, otErrorText, PRIORITIES, SIDES } from './utils';

/**
 * Surgery request (spec F5): an admitted patient, the procedure (side required for sided procedures), the surgeon
 * (who must hold the privilege: 403 NOT_PRIVILEGED), anaesthesia type, priority and minutes. It lands on the
 * waiting list; the OT coordinator books the slot.
 */
export function NewCasePage() {
  const { t } = useTranslation();
  const id = useId();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const admissions = useListIpdAdmissions({ status: 'ACTIVE', pageSize: 100 });
  const procedures = useListOtProcedures({});
  const { doctors } = useOpdDoctors('');
  const [find, setFind] = useState('');
  const [admissionId, setAdmissionId] = useState(params.get('admissionId') ?? '');
  const [procedureId, setProcedureId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [surgeon, setSurgeon] = useState<DoctorOption | null>(null);
  const [v, setV] = useState({
    side: '',
    anaesthesiaType: 'GA',
    anaesthetistId: '',
    priority: 'ELECTIVE',
    minutes: '',
    diagnosis: '',
    procedureDetail: '',
    assistant: '',
    requirements: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));
  const procedure = (procedures.data ?? []).find((p) => p.id === procedureId);
  const list = useMemo(() => {
    const q = find.trim().toLowerCase();
    return (admissions.data?.items ?? []).filter(
      (a) => !q || `${a.patient.fullName} ${a.patient.uhid} ${a.ipNo}`.toLowerCase().includes(q),
    );
  }, [admissions.data, find]);
  const admission = admissions.data?.items.find((a) => a.id === admissionId);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const need: Record<string, string> = {};
    if (!admissionId) need.admissionId = t('ot.request.errors.admission');
    if (!procedureId) need.procedureId = t('ot.request.errors.procedure');
    if (procedure?.sideRequired && (!v.side || v.side === 'NA')) need.side = t('ot.request.errors.side');
    if (!surgeon) need.surgeonId = t('ot.request.errors.surgeon');
    const minutes = num(v.minutes);
    if (v.minutes && (minutes === undefined || minutes < 5)) need.expectedMinutes = t('ot.request.errors.minutes');
    setErrors(need);
    if (Object.keys(need).length || !surgeon) return;
    const body: OtCreateCase = {
      admissionId,
      procedureId,
      side: (v.side || 'NA') as OtCreateCase['side'],
      surgeonId: surgeon.id,
      anaesthesiaType: v.anaesthesiaType as OtCreateCase['anaesthesiaType'],
      priority: v.priority as NonNullable<OtCreateCase['priority']>,
      ...(minutes !== undefined ? { expectedMinutes: Math.round(minutes) } : {}),
      ...(v.anaesthetistId ? { anaesthetistId: v.anaesthetistId } : {}),
      ...(v.diagnosis.trim() ? { diagnosis: v.diagnosis.trim() } : {}),
      ...(v.procedureDetail.trim() ? { procedureDetail: v.procedureDetail.trim() } : {}),
      ...(v.assistant.trim() ? { assistant: v.assistant.trim() } : {}),
      ...(v.requirements.trim() ? { requirements: v.requirements.trim() } : {}),
    };
    setBusy(true);
    setError(null);
    try {
      const created = await createOtCase(body);
      toast.success(t('ot.request.done', { no: created.caseNo }));
      void invalidateOt(queryClient);
      void navigate(`/ot/cases/${created.id}`);
    } catch (err) {
      const problem = problemOf(err);
      if (problem?.errors?.length) {
        setErrors(Object.fromEntries(problem.errors.map((x) => [x.path.replace('body.', ''), x.message])));
      }
      setError(otErrorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader title={t('ot.request.title')} description={t('ot.request.description')} />
      <OtTabs />
      <form onSubmit={(e) => void submit(e)} className="max-w-3xl space-y-5" noValidate aria-label={t('ot.request.title')}>
        <Field data-invalid={!!errors.admissionId}>
          <FieldLabel htmlFor={`${id}-find`}>{t('ot.request.patient')}</FieldLabel>
          {admission ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
              <span>
                <span className="font-semibold">{admission.patient.fullName}</span>{' '}
                <span className="font-mono text-sm">{admission.ipNo}</span>
                {admission.bed && <span className="text-sm text-muted-foreground"> · {admission.bed.code}</span>}
              </span>
              <Button type="button" variant="outline" className="min-h-11" onClick={() => setAdmissionId('')}>
                {t('ot.request.change')}
              </Button>
            </div>
          ) : (
            <>
              <InputGroup className="h-12">
                <InputGroupAddon>
                  <Search aria-hidden />
                </InputGroupAddon>
                <InputGroupInput
                  id={`${id}-find`}
                  autoFocus
                  autoComplete="off"
                  placeholder={t('ot.request.findHint')}
                  value={find}
                  onChange={(e) => setFind(e.target.value)}
                />
              </InputGroup>
              <ul className="max-h-60 divide-y overflow-y-auto rounded-md border" aria-label={t('ot.request.admissions')}>
                {list.slice(0, 30).map((a) => (
                  <li key={a.id}>
                    <button
                      type="button"
                      onClick={() => setAdmissionId(a.id)}
                      className="flex min-h-11 w-full flex-wrap items-baseline gap-x-3 px-3 py-2 text-left hover:bg-muted"
                    >
                      <span className="font-medium">{a.patient.fullName}</span>
                      <span className="font-mono text-sm">{a.ipNo}</span>
                      <span className="text-sm text-muted-foreground">{a.bed?.code ?? ''}</span>
                    </button>
                  </li>
                ))}
                {list.length === 0 && <li className="px-3 py-2 text-sm text-muted-foreground">{t('ot.request.noAdmissions')}</li>}
              </ul>
            </>
          )}
          {errors.admissionId && <FieldError>{errors.admissionId}</FieldError>}
        </Field>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field data-invalid={!!errors.procedureId}>
            <FieldLabel htmlFor={`${id}-proc`}>{t('ot.request.procedure')}</FieldLabel>
            <NativeSelect
              id={`${id}-proc`}
              value={procedureId}
              emptyLabel="—"
              aria-invalid={!!errors.procedureId}
              options={(procedures.data ?? []).filter((p) => p.isActive).map((p) => [p.id, `${p.code} · ${p.name}`])}
              onChange={(e) => {
                setProcedureId(e.target.value);
                const p = procedures.data?.find((x) => x.id === e.target.value);
                setV((x) => ({ ...x, minutes: p ? String(p.defaultMinutes) : x.minutes, side: p?.sideRequired ? '' : 'NA' }));
              }}
            />
            {errors.procedureId && <FieldError>{errors.procedureId}</FieldError>}
          </Field>
          <fieldset data-invalid={!!errors.side}>
            <legend className="mb-2 text-sm font-medium">{t('ot.request.side')}</legend>
            <div className="flex flex-wrap gap-2">
              {SIDES.filter((s) => !procedure?.sideRequired || s !== 'NA').map((s) => (
                <label
                  key={s}
                  className={cn(
                    'flex min-h-11 cursor-pointer items-center rounded-md border-2 px-3 font-medium',
                    v.side === s ? 'border-clinical bg-clinical/5' : 'border-input',
                  )}
                >
                  <input
                    type="radio"
                    name={`${id}-side`}
                    value={s}
                    checked={v.side === s}
                    onChange={set('side')}
                    className="sr-only"
                  />
                  {t(`ot.side.${s}`)}
                </label>
              ))}
            </div>
            {errors.side && <p className="mt-1 text-sm text-destructive">{errors.side}</p>}
          </fieldset>
        </div>
        <Field>
          <FieldLabel htmlFor={`${id}-detail`}>{t('ot.request.procedureDetail')}</FieldLabel>
          <Input id={`${id}-detail`} className="h-11" value={v.procedureDetail} onChange={set('procedureDetail')} />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-dx`}>{t('ot.request.diagnosis')}</FieldLabel>
          <Input id={`${id}-dx`} className="h-11" value={v.diagnosis} onChange={set('diagnosis')} />
        </Field>

        <div>
          <p className="mb-1 text-sm font-medium">{t('ot.request.surgeon')}</p>
          <DoctorPicker
            departmentId={departmentId}
            doctorId={surgeon?.id ?? ''}
            onDepartment={setDepartmentId}
            onDoctor={setSurgeon}
          />
          {errors.surgeonId && <p className="mt-1 text-sm text-destructive">{errors.surgeonId}</p>}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor={`${id}-assist`}>{t('ot.request.assistant')}</FieldLabel>
            <Input id={`${id}-assist`} className="h-11" value={v.assistant} onChange={set('assistant')} />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-ana`}>{t('ot.request.anaesthetist')}</FieldLabel>
            <NativeSelect
              id={`${id}-ana`}
              value={v.anaesthetistId}
              emptyLabel={t('ot.request.laterAnaesthetist')}
              options={doctors.map((d) => [d.id, d.name])}
              onChange={set('anaesthetistId')}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-atype`}>{t('ot.request.anaesthesiaType')}</FieldLabel>
            <NativeSelect
              id={`${id}-atype`}
              value={v.anaesthesiaType}
              options={ANAESTHESIA_TYPES.map((a) => [a, t(`ot.anaesthesia.${a}`)])}
              onChange={set('anaesthesiaType')}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-prio`}>{t('ot.request.priority')}</FieldLabel>
            <NativeSelect
              id={`${id}-prio`}
              value={v.priority}
              options={PRIORITIES.map((p) => [p, t(`ot.priority.${p}`)])}
              onChange={set('priority')}
            />
          </Field>
          <Field data-invalid={!!errors.expectedMinutes}>
            <FieldLabel htmlFor={`${id}-min`}>{t('ot.request.minutes')}</FieldLabel>
            <Input id={`${id}-min`} inputMode="numeric" className="h-11" value={v.minutes} onChange={set('minutes')} />
            {errors.expectedMinutes && <FieldError>{errors.expectedMinutes}</FieldError>}
          </Field>
        </div>
        <Field>
          <FieldLabel htmlFor={`${id}-req`}>{t('ot.request.requirements')}</FieldLabel>
          <Textarea id={`${id}-req`} rows={2} value={v.requirements} onChange={set('requirements')} placeholder={t('ot.request.requirementsHint')} />
        </Field>
        {error && (
          <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" className="h-12 px-6 text-base" disabled={busy}>
          {busy ? t('common.saving') : t('ot.request.save')}
        </Button>
      </form>
    </>
  );
}
