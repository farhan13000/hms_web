import { zodResolver } from '@hookform/resolvers/zod';
import { Pencil } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { useUpdatePatient } from '@/api/generated/patients/patients';
import type { Patient } from '@/api/generated/model';
import { problemOf } from '@/api/problem';
import { Can } from '@/auth/Can';
import { usePermission } from '@/auth/usePermission';
import { ReasonDialog } from '@/components/hms/ReasonDialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { applyApiError } from '@/lib/form-errors';
import { formatDate } from '@/lib/format';
import { PatientFormFields } from './PatientFormFields';
import {
  emptyPatientForm,
  patientFormSchema,
  patientToForm,
  SENSITIVE_FIELDS,
  toUpdateBody,
  type PatientFormValues,
} from './schemas';

const FORM_FIELDS = Object.fromEntries(Object.keys(emptyPatientForm()).map((k) => [k, true])) as Partial<
  Record<keyof PatientFormValues, true>
>;

/**
 * The Details tab: read view, and an edit form for users with patient.edit. Name, gender and date of birth are
 * locked (🔒) without patient.edit_sensitive; with it, changing them asks for a reason (audit). Only the fields
 * that changed are sent, with the version that was read (a stale one gets VERSION_CONFLICT).
 */
export function PatientDetails({
  patient,
  onSaved,
  onReload,
}: {
  patient: Patient;
  onSaved: (p: Patient) => void;
  onReload: () => void;
}) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle>{t('patients.profile.tabs.details')}</CardTitle>
        {!editing && (
          <Can permission="patient.edit">
            <Button variant="outline" className="min-h-11" onClick={() => setEditing(true)}>
              <Pencil aria-hidden />
              {t('patients.details.edit')}
            </Button>
          </Can>
        )}
      </CardHeader>
      <CardContent>
        {editing ? (
          <EditForm
            patient={patient}
            onCancel={() => setEditing(false)}
            onSaved={(p) => {
              setEditing(false);
              onSaved(p);
            }}
            onReload={() => {
              setEditing(false);
              onReload();
            }}
          />
        ) : (
          <ReadView patient={patient} />
        )}
      </CardContent>
    </Card>
  );
}

function ReadView({ patient: p }: { patient: Patient }) {
  const { t } = useTranslation();
  const rows: [string, string | null | undefined][] = [
    [
      t('patients.fields.dateOfBirth'),
      `${formatDate(`${p.dateOfBirth}T00:00:00+05:30`)}${p.dobEstimated ? ` (${t('patients.details.estimated')})` : ''}`,
    ],
    [t('patients.fields.gender'), t(`patients.gender.${p.gender}`)],
    [
      t('patients.fields.relativeName'),
      p.relativeName && `${p.relativeName} (${t(`patients.relative.${p.relativeType ?? 'GUARDIAN'}`)})`,
    ],
    [t('patients.fields.mobile'), p.mobile],
    [t('patients.fields.altMobile'), p.altMobile],
    [t('patients.fields.email'), p.email],
    [
      t('patients.details.address'),
      [p.addressLine, p.city, p.district, p.state, p.pincode].filter(Boolean).join(', '),
    ],
    [
      t('patients.fields.guardianName'),
      p.guardianName && `${p.guardianName} (${p.guardianRelation ?? ''}) ${p.guardianMobile ?? ''}`.trim(),
    ],
    [
      t('patients.form.emergency'),
      p.emergencyContactName &&
        `${p.emergencyContactName} (${p.emergencyContactRelation ?? ''}) ${p.emergencyContactMobile ?? ''}`.trim(),
    ],
    [t('patients.fields.category'), t(`patients.category.${p.category}`)],
    [t('patients.fields.defaultPayer'), t(`patients.payer.${p.defaultPayer}`)],
    [t('patients.fields.bloodGroup'), p.bloodGroup && t(`patients.blood.${p.bloodGroup}`)],
    [t('patients.fields.maritalStatus'), p.maritalStatus && t(`patients.marital.${p.maritalStatus}`)],
    [t('patients.details.registered'), formatDate(p.createdAt)],
  ];
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt className="text-sm text-muted-foreground">{label}</dt>
          <dd>{value || '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

function EditForm({
  patient,
  onCancel,
  onSaved,
  onReload,
}: {
  patient: Patient;
  onCancel: () => void;
  onSaved: (p: Patient) => void;
  onReload: () => void;
}) {
  const { t } = useTranslation();
  const canEditSensitive = usePermission('patient.edit_sensitive');
  const update = useUpdatePatient();
  const [before] = useState(() => patientToForm(patient));
  const [formError, setFormError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [pendingValues, setPendingValues] = useState<PatientFormValues | null>(null);
  const form = useForm<PatientFormValues>({
    resolver: zodResolver(patientFormSchema),
    defaultValues: before,
  });

  const send = async (values: PatientFormValues, reason?: string) => {
    const { body } = toUpdateBody(before, values, patient.version);
    setFormError(null);
    try {
      const saved = await update.mutateAsync({ id: patient.id, data: reason ? { ...body, reason } : body });
      setPendingValues(null);
      toast.success(t('patients.details.saved'));
      onSaved(saved);
    } catch (error) {
      setPendingValues(null);
      const code = problemOf(error)?.code;
      if (code === 'VERSION_CONFLICT') return setConflict(true);
      if (code === 'SENSITIVE_FIELD') return setFormError(t('patients.details.sensitiveDenied'));
      setFormError(applyApiError(form, error, { fields: FORM_FIELDS }));
    }
  };

  const onSubmit = form.handleSubmit((values) => {
    const { body, sensitive } = toUpdateBody(before, values, patient.version);
    if (Object.keys(body).length === 1) {
      toast.info(t('patients.details.nothingChanged'));
      return onCancel();
    }
    if (sensitive.length > 0) return setPendingValues(values); // ask for the reason first
    return send(values);
  });

  return (
    <>
      <form onSubmit={(e) => void onSubmit(e)} noValidate className="space-y-4">
        {conflict && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-amber-50 p-3 text-sm text-amber-900"
          >
            <span>{t('patients.details.conflict')}</span>
            <Button type="button" variant="outline" className="min-h-11" onClick={onReload}>
              {t('patients.details.reload')}
            </Button>
          </div>
        )}
        {formError && (
          <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
            {formError}
          </p>
        )}
        <PatientFormFields form={form} showAll locked={canEditSensitive ? [] : SENSITIVE_FIELDS} autoFocus />
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={onCancel}
            disabled={update.isPending}
          >
            {t('common.cancel')}
          </Button>
          <Button type="submit" className="min-h-11" disabled={update.isPending || conflict}>
            {update.isPending ? t('common.saving') : t('common.save')}
          </Button>
        </div>
      </form>
      <ReasonDialog
        open={pendingValues !== null}
        onOpenChange={(open) => !open && setPendingValues(null)}
        title={t('patients.details.reasonTitle')}
        description={t('patients.details.reasonDescription')}
        confirmLabel={t('common.save')}
        pending={update.isPending}
        onConfirm={(reason) => pendingValues && void send(pendingValues, reason)}
      />
    </>
  );
}
