// Fixtures for the ward screens (W11): MAR rows and doses, ward cards, vitals, the discharge summary.
import type {
  EmrDischargeSummary,
  NursingMar,
  NursingMarDose,
  NursingMarOrdersItem,
  NursingVitals,
  NursingWardPatient,
} from '@/api/generated/model';
import { ADMISSION_ID } from './ipd';
import { PATIENT_ID } from './patients';

const NURSE = { id: '0190a0b0-0000-7000-8000-00000000d001', name: 'Sr. Lata' };
const at = (minutesFromNow: number) => new Date(Date.now() + minutesFromNow * 60_000).toISOString();

export const dose = (id: string, o: Partial<NursingMarDose> = {}): NursingMarDose => ({
  id,
  orderId: o.orderId ?? 'order-1',
  scheduledAt: at(-10),
  dose: 1,
  prn: false,
  status: 'DUE',
  timing: 'DUE_NOW',
  givenAt: null,
  doseGiven: null,
  late: false,
  reason: null,
  recordedBy: null,
  witness: null,
  recordedAt: null,
  ...o,
});

export const marOrder = (o: Partial<NursingMarOrdersItem> = {}): NursingMarOrdersItem => ({
  orderId: 'order-1',
  orderNo: 'ORD/2026-27/000001',
  status: 'ACTIVE',
  title: 'Paracetamol 650',
  drugName: 'Paracetamol 650',
  genericName: 'Paracetamol',
  dose: 1,
  doseUnit: 'tab',
  route: 'ORAL',
  frequency: '1-0-1',
  prn: false,
  highRisk: false,
  stockItemId: '0190a0b0-0000-7000-8000-00000000e001',
  itemCode: 'PCM650',
  barcode: '8901234567890',
  startAt: at(-600),
  stopAt: null,
  doses: [
    dose('dose-pcm-now', { scheduledAt: at(-10) }),
    dose('dose-pcm-later', { scheduledAt: at(600), timing: 'UPCOMING' }),
  ],
  ...o,
});

export const insulin = marOrder({
  orderId: 'order-2',
  orderNo: 'ORD/2026-27/000002',
  title: 'Insulin regular',
  drugName: 'Insulin regular',
  genericName: 'Insulin',
  dose: 6,
  doseUnit: 'unit',
  route: 'SC',
  frequency: '1-0-0',
  highRisk: true,
  stockItemId: '0190a0b0-0000-7000-8000-00000000e002',
  itemCode: 'INS100',
  barcode: 'INS-BAR-100',
  doses: [dose('dose-ins', { orderId: 'order-2', dose: 6, scheduledAt: at(-5) })],
});

export const ondansetron = marOrder({
  orderId: 'order-3',
  orderNo: 'ORD/2026-27/000003',
  title: 'Ondansetron 4',
  drugName: 'Ondansetron 4',
  genericName: 'Ondansetron',
  dose: 4,
  doseUnit: 'mg',
  route: 'IV',
  frequency: 'SOS',
  prn: true,
  stockItemId: '0190a0b0-0000-7000-8000-00000000e003',
  itemCode: 'OND4',
  barcode: 'OND-BAR-4',
  doses: [],
});

export const makeMar = (orders: NursingMarOrdersItem[] = [marOrder(), insulin, ondansetron]): NursingMar => ({
  admissionId: ADMISSION_ID,
  from: at(-24 * 60),
  to: at(24 * 60),
  windowMinutes: 60,
  orders,
});

export const givenDose = (d: NursingMarDose): NursingMarDose => ({
  ...d,
  status: 'GIVEN',
  timing: null,
  givenAt: new Date().toISOString(),
  doseGiven: d.dose,
  recordedBy: NURSE,
  recordedAt: new Date().toISOString(),
});

export const wardPatient = (o: Partial<NursingWardPatient> = {}): NursingWardPatient => ({
  admissionId: ADMISSION_ID,
  ipNo: 'IP/2026-27/000001',
  patient: {
    id: PATIENT_ID,
    uhid: 'UHID/2026-27/000123-6',
    fullName: 'Ramesh Kumar',
    gender: 'M',
    ageYears: 45,
  },
  bed: { code: 'MW-1', wardName: 'Medical Ward' },
  doctor: { id: '0190a0b0-0000-7000-8000-0000000000d1', name: 'Dr. Meera Rao' },
  status: 'ADMITTED',
  news2: 7,
  news2Risk: 'HIGH',
  vitalsDueAt: at(-30),
  vitalsOverdue: true,
  dosesDueNow: 1,
  dosesOverdue: 2,
  openTasks: 3,
  fallRisk: 'HIGH',
  pressureRisk: null,
  ...o,
});

export const vitalsRow = (o: Partial<NursingVitals> = {}): NursingVitals => ({
  id: 'vitals-1',
  admissionId: ADMISSION_ID,
  temperatureF: 99.1,
  pulse: 88,
  bpSystolic: 128,
  bpDiastolic: 82,
  respRate: 18,
  spo2: 97,
  weightKg: 70,
  onOxygen: false,
  consciousness: 'A',
  news2: 1,
  news2Risk: 'LOW',
  outOfRange: false,
  recordedBy: NURSE,
  at: at(-60),
  ...o,
});

export const makeSummary = (o: Partial<EmrDischargeSummary> = {}): EmrDischargeSummary => ({
  id: 'summary-1',
  admissionId: ADMISSION_ID,
  patientId: PATIENT_ID,
  ipNo: 'IP/2026-27/000001',
  status: 'DRAFT',
  finalDiagnosis: '',
  icd10Code: null,
  otherDiagnoses: '',
  presentingComplaints: 'Fever, cough',
  procedures: '',
  investigations: 'CBC: TLC 14,000',
  hospitalCourse: '',
  conditionAtDischarge: '',
  medications: [],
  adviceEn: '',
  adviceHi: '',
  followUpDate: null,
  followUpNote: '',
  updatedBy: { id: '0190a0b0-0000-7000-8000-0000000000d1', name: 'Dr. Meera Rao' },
  updatedAt: at(-5),
  signedBy: null,
  signedAt: null,
  addenda: [],
  ...o,
});
