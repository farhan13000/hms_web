import type {
  IpdAdmissionDetail,
  IpdAdmissionRequest,
  IpdBedBoard,
  IpdBedSuggestions,
  IpdBoardBed,
  IpdChecklistItem,
  IpdDischargeCockpitItemsItem,
  IpdWard,
} from '@/api/generated/model';
import { DEPARTMENT, DOCTOR_ID } from './opd';
import { PATIENT_ID } from './patients';

export const WARD_ID = '0190a0b0-0000-7000-8000-00000000c001';
export const FEMALE_WARD_ID = '0190a0b0-0000-7000-8000-00000000c002';
export const REQUEST_ID = '0190a0b0-0000-7000-8000-00000000c101';
export const ADMISSION_ID = '0190a0b0-0000-7000-8000-00000000c201';
export const bedId = (code: string) => `0190a0b0-0000-7000-8000-0000b${code.replace(/\D/g, '').padStart(7, '0')}`;

export const makeWard = (o: Partial<IpdWard> = {}): IpdWard => ({
  id: WARD_ID,
  code: 'MW',
  name: 'Medical Ward',
  block: 'A',
  floor: '2',
  departmentId: null,
  type: 'GENERAL',
  genderRule: 'MIXED',
  acceptanceRequired: false,
  isActive: true,
  bedCount: 0,
  ...o,
});

export const WARDS = [
  makeWard(),
  makeWard({ id: FEMALE_WARD_ID, code: 'FW', name: 'Female Ward', genderRule: 'FEMALE', block: 'B' }),
];

const patientBrief = {
  id: PATIENT_ID,
  uhid: 'UHID/2026-27/000123-6',
  fullName: 'Ramesh Kumar',
  gender: 'M',
  ageYears: 45,
};

export const makeBed = (code: string, o: Partial<IpdBoardBed> = {}): IpdBoardBed => {
  const ward = o.wardId === FEMALE_WARD_ID ? WARDS[1]! : WARDS[0]!;
  return {
    id: bedId(code),
    code,
    wardId: ward.id,
    roomId: null,
    category: 'GENERAL',
    tariffClass: 'GENERAL',
    equipment: [],
    isolationCapable: false,
    isVirtual: false,
    status: 'AVAILABLE',
    statusSince: new Date(Date.now() - 30 * 60_000).toISOString(),
    currentAdmissionId: null,
    blockReason: null,
    cleaningType: null,
    cleaningStartedAt: null,
    isActive: true,
    ward: { id: ward.id, code: ward.code, name: ward.name, block: ward.block, floor: ward.floor, type: 'GENERAL' },
    roomCode: null,
    occupant: null,
    reservation: null,
    flags: { cleaningOverdue: false, absenceOverdue: false },
    ...o,
  };
};

export const occupant = (status: 'ADMITTED' | 'DISCHARGE_ADVISED' = 'ADMITTED') => ({
  admissionId: ADMISSION_ID,
  ipNo: 'IP/2026-27/000001',
  patient: patientBrief,
  admittedAt: new Date().toISOString(),
  status,
  expectedDischargeDate: null,
  mlc: false,
});

const STATUSES = ['AVAILABLE', 'RESERVED', 'OCCUPIED', 'CLEANING', 'BLOCKED', 'TEMP_ABSENT'] as const;

/** A board answer for these beds, with the totals and per-category summary the API would send. */
export const makeBoard = (beds: IpdBoardBed[]): IpdBedBoard => {
  const count = (list: IpdBoardBed[]) => ({
    total: list.length,
    ...Object.fromEntries(STATUSES.map((s) => [s, list.filter((b) => b.status === s).length])),
  }) as Record<(typeof STATUSES)[number] | 'total', number>;
  const categories = [...new Set(beds.map((b) => b.category))];
  return {
    beds,
    summary: categories.map((category) => ({ category, ...count(beds.filter((b) => b.category === category)) })),
    totals: { ...count(beds), virtual: 0 },
    waitlist: { EMERGENCY: 1, URGENT: 0, ELECTIVE: 2 },
    generatedAt: new Date().toISOString(),
  };
};

