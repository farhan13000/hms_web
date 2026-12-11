import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarPlus, CheckCircle2, UserPlus, UserRound } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useForm, useWatch, type UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import {
  getGetPatientQueryKey,
  useCheckPatientDuplicates,
  useCreatePatient,
} from '@/api/generated/patients/patients';
import type { DuplicateCandidate, Patient, ProblemCandidatesItem } from '@/api/generated/model';
import { problemOf } from '@/api/problem';
import { Can } from '@/auth/Can';
import { PageHeader } from '@/components/hms/PageHeader';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { applyApiError } from '@/lib/form-errors';
import { cn } from '@/lib/utils';
import { ageSex, patientPath, relativeLine, scoreTone } from './display';
import { DuplicateDialog } from './DuplicateDialog';
import { PatientFormFields } from './PatientFormFields';
import { PrintPatientButton } from './PrintPatient';
import {
  ageOf,
  emptyPatientForm,
  GENDERS,
  normaliseMobile,
  NAME_PATTERN,
  patientFormSchema,
  prefillFromSearch,
  toCreateBody,
  type PatientFormValues,
} from './schemas';

/** API field paths the form shows on its own fields (VALIDATION_FAILED messages land there). */
const FORM_FIELDS = Object.fromEntries(Object.keys(emptyPatientForm()).map((k) => [k, true])) as Partial<
  Record<keyof PatientFormValues, true>
>;

/** /registration/new: register a patient (spec W2), then the success screen with the UHID (W4). */
export function RegisterPatientPage() {
  const [params] = useSearchParams();
  // A new key remounts the form: fresh values and a fresh Idempotency-Key for the next patient.
  const [round, setRound] = useState(0);
  const [created, setCreated] = useState<Patient | null>(null);

  if (created) {
    return (
      <RegistrationSuccess
        patient={created}
        onNext={() => {
          setCreated(null);
          setRound((r) => r + 1);
        }}
      />
    );
  }
  return (
    <RegisterForm
      key={round}
      prefill={round === 0 ? prefillFromSearch(params.get('q')) : {}}
      onCreated={setCreated}
    />
  );
}

function RegisterForm({
  prefill,
  onCreated,
}: {
  prefill: Partial<PatientFormValues>;
  onCreated: (p: Patient) => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const create = useCreatePatient();
  // One key per form opening (CLAUDE.md). The API keeps only successful replies, so after a 409 / 422 the same
  // key can be sent again with the corrected body or the duplicate override; a double click still saves once.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [formError, setFormError] = useState<string | null>(null);
  const [duplicates, setDuplicates] = useState<ProblemCandidatesItem[] | null>(null);

  const form = useForm<PatientFormValues>({
    resolver: zodResolver(patientFormSchema),
    defaultValues: emptyPatientForm(prefill),
  });
  const mode = useWatch({ control: form.control, name: 'mode' });

  const save = async (values: PatientFormValues, overrideReason?: string) => {
    setFormError(null);
    try {
      const patient = await create.mutateAsync({
        headers: { 'Idempotency-Key': idempotencyKey },
        data: {
          ...toCreateBody(values),
          ...(overrideReason ? { duplicateOverride: { reason: overrideReason } } : {}),
        },
      });
      queryClient.setQueryData(getGetPatientQueryKey(patient.id), patient);
      toast.success(t('patients.register.saved', { uhid: patient.uhid }));
      onCreated(patient);
    } catch (error) {
      const problem = problemOf(error);
      if (problem?.code === 'DUPLICATE_SUSPECTED' && problem.candidates?.length) {
        setDuplicates(problem.candidates);
        return;
      }
      setDuplicates(null);
      setFormError(applyApiError(form, error, { fields: FORM_FIELDS }));
    }
  };
  const onSubmit = form.handleSubmit((values) => save(values));

  // Esc leaves the form (dialogs handle their own Esc first).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !duplicates && !document.querySelector('[role="dialog"]'))
        void navigate('/registration');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [duplicates, navigate]);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title={t('patients.register.title')}
        description={t('patients.register.description')}
        actions={
          <div
            role="radiogroup"
            aria-label={t('patients.register.modeLabel')}
            className="inline-flex rounded-md border p-1"
          >
            {(['QUICK', 'FULL'] as const).map((m) => (
              <Button
                key={m}
                type="button"
                role="radio"
                aria-checked={mode === m}
                variant={mode === m ? 'default' : 'ghost'}
                className="min-h-10"
                onClick={() => form.setValue('mode', m)}
              >
                {t(`patients.register.mode.${m}`)}
              </Button>
            ))}
          </div>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
        <form
          onSubmit={(e) => void onSubmit(e)}
          noValidate
          className="space-y-4"
          aria-label={t('patients.register.title')}
        >
          {formError && (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {formError}
            </p>
          )}
          <PatientFormFields form={form} showAll={mode === 'FULL'} autoFocus />
          <div className="sticky bottom-0 flex flex-wrap justify-end gap-2 border-t bg-background py-3">
            <Button type="button" variant="outline" className="min-h-11" asChild>
              <Link to="/registration">{t('patients.register.cancel')}</Link>
            </Button>
            <Button type="submit" className="min-h-11" disabled={create.isPending}>
              {create.isPending ? t('common.saving') : t('patients.register.save')}
            </Button>
          </div>
        </form>
        <PossibleMatches form={form} />
      </div>

      {duplicates && (
        <DuplicateDialog
          candidates={duplicates}
          entered={form.getValues()}
          pending={create.isPending}
          onClose={() => setDuplicates(null)}
          onUseExisting={(id) => void navigate(patientPath(id))}
          onCreateAnyway={(reason) => void save(form.getValues(), reason)}
        />
      )}
    </div>
  );
}

