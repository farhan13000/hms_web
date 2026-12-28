import type { HrEmployee, HrRoster, HrShift } from '@/api/generated/model';

export const DEPT_ID = '0190a0b0-0000-7000-8000-00000000d001';
export const EMP_A = '0190a0b0-0000-7000-8000-00000000e001';
export const EMP_B = '0190a0b0-0000-7000-8000-00000000e002';

export const SHIFTS: HrShift[] = [
  { id: 's-m', code: 'M', name: 'Morning', start: '08:00', end: '14:00', hours: 6, isNight: false, isOff: false, isActive: true },
  { id: 's-e', code: 'E', name: 'Evening', start: '14:00', end: '20:00', hours: 6, isNight: false, isOff: false, isActive: true },
  { id: 's-n', code: 'N', name: 'Night', start: '20:00', end: '08:00', hours: 12, isNight: true, isOff: false, isActive: true },
  { id: 's-o', code: 'OFF', name: 'Weekly off', start: '00:00', end: '00:00', hours: 0, isNight: false, isOff: true, isActive: true },
];

/** A week (Mon 04-01-2027 .. Sun 10-01-2027) for two nurses; Priya has N on Monday (saved, published). */
export function makeRoster(o: Partial<HrRoster> = {}): HrRoster {
  const days = ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-09', '2027-01-10'];
  return {
    departmentId: DEPT_ID,
    from: days[0] ?? '',
    to: days[6] ?? '',
    people: [
      {
        id: EMP_A,
        empNo: 'EMP/26-27/00001',
        name: 'Priya Joseph',
        category: 'NURSE',
        grade: 'II',
        days: days.map((date, i) => ({
          date,
          entryId: i === 0 ? 'entry-a0' : null,
          shiftCode: i === 0 ? 'N' : null,
          published: i === 0,
          changeReason: null,
          leave: null,
        })),
      },
      {
        id: EMP_B,
        empNo: 'EMP/26-27/00002',
        name: 'Anil Kumar',
        category: 'NURSE',
        grade: 'II',
        days: days.map((date) => ({ date, entryId: null, shiftCode: null, published: false, changeReason: null, leave: null })),
      },
    ],
    drafts: 0,
    violations: [],
    lastPublish: null,
    ...o,
  };
}

export function makeEmployee(o: Partial<HrEmployee> = {}): HrEmployee {
  return {
    id: EMP_A,
    empNo: 'EMP/26-27/00001',
    name: 'Priya Joseph',
    mobile: '9876543210',
    category: 'NURSE',
    status: 'OFFERED',
    department: { id: DEPT_ID, name: 'MICU' },
    designation: 'Staff Nurse',
    grade: 'II',
    joinDate: '2026-12-01',
    hasLogin: false,
    standing: { ok: false, reason: 'NO_COUNCIL_REG', detail: null },
    dob: null,
    gender: 'F',
    email: null,
    address: null,
    roles: ['NURSE'],
    confirmedOn: null,
    exitedOn: null,
    suspendReason: null,
    pan: null,
    aadhaarLast4: null,
    uan: null,
    esicNo: null,
    bankName: null,
    bankAccount: null,
    bankIfsc: null,
    bankVerified: false,
    user: null,
    doctor: null,
    onboarding: [
      { key: 'documents', label: 'Documents checked', mandatory: true, done: false, doneBy: null, doneAt: null, note: null },
      { key: 'idCard', label: 'ID card', mandatory: false, done: false, doneBy: null, doneAt: null, note: null },
    ],
    documents: [],
    credentials: [],
    privileges: [],
    events: [],
    exit: null as unknown as HrEmployee['exit'],
    ...o,
  };
}
