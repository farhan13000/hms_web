import type {
  EmrConsultNote,
  EmrDrugListItemsItem,
  EmrPrescription,
  EmrRxItem,
  EmrVisitSummary,
} from '@/api/generated/model';
import { todayIST } from '@/features/opd/utils';
import { DEPARTMENT, DOCTOR_ID } from './opd';
import { PATIENT_ID } from './patients';

export const VISIT_ID = '0190a0b0-0000-7000-8000-0000000000c1';
export const RX_ID = '0190a0b0-0000-7000-8000-0000000000f9';
export const DRUG_ID = '0190a0b0-0000-7000-8000-0000000000e9';
const person = { id: '0190a0b0-0000-7000-8000-000000000001', name: 'Dr. Meera Rao' };

export const drug: EmrDrugListItemsItem = {
  id: DRUG_ID,
  code: 'PCM500',
  name: 'Paracip',
  genericName: 'Paracetamol',
  form: 'TAB',
  strength: '500 mg',
  schedule: 'NONE',
};

export const makeNote = (o: Partial<EmrConsultNote> = {}): EmrConsultNote => ({
  id: 'note-1',
  visitId: VISIT_ID,
  patientId: PATIENT_ID,
  doctorId: DOCTOR_ID,
  complaints: '',
  history: '',
  examination: '',
  diagnosis: '',
  icd10Code: null,
  advice: '',
  followUpDate: null,
  status: 'DRAFT',
  signedAt: null,
  signedBy: null,
  updatedBy: person,
  updatedAt: '2026-12-14T05:00:00.000Z',
  addenda: [],
  ...o,
});

export const makeRxItem = (o: Partial<EmrRxItem> = {}): EmrRxItem => ({
  lineNo: 1,
  stockItemId: DRUG_ID,
  drugName: 'Paracip 500 mg',
  genericName: 'Paracetamol',
  schedule: 'NONE',
  dose: '1 tab',
  frequency: '1-0-1',
  perDay: 2,
  courseUnits: 10,
  timing: 'AFTER_FOOD',
  durationDays: 5,
  route: 'ORAL',
  instructionsEn: '',
  instructionsHi: '',
  ...o,
});

export const makeRx = (o: Partial<EmrPrescription> = {}): EmrPrescription => ({
  id: RX_ID,
  visitId: VISIT_ID,
  patientId: PATIENT_ID,
  doctorId: DOCTOR_ID,
  rxNo: null,
  status: 'DRAFT',
  signedAt: null,
  signedBy: null,
  updatedAt: '2026-12-14T05:00:00.000Z',
  items: [makeRxItem()],
  warnings: [],
  ...o,
});

export const makeSummary = (o: Partial<EmrVisitSummary> = {}): EmrVisitSummary => ({
  visit: {
    id: VISIT_ID,
    visitDate: todayIST(),
    token: 'GM-007',
    status: 'IN_CONSULT',
    patient: {
      id: PATIENT_ID,
      uhid: 'UHID/2026-27/000123-6',
      fullName: 'Ramesh Kumar',
      gender: 'M',
      ageYears: 45,
    },
    doctor: { id: DOCTOR_ID, name: 'Dr. Meera Rao', department: DEPARTMENT },
  },
  alerts: [],
  vitals: [],
  note: null as unknown as EmrConsultNote,
  prescription: null as unknown as EmrPrescription,
  canSign: true,
  ...o,
});

export const DOCTOR_EMR = [
  'emr.view',
  'emr.write',
  'emr.prescribe',
  'emr.sign',
  'opd.view',
  'opd.queue.view',
  'opd.queue.call',
  'opd.consult',
];

/** The calls every consult screen makes besides the summary. */
export const emrSideRoutes = {
  [`GET /emr/patients/${PATIENT_ID}/history`]: { status: 200, data: { items: [] } },
  'GET /emr/templates': { status: 200, data: { items: [] } },
};