/** Enough typed for a duplicate check: the same minimum the API needs. */
function checkable(v: PatientFormValues) {
  return (
    NAME_PATTERN.test(v.firstName.trim()) &&
    (GENDERS as readonly string[]).includes(v.gender) &&
    normaliseMobile(v.mobile) !== null &&
    ageOf(v) !== null
  );
}

/**
 * Spec W2 note 10: possible matches update while name, DOB and mobile are typed (600 ms after the last key).
 * Not blocking: a strong match is stopped by the API on save (DuplicateDialog).
 */
function PossibleMatches({ form }: { form: UseFormReturn<PatientFormValues> }) {
  const { t } = useTranslation();
  const check = useCheckPatientDuplicates();
  const { mutate } = check;
  const [matches, setMatches] = useState<DuplicateCandidate[]>([]);
  const values = useWatch({ control: form.control });
  const lastSent = useRef('');

  useEffect(() => {
    const v = { ...emptyPatientForm(), ...values } as PatientFormValues;
    if (!checkable(v)) return;
    const body = {
      firstName: v.firstName.trim(),
      middleName: v.middleName.trim() || null,
      lastName: v.lastName.trim() || null,
      gender: v.gender as 'M' | 'F' | 'OTHER',
      ...(v.dobSource === 'dob' ? { dateOfBirth: v.dateOfBirth } : { ageYears: Number(v.ageYears) }),
      relativeName: v.relativeName.trim() || null,
      mobile: normaliseMobile(v.mobile)!,
      pincode: /^\d{6}$/.test(v.pincode.trim()) ? v.pincode.trim() : null,
    };
    const signature = JSON.stringify(body);
    if (signature === lastSent.current) return;
    const timer = setTimeout(() => {
      lastSent.current = signature;
      mutate({ data: body }, { onSuccess: (res) => setMatches(res.candidates) });
    }, 600);
    return () => clearTimeout(timer);
  }, [values, mutate]);

  return (
    <aside aria-label={t('patients.matches.title')} className="space-y-3 lg:sticky lg:top-20 lg:self-start">
      <h2 className="text-sm font-semibold text-muted-foreground">{t('patients.matches.title')}</h2>
      {matches.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('patients.matches.none')}</p>
      ) : (
        <ul className="space-y-2">
          {matches.map((m) => (
            <li
              key={m.patient.id}
              className={cn('rounded-md border p-3 text-sm', m.score >= 85 && 'border-red-300')}
            >
              <div className="flex items-start justify-between gap-2">
                <Link
                  to={patientPath(m.patient.id)}
                  className="font-medium underline-offset-2 hover:underline"
                >
                  {m.patient.fullName}
                </Link>
                <StatusBadge tone={scoreTone(m.score)}>{m.score}%</StatusBadge>
              </div>
              <p className="font-mono text-xs">{m.patient.uhid}</p>
              <p className="text-muted-foreground">
                {ageSex(t, m.patient)} · {m.patient.mobileMasked}
              </p>
              {relativeLine(t, m.patient) && (
                <p className="text-muted-foreground">{relativeLine(t, m.patient)}</p>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">{t('patients.matches.hint')}</p>
    </aside>
  );
}

/** Spec W4: the UHID large, print buttons and the next task. */
function RegistrationSuccess({ patient, onNext }: { patient: Patient; onNext: () => void }) {
  const { t } = useTranslation();
  const newRef = useRef<HTMLButtonElement>(null);
  useEffect(() => newRef.current?.focus(), []);
  return (
    <div className="mx-auto max-w-2xl space-y-6 py-6 text-center">
      <CheckCircle2 className="mx-auto size-12 text-emerald-600" aria-hidden />
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">{t('patients.success.title')}</h1>
        <p className="text-muted-foreground">
          {patient.fullName} · {ageSex(t, patient)}
        </p>
      </div>
      <div className="rounded-lg border bg-muted/30 p-6">
        <p className="text-sm text-muted-foreground">{t('patients.fields.uhid')}</p>
        <p className="font-mono text-4xl font-bold tracking-tight" data-testid="new-uhid">
          {patient.uhid}
        </p>
        {!patient.profileComplete && (
          <p className="mt-2 text-sm text-muted-foreground">{t('patients.success.incomplete')}</p>
        )}
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <PrintPatientButton patient={patient} layout="card" variant="default" />
        <PrintPatientButton patient={patient} layout="wristband" />
        <PrintPatientButton patient={patient} layout="a5" />
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <Button variant="outline" className="min-h-11" asChild>
          <Link to={patientPath(patient.id)}>
            <UserRound aria-hidden />
            {t('patients.success.openProfile')}
          </Link>
        </Button>
        <Can permission="opd.register">
          <Button variant="outline" className="min-h-11" asChild>
            <Link to={`/opd?patientId=${patient.id}`}>
              <CalendarPlus aria-hidden />
              {t('patients.success.bookOpd')}
            </Link>
          </Button>
        </Can>
        <Button ref={newRef} variant="outline" className="min-h-11" onClick={onNext}>
          <UserPlus aria-hidden />
          {t('patients.success.next')}
        </Button>
      </div>
    </div>
  );
}