export const makeRequest = (o: Partial<IpdAdmissionRequest> = {}): IpdAdmissionRequest => ({
  id: REQUEST_ID,
  patient: patientBrief,
  source: 'OPD',
  sourceRef: null,
  doctor: { id: DOCTOR_ID, name: 'Dr. Meera Rao' },
  department: DEPARTMENT,
  bedCategory: 'GENERAL',
  needs: [],
  priority: 'URGENT',
  plannedAt: null,
  expectedStayDays: 3,
  estimate: 2_500_000,
  deposit: 1_000_000,
  clinicalNote: 'Pneumonia, needs IV antibiotics',
  status: 'WAITING',
  cancelReason: null,
  waitingMinutes: 25,
  score: 500,
  reservation: null,
  requestedBy: { id: DOCTOR_ID, name: 'Dr. Meera Rao' },
  createdAt: new Date().toISOString(),
  ...o,
});

export const suggestions = (...codes: string[]): IpdBedSuggestions => ({
  items: codes.map((code, i) => ({
    bed: { id: bedId(code), code, category: 'GENERAL', isVirtual: false },
    ward: { id: WARD_ID, code: 'MW', name: 'Medical Ward' },
    score: 90 - i * 10,
    reasons: ['Category match'],
  })),
});

export const checklist = (pending: IpdChecklistItem['item'][] = []): IpdChecklistItem[] =>
  (['SUMMARY', 'NURSING', 'PHARMACY', 'REPORTS', 'BILLING', 'TPA'] as const).map((item) => ({
    item,
    mandatory: item !== 'TPA',
    status: pending.includes(item) ? 'PENDING' : item === 'TPA' ? 'NA' : 'DONE',
    note: null,
    doneBy: pending.includes(item) ? null : { id: DOCTOR_ID, name: 'Dr. Meera Rao' },
    doneAt: pending.includes(item) ? null : new Date().toISOString(),
  }));

export const makeAdmission = (o: Partial<IpdAdmissionDetail> = {}): IpdAdmissionDetail => ({
  id: ADMISSION_ID,
  ipNo: 'IP/2026-27/000001',
  patient: patientBrief,
  status: 'ADMITTED',
  bed: { id: bedId('MW-1'), code: 'MW-1', ward: { id: WARD_ID, code: 'MW', name: 'Medical Ward' } },
  bedStatus: 'OCCUPIED',
  doctor: { id: DOCTOR_ID, name: 'Dr. Meera Rao' },
  department: DEPARTMENT,
  priority: 'URGENT',
  payer: 'CASH',
  mlc: false,
  admittedAt: new Date().toISOString(),
  expectedDischargeDate: null,
  dischargeAdvisedAt: null,
  dischargeType: null,
  dischargedAt: null,
  source: 'OPD',
  sourceRef: null,
  requestId: REQUEST_ID,
  preauthRef: null,
  needs: [],
  provisionalDiagnosis: 'Pneumonia',
  estimate: 2_500_000,
  deposit: 1_000_000,
  genderOverrideReason: null,
  dischargePlannedAt: null,
  dischargeDetails: null,
  cancelReason: null,
  admittedBy: { id: DOCTOR_ID, name: 'Asha Verma' },
  bedTimeline: [
    {
      bedId: bedId('MW-1'),
      bedCode: 'MW-1',
      ward: { id: WARD_ID, code: 'MW', name: 'Medical Ward' },
      category: 'GENERAL',
      tariffClass: 'GENERAL',
      reason: 'ADMIT',
      fromAt: new Date().toISOString(),
      toAt: null,
    },
  ],
  transfers: [],
  passes: [],
  checklist: [],
  documents: [],
  ...o,
});

export const cockpitItem = (
  ipNo: string,
  pending: IpdChecklistItem['item'][],
  advisedMinutesAgo: number,
): IpdDischargeCockpitItemsItem => {
  const a = makeAdmission({ status: 'DISCHARGE_ADVISED' });
  return {
    id: `${a.id.slice(0, -3)}${ipNo.slice(-3)}`,
    ipNo,
    patient: a.patient,
    status: 'DISCHARGE_ADVISED',
    bed: a.bed,
    bedStatus: 'OCCUPIED',
    doctor: a.doctor,
    department: a.department,
    priority: a.priority,
    payer: a.payer,
    mlc: false,
    admittedAt: a.admittedAt,
    expectedDischargeDate: null,
    dischargeAdvisedAt: new Date().toISOString(),
    dischargeType: null,
    dischargedAt: null,
    checklist: checklist(pending),
    pendingMandatory: pending.length,
    advisedMinutesAgo,
  };
};
