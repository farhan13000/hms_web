// Form shapes and request bodies for the ward screens (W11): vitals, I/O and the discharge summary. No React here,
// so they are easy to test and the screen files export only components.
import { z } from 'zod';
import type {
  EmrDischargeSummary,
  EmrSaveDischargeSummary,
  NursingRecordIoKind,
  NursingRecordVitals,
} from '@/api/generated/model';
import { ICD10, TIMINGS } from '@/features/emr/consult';

// ---- vitals -------------------------------------------------------------------------------------------------------
export const VITAL_FIELDS = [
  'temperatureF',
  'pulse',
  'bpSystolic',
  'bpDiastolic',
  'respRate',
  'spo2',
  'weightKg',
] as const;
type VitalField = (typeof VITAL_FIELDS)[number];
const DECIMALS: Partial<Record<VitalField, true>> = { temperatureF: true, weightKg: true };
const num = (decimals: boolean) =>
  z
    .string()
    .trim()
    .refine((v) => !v || (decimals ? /^\d{1,3}(\.\d)?$/ : /^\d{1,3}$/).test(v), 'ward.vitals.number');
export const vitalsSchema = z
  .object({
    ...(Object.fromEntries(VITAL_FIELDS.map((f) => [f, num(!!DECIMALS[f])])) as Record<
      VitalField,
      ReturnType<typeof num>
    >),
    onOxygen: z.enum(['', 'yes', 'no']),
    consciousness: z.enum(['', 'A', 'C', 'V', 'P', 'U']),
  })
  .refine((v) => VITAL_FIELDS.some((f) => v[f]), { path: ['pulse'], message: 'ward.vitals.empty' })
  .refine((v) => !v.bpSystolic === !v.bpDiastolic, { path: ['bpDiastolic'], message: 'ward.vitals.bothBp' });
export type VitalsValues = z.infer<typeof vitalsSchema>;
export const emptyVitals: VitalsValues = {
  ...(Object.fromEntries(VITAL_FIELDS.map((f) => [f, ''])) as Record<VitalField, string>),
  onOxygen: '',
  consciousness: '',
};

export function vitalsBody(v: VitalsValues, confirmOutOfRange = false): NursingRecordVitals {
  return {
    ...Object.fromEntries(VITAL_FIELDS.filter((f) => v[f]).map((f) => [f, Number(v[f])])),
    ...(v.onOxygen ? { onOxygen: v.onOxygen === 'yes' } : {}),
    ...(v.consciousness ? { consciousness: v.consciousness } : {}),
    confirmOutOfRange,
  };
}

// ---- intake / output ----------------------------------------------------------------------------------------------
export const IO_KINDS = {
  INTAKE: ['ORAL', 'IV', 'RT_FEED', 'BLOOD', 'OTHER'],
  OUTPUT: ['URINE', 'DRAIN', 'VOMIT', 'STOOL', 'ASPIRATE', 'OTHER'],
} as const satisfies Record<'INTAKE' | 'OUTPUT', readonly NursingRecordIoKind[]>;
/** "+1,200 ml" / "−300 ml": the balance with its sign. */
export const signedMl = (ml: number) =>
  `${ml > 0 ? '+' : ml < 0 ? '−' : ''}${Math.abs(ml).toLocaleString('en-IN')} ml`;

// ---- discharge summary --------------------------------------------------------------------------------------------
export const SUMMARY_TEXTS = [
  'presentingComplaints',
  'procedures',
  'investigations',
  'hospitalCourse',
  'conditionAtDischarge',
] as const;
const med = z.object({
  drugName: z.string().trim().max(200),
  genericName: z.string().trim().max(200),
  dose: z.string().trim().max(60),
  frequency: z.string().trim().max(20),
  timing: z.enum(TIMINGS),
  durationDays: z
    .string()
    .trim()
    .refine((v) => !v || /^\d{1,3}$/.test(v), 'ward.orders.e.days'),
  instructionsEn: z.string().trim().max(300),
  instructionsHi: z.string().trim().max(300),
});
export const summarySchema = z.object({
  finalDiagnosis: z.string().trim().max(1000),
  icd10Code: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => !v || ICD10.test(v), 'ward.summary.icd10'),
  otherDiagnoses: z.string().trim().max(2000),
  presentingComplaints: z.string().trim().max(5000),
  procedures: z.string().trim().max(5000),
  investigations: z.string().trim().max(10000),
  hospitalCourse: z.string().trim().max(10000),
  conditionAtDischarge: z.string().trim().max(2000),
  medications: z.array(med).max(40),
  adviceEn: z.string().trim().max(5000),
  adviceHi: z.string().trim().max(5000),
  followUpDate: z.string(),
  followUpNote: z.string().trim().max(1000),
});
export type SummaryValues = z.infer<typeof summarySchema>;
type Med = SummaryValues['medications'][number];
export const emptyMed = (): Med => ({
  drugName: '',
  genericName: '',
  dose: '',
  frequency: '',
  timing: 'AFTER_FOOD',
  durationDays: '',
  instructionsEn: '',
  instructionsHi: '',
});

export const fromSummary = (s: EmrDischargeSummary): SummaryValues => ({
  finalDiagnosis: s.finalDiagnosis,
  icd10Code: s.icd10Code ?? '',
  otherDiagnoses: s.otherDiagnoses,
  presentingComplaints: s.presentingComplaints,
  procedures: s.procedures,
  investigations: s.investigations,
  hospitalCourse: s.hospitalCourse,
  conditionAtDischarge: s.conditionAtDischarge,
  medications: s.medications.map((m) => ({
    drugName: m.drugName,
    genericName: m.genericName ?? '',
    dose: m.dose ?? '',
    frequency: m.frequency ?? '',
    timing: m.timing ?? 'ANY_TIME',
    durationDays: m.durationDays ? String(m.durationDays) : '',
    instructionsEn: m.instructionsEn ?? '',
    instructionsHi: m.instructionsHi ?? '',
  })),
  adviceEn: s.adviceEn,
  adviceHi: s.adviceHi,
  followUpDate: s.followUpDate ?? '',
  followUpNote: s.followUpNote,
});

/** The save body: empty medicine lines are dropped, empty dates / codes become null. */
export function summaryBody(v: SummaryValues): EmrSaveDischargeSummary {
  return {
    ...v,
    icd10Code: v.icd10Code || null,
    followUpDate: v.followUpDate || null,
    medications: v.medications
      .filter((m) => m.drugName)
      .map((m) => ({ ...m, durationDays: m.durationDays ? Number(m.durationDays) : null })),
  };
}
