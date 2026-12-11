import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { DoctorOption } from '@/api/generated/model';
import { Field, FieldLabel } from '@/components/ui/field';
import { NativeSelect } from '@/features/patients/fields';
import { useOpdDoctors } from './useOpdDoctors';

/** Department filter + doctor select, side by side. */
export function DoctorPicker({
  departmentId,
  doctorId,
  onDepartment,
  onDoctor,
}: {
  departmentId: string;
  doctorId: string;
  onDepartment: (id: string) => void;
  onDoctor: (doctor: DoctorOption | null) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const { departments, doctors } = useOpdDoctors(departmentId);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field>
        <FieldLabel htmlFor={`${id}-dep`}>{t('opd.department')}</FieldLabel>
        <NativeSelect
          id={`${id}-dep`}
          value={departmentId}
          emptyLabel={t('opd.allDepartments')}
          options={departments.map((d) => [d.id, d.name])}
          onChange={(e) => {
            onDepartment(e.target.value);
            onDoctor(null);
          }}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-doc`}>{t('opd.doctor')}</FieldLabel>
        <NativeSelect
          id={`${id}-doc`}
          value={doctorId}
          emptyLabel={t('opd.chooseDoctor')}
          options={doctors.map((d) => [d.id, `${d.name} · ${d.department.name}`])}
          onChange={(e) => onDoctor(doctors.find((d) => d.id === e.target.value) ?? null)}
        />
      </Field>
    </div>
  );
}
