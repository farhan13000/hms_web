import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { useAddPatientAlert, useDeactivatePatientAlert } from '@/api/generated/patients/patients';
import type { CreatePatientAlertRequestSeverity, Patient, PatientAlert } from '@/api/generated/model';
import { isNetworkError, problemOf } from '@/api/problem';
import { usePermission } from '@/auth/usePermission';
import { ConfirmDialog } from '@/components/hms/ConfirmDialog';
import { StatusBadge } from '@/components/hms/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { NativeSelect, PatientField } from './fields';

const SEVERITIES = ['HIGH', 'MEDIUM', 'LOW'] as const;
const tone = { HIGH: 'danger', MEDIUM: 'warning', LOW: 'info' } as const;

/** Alerts shown on the banner (allergy, behaviour, ...): add with patient.edit; deactivate hides but keeps them. */
export function PatientAlerts({ patient, onChanged }: { patient: Patient; onChanged: () => void }) {
  const { t } = useTranslation();
  const canEdit = usePermission('patient.edit');
  const add = useAddPatientAlert();
  const deactivate = useDeactivatePatientAlert();
  const [text, setText] = useState('');
  const [severity, setSeverity] = useState<CreatePatientAlertRequestSeverity>('MEDIUM');
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<PatientAlert | null>(null);

  const failed = (e: unknown) =>
    isNetworkError(e) ? t('errors.network') : (problemOf(e)?.detail ?? t('errors.generic'));

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('patients.alerts.title')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {patient.alerts.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('patients.alerts.none')}</p>
        ) : (
          <ul className="space-y-2">
            {patient.alerts.map((a) => (
              <li key={a.id} className="flex items-start justify-between gap-2 rounded-md border p-2">
                <div className="space-y-1">
                  <StatusBadge tone={tone[a.severity]}>
                    {t(`patients.alerts.severity.${a.severity}`)}
                  </StatusBadge>
                  <p className="text-sm">{a.text}</p>
                </div>
                {canEdit && (
                  <Button variant="ghost" className="min-h-11" onClick={() => setConfirm(a)}>
                    {t('patients.alerts.deactivate')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {canEdit && (
          <form
            noValidate
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (text.trim().length < 2) return setError(t('patients.alerts.textRequired'));
              setError(null);
              add.mutate(
                { id: patient.id, data: { text: text.trim(), severity } },
                {
                  onSuccess: () => {
                    setText('');
                    toast.success(t('patients.alerts.added'));
                    onChanged();
                  },
                  onError: (err) => setError(failed(err)),
                },
              );
            }}
          >
            <PatientField
              id="alert-text"
              label={t('patients.alerts.text')}
              error={error ? { type: 'manual', message: error } : undefined}
            >
              <Input
                id="alert-text"
                className="h-11"
                value={text}
                maxLength={200}
                onChange={(e) => setText(e.target.value)}
              />
            </PatientField>
            <div className="flex items-end gap-2">
              <PatientField id="alert-severity" label={t('patients.alerts.severityLabel')} className="flex-1">
                <NativeSelect
                  id="alert-severity"
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value as CreatePatientAlertRequestSeverity)}
                  options={SEVERITIES.map((s) => [s, t(`patients.alerts.severity.${s}`)])}
                />
              </PatientField>
              <Button type="submit" className="min-h-11" disabled={add.isPending}>
                {add.isPending ? t('common.saving') : t('patients.alerts.add')}
              </Button>
            </div>
          </form>
        )}
      </CardContent>
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={t('patients.alerts.confirmTitle')}
        description={confirm?.text}
        confirmLabel={t('patients.alerts.deactivate')}
        destructive
        pending={deactivate.isPending}
        onConfirm={() =>
          confirm &&
          deactivate.mutate(
            { id: patient.id, alertId: confirm.id },
            {
              onSuccess: () => {
                setConfirm(null);
                toast.success(t('patients.alerts.deactivated'));
                onChanged();
              },
              onError: (err) => toast.error(failed(err)),
            },
          )
        }
      />
    </Card>
  );
}
