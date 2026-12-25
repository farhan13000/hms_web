import type { ErBay, ErBoard, ErBoardRow, ErMlc, ErPatient, ErVisit } from '@/api/generated/model';

export const VISIT_ID = '0190a0b0-0000-7000-8000-0000000e0001';
export const BAY_ID = '0190a0b0-0000-7000-8000-0000000e00b1';
export const MLC_ID = '0190a0b0-0000-7000-8000-0000000e00c1';

export const erPatient = (o: Partial<ErPatient> = {}): ErPatient => ({
  id: '0190a0b0-0000-7000-8000-0000000000a1',
  uhid: 'UHID/2026-27/000231-4',
  fullName: 'Unknown Male 4',
  gender: 'M',
  ageYears: 45,
  isUnknown: true,
  mergedFrom: null,
  ...o,
});

export const makeBay = (o: Partial<ErBay> = {}): ErBay => ({
  id: BAY_ID,
  code: 'R-2',
  name: 'Resus 2',
  zone: 'RESUS',
  sortOrder: 2,
  isActive: true,
  occupiedBy: null,
  ...o,
});

/** An ER visit as GET /er/visits/:id returns it (just registered, not triaged). */
export const makeVisit = (o: Partial<ErVisit> = {}): ErVisit => ({
  id: VISIT_ID,
  visitNo: 'ER-261225-0231',
  patient: erPatient(),
  arrivalMode: 'AMBULANCE_108',
  broughtBy: null,
  preAlertId: null,
  complaint: 'Road accident · Head injury',
  status: 'ARRIVED',
  arrivedAt: '2026-12-25T04:20:00.000Z',
  triagedAt: null,
  seenAt: null,
  doctor: null,
  esi: null,
  nextTriageAt: null,
  bay: null,
  mlc: true,
  mlcRecord: null,
  disposition: null,
  dispositionDetails: null,
  dispositionAt: null,
  dispositionBy: null,
  admitDecisionAt: null,
  admissionRequestId: null,
  admissionId: null,
  leftErAt: null,
  minutesInEr: 6,
  triages: [],
  treatments: [],
  notes: [],
  codes: [],
  version: 1,
  ...o,
});

export const boardRow = (o: Partial<ErBoardRow> = {}): ErBoardRow => ({
  visitId: VISIT_ID,
  visitNo: 'ER-261225-0231',
  patient: erPatient(),
  complaint: 'Head injury',
  status: 'TRIAGED',
  esi: 2,
  bay: { id: BAY_ID, code: 'R-2', zone: 'RESUS' },
  doctor: { id: 'doc-1', name: 'Dr. Khan' },
  mlc: true,
  arrivedAt: '2026-12-25T04:20:00.000Z',
  minutesInEr: 18,
  overTarget: false,
  retriageDue: false,
  nextTriageAt: null,
  lab: { pending: 0, critical: false, tests: [] },
  disposition: null,
  boardingMinutes: null,
  activeCode: null,
  ...o,
});

export const makeErBoard = (rows: ErBoardRow[], o: Partial<ErBoard> = {}): ErBoard => ({
  counts: { inEr: rows.length, waitingTriage: 0, boarding: 0, boardingOverLimit: 0, lwbsToday: 0 },
  rows,
  preAlerts: [],
  activeCodes: [],
  ...o,
});

export const makeMlc = (o: Partial<ErMlc> = {}): ErMlc => ({
  id: MLC_ID,
  mlcNo: 'MLC/26-27/01287',
  visitId: VISIT_ID,
  visitNo: 'ER-261225-0231',
  patient: erPatient(),
  type: 'RTA',
  broughtBy: { name: null, mobile: null, relation: null, goodSamaritan: true },
  incidentAt: '2026-12-25T04:00:00.000Z',
  incidentPlace: 'NH-27',
  identificationMarks: 'Mole left cheek',
  injuries: [{ site: 'Left parietal', kind: 'Lacerated wound', sizeCm: '4×1', note: null }],
  nature: 'OPINION_RESERVED',
  police: {
    station: 'PS Kotwali',
    officer: 'Constable R. Yadav',
    intimatedAt: '2026-12-25T05:04:00.000Z',
    mode: 'PHONE',
  },
  evidence: [],
  signedBy: null,
  signedAt: null,
  addenda: [],
  createdBy: { id: 'u1', name: 'Dr. Khan' },
  createdAt: '2026-12-25T05:10:00.000Z',
  version: 1,
  ...o,
});
