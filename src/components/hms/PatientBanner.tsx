import { AlertTriangle, Phone } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Patient } from '@/api/generated/model';
import { ageSex, relativeLine } from '@/features/patients/display';
import { StatusBadge, type StatusTone } from './StatusBadge';

const severityTone: Record<string, StatusTone> = { HIGH: 'danger', MEDIUM: 'warning', LOW: 'info' };

/**
 * The patient's identity strip, the same in every module (spec W5 note 1): name + UHID + age / sex, so two
 * identifiers guard against the wrong patient; alert chips and the MLC tag next to them.
 */
export function PatientBanner({ patient, actions }: { patient: Patient; actions?: ReactNode }) {
  const { t } = useTranslation();
  const relative = relativeLine(t, patient);
  return (
    <section
      aria-label={t('patients.banner.label')}
      className="flex flex-wrap items-start justify-between gap-4 rounded-lg border border-l-4 border-l-access bg-background p-4"
    >
      <div className="min-w-0 space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{patient.fullName}</h1>
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground">
          <span className="font-mono text-base font-semibold text-foreground">{patient.uhid}</span>
          <span>{ageSex(t, patient)}</span>
          {relative && <span>{relative}</span>}
          <span className="inline-flex items-center gap-1">
            <Phone className="size-4" aria-hidden />
            <span className="sr-only">{t('patients.fields.mobile')}</span>
            {patient.mobile}
          </span>
        </p>
        <div className="flex flex-wrap gap-2 pt-1">
          {patient.isMlc && <StatusBadge tone="danger">{t('patients.banner.mlc')}</StatusBadge>}
          {!patient.profileComplete && (
            <StatusBadge tone="neutral">{t('patients.banner.incomplete')}</StatusBadge>
          )}
          {patient.category !== 'GENERAL' && (
            <StatusBadge tone="info">{t(`patients.category.${patient.category}`)}</StatusBadge>
          )}
          {patient.alerts.map((a) => (
            <StatusBadge key={a.id} tone={severityTone[a.severity] ?? 'warning'}>
              <AlertTriangle className="mr-1 size-3" aria-hidden />
              {a.text}
            </StatusBadge>
          ))}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </section>
  );
}
