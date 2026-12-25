import type { OtBoard, OtCase, OtCaseSummary, OtTheatre } from '@/api/generated/model';

export const CASE_ID = '0190a0b0-0000-7000-8000-0000000c0001';
export const THEATRE_ID = '0190a0b0-0000-7000-8000-0000000c00a1';
export const OT_DATE = '2026-12-25';

export const makeTheatre = (o: Partial<OtTheatre> = {}): OtTheatre => ({
  id: THEATRE_ID,
  code: 'OT1',
  name: 'Main OT 1',
  complex: 'MAIN',
  emergencyReserved: false,
  store: { id: '0190a0b0-0000-7000-8000-0000000c00s1', code: 'OTS', name: 'OT store' },
  sortOrder: 1,
  isActive: true,
  ...o,
});

/** A booked case: 09:00-10:30 IST in OT1, ready. */
export const caseSummary = (o: Partial<OtCaseSummary> = {}): OtCaseSummary => ({
  id: CASE_ID,
  caseNo: 'SX/2026-27/000012',
  status: 'SCHEDULED',
  priority: 'ELECTIVE',
  patient: { id: '0190a0b0-0000-7000-8000-0000000000a1', uhid: 'UHID/2026-27/000231-4', fullName: 'Kamla Devi', gender: 'F', ageYears: 52 },
  admissionId: '0190a0b0-0000-7000-8000-0000000000b1',
  ipNo: 'IP/2026-27/000045',
  procedure: { id: '0190a0b0-0000-7000-8000-0000000c00p1', code: 'TKR', name: 'Total knee replacement' },
  procedureDetail: '',
  side: 'L',
  surgeon: { id: '0190a0b0-0000-7000-8000-0000000000d1', name: 'Dr. Rao' },
  anaesthetist: { id: '0190a0b0-0000-7000-8000-0000000000d2', name: 'Dr. Iyer' },
  anaesthesiaType: 'SA',
  theatre: { id: THEATRE_ID, code: 'OT1', name: 'Main OT 1' },
  schedStart: `${OT_DATE}T03:30:00.000Z`,
  schedEnd: `${OT_DATE}T05:00:00.000Z`,
  expectedMinutes: 90,
  stage: 'NONE',
  readiness: { ready: true, missing: [] },
  delayedMinutes: 0,
  ...o,
});

const item = (key: string, label: string, allowNa = false) => ({ key, label, allowNa });

export const checklistItems: OtCase['checklistItems'] = {
  SIGN_IN: [item('identityConfirmed', 'Identity confirmed'), item('siteMarked', 'Site marked', true)],
  TIME_OUT: [item('teamIntroduced', 'Team introduced'), item('antibioticGiven', 'Antibiotic given', true)],
  SIGN_OUT: [item('countsCorrect', 'Counts correct')],
};

const signedIn = {
  stage: 'SIGN_IN' as const,
  items: { identityConfirmed: true, siteMarked: true, scan: 'IP/2026-27/000045' },
  team: [{ name: 'Dr. Rao', role: 'Surgeon' }],
  completedBy: { id: 'u1', name: 'Nurse Mary' },
  completedAt: `${OT_DATE}T03:35:00.000Z`,
};
const timedOut = { ...signedIn, stage: 'TIME_OUT' as const, items: { teamIntroduced: true, antibioticGiven: 'NA' } };

/** The full case (GET /ot/cases/:id); defaults to booked, ready, nothing done yet. */
export const makeCase = (o: Partial<OtCase> = {}): OtCase => ({
  ...caseSummary(),
  diagnosis: 'OA knee',
  assistant: null,
  requirements: '',
  emrOrderId: null,
  emergencyOverride: null,
  reason: null,
  times: { inOt: null, induction: null, incision: null, closure: null, out: null, pacuOut: null },
  pac: null,
  preop: null,
  preopItems: [item('identityBandOn', 'Identity band on'), item('bloodConsent', 'Blood consent', true)],
  checklistItems,
  checklists: [],
  incisionAllowed: false,
  signOutBlockers: [],
  anaesthesia: { entries: [], signedBy: null, signedAt: null },
  notes: [],
  counts: [],
  countMismatches: [],
  specimens: [],
  implants: [],
  consumption: [],
  pacu: { entries: [], destination: null, handover: null, dischargedBy: null },
  addenda: [],
  version: 1,
  ...o,
});

/** In the OT, sign-in done, time-out not yet. */
export const signedInCase = (o: Partial<OtCase> = {}) =>
  makeCase({
    status: 'IN_OT',
    stage: 'SIGN_IN',
    times: { inOt: `${OT_DATE}T03:35:00.000Z`, induction: null, incision: null, closure: null, out: null, pacuOut: null },
    checklists: [signedIn],
    ...o,
  });

/** In the OT, sign-in and time-out done: incision allowed. */
export const timedOutCase = (o: Partial<OtCase> = {}) =>
  signedInCase({ stage: 'TIME_OUT', checklists: [signedIn, timedOut], incisionAllowed: true, ...o });

export const makeBoard = (cases: OtCaseSummary[] = [caseSummary()], waiting: OtCaseSummary[] = []): OtBoard => ({
  date: OT_DATE,
  theatres: [{ theatre: makeTheatre(), cases }],
  waiting,
});

export const pacuEntry = (total: number, pain: number) => ({
  id: `p-${total}-${pain}`,
  aldrete: { activity: 2, respiration: 2, circulation: 2, consciousness: total >= 9 ? 2 : 1, saturation: total >= 10 ? 2 : 1 },
  aldreteTotal: total,
  pain,
  vitals: null,
  note: null,
  by: { id: 'u1', name: 'Nurse Mary' },
  at: `${OT_DATE}T06:00:00.000Z`,
});
