import type { IcuAlarm, IcuBoard, IcuFlowsheet, IcuSofa, IcuStay, IcuStaySummary } from '@/api/generated/model';

export const STAY_ID = '0190a0b0-0000-7000-8000-0000000e0001';
export const ADMISSION_ID = '0190a0b0-0000-7000-8000-0000000e00b1';
export const WARD_ID = '0190a0b0-0000-7000-8000-0000000e00w1';
/** 10:00 IST on 25-12-2026 as the API's hour key. */
export const HOUR_10 = '2026-12-25T04:30:00.000Z';

const patient = { id: '0190a0b0-0000-7000-8000-0000000e00a1', uhid: 'UHID/2026-27/000777-1', fullName: 'Ramesh Gupta', gender: 'M', ageYears: 64 };

export const staySummary = (o: Partial<IcuStaySummary> = {}): IcuStaySummary => ({
  id: STAY_ID,
  admissionId: ADMISSION_ID,
  ipNo: 'IP/2026-27/000101',
  patient,
  ward: { id: WARD_ID, code: 'MICU', name: 'Medical ICU' },
  bed: { id: '0190a0b0-0000-7000-8000-0000000e00c1', code: 'MICU-01' },
  admittedAt: '2026-12-23T06:00:00.000Z',
  day: 3,
  codeStatus: 'FULL',
  phase: 'ON_SUPPORT',
  diagnosis: 'Septic shock, pneumonia',
  closedAt: null,
  outcome: null,
  support: { ventilated: true, pressors: true, devices: ['VENTILATOR', 'CVC'] },
  sofa: { total: 9, at: '2026-12-25T03:00:00.000Z' },
  sofaTrend: [
    { at: '2026-12-23T03:00:00.000Z', total: 11 },
    { at: '2026-12-24T03:00:00.000Z', total: 10 },
    { at: '2026-12-25T03:00:00.000Z', total: 9 },
  ],
  openAlarms: 0,
  topAlarm: null,
  bundlesDue: 2,
  goalsDone: false,
  ...o,
});

export const makeAlarm = (o: Partial<IcuAlarm> = {}): IcuAlarm => ({
  id: '0190a0b0-0000-7000-8000-0000000e0a01',
  stayId: STAY_ID,
  patient: { id: patient.id, fullName: patient.fullName },
  bedCode: 'MICU-01',
  param: 'SPO2',
  value: 84,
  limit: 88,
  direction: 'LOW',
  priority: 'WARNING',
  raisedAt: '2026-12-25T04:40:00.000Z',
  level: 0,
  ackedAt: null,
  ackedBy: null,
  ackNote: null,
  ...o,
});

const item = (key: string, label: string, allowNa = false) => ({ key, label, allowNa });

export const makeStay = (o: Partial<IcuStay> = {}): IcuStay => ({
  ...staySummary(),
  admittedBy: { id: '0190a0b0-0000-7000-8000-0000000000d1', name: 'Dr. Rao' },
  weightKg: 80,
  apache2: 22,
  closedBy: null,
  transferOut: null,
  devices: [
    { id: 'dev-vent', kind: 'VENTILATOR', site: 'ETT 8.0', insertedAt: '2026-12-23T06:30:00.000Z', removedAt: null, days: 3 },
  ],
  infusions: [
    {
      id: 'drip-nor',
      drug: 'Noradrenaline',
      pressor: 'NOREPINEPHRINE',
      concentrationMcgPerMl: 160,
      startedAt: '2026-12-23T07:00:00.000Z',
      stoppedAt: null,
      rateMlH: 6,
      doseMcgKgMin: 0.2,
      rates: [{ at: '2026-12-23T07:00:00.000Z', rateMlH: 6, doseMcgKgMin: 0.2 }],
    },
  ],
  scores: [],
  alarms: [],
  today: {
    date: '2026-12-25',
    goals: null,
    bundles: [
      { bundle: 'VAP', due: true, done: false, compliant: null },
      { bundle: 'CLABSI', due: false, done: false, compliant: null },
      { bundle: 'CAUTI', due: false, done: false, compliant: null },
    ],
  },
  bundleItems: {
    VAP: [item('headElevated', 'Head of bed 30-45°'), item('sedationHold', 'Daily sedation hold', true)],
    CLABSI: [item('lineNeeded', 'Line still needed')],
    CAUTI: [item('catheterNeeded', 'Catheter still needed')],
  },
  goalItems: [item('nutrition', 'Nutrition'), item('mobility', 'Mobility')],
  transferCriteria: [item('haemodynamicallyStable', 'Haemodynamically stable'), item('respiratoryStable', 'Respiratory stable')],
  familyUpdates: [],
  version: 4,
  ...o,
});

export const makeFlowsheet = (o: Partial<IcuFlowsheet> = {}): IcuFlowsheet => ({
  stayId: STAY_ID,
  from: '2026-12-24T04:30:00.000Z',
  to: '2026-12-25T05:00:00.000Z',
  hours: ['2026-12-25T03:30:00.000Z', HOUR_10],
  params: [
    { code: 'HR', label: 'Heart rate', unit: '/min', group: 'VITALS', kind: 'number', min: 0, max: 300 },
    { code: 'SPO2', label: 'SpO2', unit: '%', group: 'VITALS', kind: 'number', min: 0, max: 100 },
    { code: 'VENT_MODE', label: 'Vent mode', unit: '', group: 'VENT', kind: 'text' },
  ],
  grid: { HR: { [HOUR_10]: 112 } },
  gcs: {},
  entries: [
    {
      id: 'entry-hr',
      at: '2026-12-25T04:45:00.000Z',
      param: 'HR',
      value: 112,
      source: 'DEVICE',
      enteredBy: null,
      verifiedBy: null,
      verifiedAt: null,
      artefact: false,
      artefactReason: null,
    },
  ],
  io: { intakeMl: 1800, outputMl: 1100, balanceMl: 700, urineMl: 900, byHour: { [HOUR_10]: { in: 100, out: 60 } } },
  infusions: [],
  ...o,
});

export const makeSofa = (o: Partial<IcuSofa> = {}): IcuSofa => ({
  total: 7,
  parts: { respiration: null, coagulation: null, liver: null, cardiovascular: 4, cns: 3, renal: null },
  missing: ['respiration', 'coagulation', 'liver', 'renal'],
  complete: false,
  inputs: {},
  from: '2026-12-24T05:00:00.000Z',
  to: '2026-12-25T05:00:00.000Z',
  ...o,
});

export const makeBoard = (o: Partial<IcuBoard> = {}): IcuBoard => ({
  summary: { beds: 3, occupied: 2, ventilated: 1, onPressors: 1, openAlarms: 0, bundlesDue: 2 },
  wards: [
    {
      ward: { id: WARD_ID, code: 'MICU', name: 'Medical ICU', type: 'ICU' },
      beds: [
        { bed: { id: 'b1', code: 'MICU-01', status: 'OCCUPIED' }, stay: staySummary(), notStarted: null },
        {
          bed: { id: 'b2', code: 'MICU-02', status: 'OCCUPIED' },
          stay: null as unknown as IcuStaySummary,
          notStarted: {
            admissionId: '0190a0b0-0000-7000-8000-0000000e00b2',
            ipNo: 'IP/2026-27/000102',
            patient: { id: '0190a0b0-0000-7000-8000-0000000e00a2', fullName: 'Sunita Rawat' },
          },
        },
        { bed: { id: 'b3', code: 'MICU-03', status: 'CLEANING' }, stay: null as unknown as IcuStaySummary, notStarted: null },
      ],
    },
  ],
  alarms: [],
  ...o,
});
