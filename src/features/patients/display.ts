import type { TFunction } from 'i18next';
import type { PatientRelativeType } from '@/api/generated/model';

/** "34 Y / M" (with "~" when the age is estimated from an age, not a real date of birth). */
export const ageSex = (
  t: TFunction,
  p: { ageYears: number; gender: string; dobEstimated: boolean },
): string =>
  t('patients.display.ageSex', {
    age: `${p.dobEstimated ? '~' : ''}${p.ageYears}`,
    sex: t(`patients.genderShort.${p.gender}`),
  });

/** "S/o Ramesh Kumar" style line that tells same-name patients apart (spec W1 note 3). */
export const relativeLine = (
  t: TFunction,
  p: { relativeName: string | null; relativeType: PatientRelativeType | null },
): string | null =>
  p.relativeName ? t(`patients.relativeOf.${p.relativeType ?? 'GUARDIAN'}`, { name: p.relativeName }) : null;

/** The profile route of a patient (by id: a UHID holds slashes). */
export const patientPath = (id: string) => `/patients/${id}`;

/** 85+ red, 60-84 amber (spec W3 note 1). */
export const scoreTone = (score: number): 'danger' | 'warning' => (score >= 85 ? 'danger' : 'warning');
