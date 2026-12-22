import type {
  InsuranceAccountInsurance,
  InsuranceAccountSplit,
  InsuranceClaim,
  InsurancePayer,
  InsurancePreauth,
  ListPreauths200Item,
} from '@/api/generated/model';
import { ACCOUNT_ID } from './ipBilling';
import { PATIENT_ID } from './patients';

export const PAYER_ID = '0190a0b0-0000-7000-8000-00000000e001';
export const PREAUTH_ID = '0190a0b0-0000-7000-8000-00000000e101';
export const CLAIM_ID = '0190a0b0-0000-7000-8000-00000000e201';
const ACTOR = { id: '0190a0b0-0000-7000-8000-00000000e301', name: 'Desk User' };

export const makePayer = (o: Partial<InsurancePayer> = {}): InsurancePayer => ({
  id: PAYER_ID,
  code: 'STAR',
  name: 'Star Health',
  type: 'INSURER',
  channel: 'PORTAL',
  gstin: null,
  claimDays: 30,
  tdsBp: 1_000,
  preauthDocs: ['ID_PROOF', 'POLICY_CARD'],
  claimDocs: ['DISCHARGE_SUMMARY', 'FINAL_BILL'],
  isActive: true,
  ...o,
});

export const makePreauth = (o: Partial<InsurancePreauth> = {}): InsurancePreauth => ({
  id: PREAUTH_ID,
  accountId: ACCOUNT_ID,
  status: 'SENT',
  payerRef: null,
  icd10: 'K35.8',
  procedure: 'Appendectomy',
  estimate: 5_000_000,
  approved: 0,
  queryFrom: null,
  missingDocs: [],
  events: [],
  createdAt: '2026-12-20T04:30:00.000Z',
  ...o,
});

export const makeListItem = (n: number, o: Partial<ListPreauths200Item> = {}): ListPreauths200Item => ({
  ...makePreauth({ id: `0190a0b0-0000-7000-8000-0000000e${String(n).padStart(4, '0')}` }),
  patient: { id: PATIENT_ID, uhid: `UHID/2026-27/00012${n}`, fullName: `Patient ${n}` },
  payer: { id: PAYER_ID, code: 'STAR', name: 'Star Health', type: 'INSURER' },
  ...o,
});

export const POLICY = {
  id: '0190a0b0-0000-7000-8000-00000000e401',
  payer: { id: PAYER_ID, code: 'STAR', name: 'Star Health', type: 'INSURER' as const },
  tpa: null,
  policyNo: 'P-778899',
  memberId: null,
  holderName: null,
  validFrom: null,
  validTo: null,
  sumInsured: 50_000_000,
  roomRentCap: 300_000,
  proportionate: true,
  copayBp: 1_000,
  cashless: true,
  exclusions: [],
  eligibilityNotes: null,
} as unknown as NonNullable<InsuranceAccountInsurance['policy']>;

export const makeInsurance = (o: Partial<InsuranceAccountInsurance> = {}): InsuranceAccountInsurance => ({
  accountId: ACCOUNT_ID,
  policy: POLICY,
  preauths: [],
  documents: [],
  claims: [],
  ...o,
});

/** Room 5,000/day against a 3,000 cap: the API's worked numbers, shown as they come. */
export const makeSplit = (o: Partial<InsuranceAccountSplit> = {}): InsuranceAccountSplit => ({
  accountId: ACCOUNT_ID,
  payer: { id: PAYER_ID, code: 'STAR', name: 'Star Health', type: 'INSURER' },
  cashless: true,
  packageScheme: false,
  billable: 340_000,
  split: {
    total: 340_000,
    excluded: 0,
    roomDifference: 60_000,
    ratioBp: 6_000,
    proportionateDeduction: 16_000,
    copay: 26_400,
    admissible: 237_600,
    overLimit: 0,
    payer: 237_600,
    patient: 102_400,
  },
  packageAmount: 0,
  insuranceShare: 237_600,
  hospitalAbsorbs: 0,
  patientShare: 102_400,
  approved: 250_000,
  enhancementDue: true,
  ...o,
});

export const makeClaim = (o: Partial<InsuranceClaim> = {}): InsuranceClaim => ({
  id: CLAIM_ID,
  claimNo: 'CLM/26-27/000001',
  accountId: ACCOUNT_ID,
  invoiceId: '0190a0b0-0000-7000-8000-00000000e501',
  invoiceNo: 'IPB/26-27/000001',
  patient: { id: PATIENT_ID, uhid: 'UHID/2026-27/000123-6', fullName: 'Ramesh Kumar' },
  payer: { id: PAYER_ID, code: 'STAR', name: 'Star Health', type: 'INSURER' },
  status: 'SUBMITTED',
  expected: 1_000_000,
  absorbed: 0,
  settled: 0,
  tds: 0,
  writtenOff: 0,
  recovered: 0,
  outstanding: 1_000_000,
  payerRef: 'CL-1',
  dueBy: '2027-01-20',
  overdue: false,
  submittedAt: '2026-12-22T05:00:00.000Z',
  createdAt: '2026-12-21T05:00:00.000Z',
  queryFrom: null,
  missingDocs: [],
  events: [
    {
      action: 'submit',
      fromStatus: 'DRAFT',
      toStatus: 'SUBMITTED',
      amount: null,
      note: null,
      actor: ACTOR,
      at: '2026-12-22T05:00:00.000Z',
    },
  ],
  settlements: [],
  ...o,
});
