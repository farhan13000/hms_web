import type {
  BillingInvoiceSummary,
  BillingIpAccount,
  BillingIpChargeLine,
  BillingIpChecklist,
} from '@/api/generated/model';
import { ADMISSION_ID } from './ipd';
import { PATIENT_ID } from './patients';

export const ACCOUNT_ID = '0190a0b0-0000-7000-8000-00000000d001';
export const DRAFT_ID = '0190a0b0-0000-7000-8000-00000000d101';
const lineId = (n: number) => `0190a0b0-0000-7000-8000-0000000d${String(n).padStart(4, '0')}`;

export const makeAccount = (o: Partial<BillingIpAccount> = {}): BillingIpAccount => ({
  id: ACCOUNT_ID,
  status: 'OPEN',
  admission: {
    id: ADMISSION_ID,
    ipNo: 'IP/26-27/000101',
    status: 'ADMITTED',
    admittedAt: '2026-12-19T04:30:00.000Z',
    dischargedAt: null,
    bed: { code: 'MW-01', wardName: 'Medical Ward' },
  },
  patient: { id: PATIENT_ID, uhid: 'UHID/2026-27/000123-6', fullName: 'Ramesh Kumar' },
  corporate: null,
  insurance: null,
  package: null,
  summary: {
    charges: 340_000,
    packageIncluded: 0,
    gst: 0,
    billable: 340_000,
    companyShare: 0,
    insuranceShare: 0,
    hospitalAbsorbs: 0,
    patientShare: 340_000,
    deposits: 500_000,
    depositsLeft: 500_000,
    balance: -160_000,
  },
  groups: [
    { group: 'IPD_DAILY', amount: 300_000, included: 0, count: 4 },
    { group: 'IP_MANUAL', amount: 40_000, included: 0, count: 1 },
  ],
  deposits: [],
  refunds: [],
  invoices: [],
  finalisedAt: null,
  settledAt: null,
  creditOverrideReason: null,
  ...o,
});

export const makeLine = (n: number, o: Partial<BillingIpChargeLine> = {}): BillingIpChargeLine => ({
  chargeId: lineId(n),
  group: 'IPD_DAILY',
  sourceModule: 'IPD_DAILY',
  serviceDate: '2026-12-19',
  description: 'Bed charges',
  serviceId: null,
  qty: 1,
  rate: 100_000,
  gstRateBp: 0,
  amount: 100_000,
  includedQty: 0,
  payer: 'PATIENT',
  status: 'OPEN',
  createdAt: '2026-12-21T05:00:00.000Z',
  ...o,
});

/** Two census days of bed + nursing (posted together by one catch-up on 21-12) and a desk service on 21-12. */
export const LINES: BillingIpChargeLine[] = [
  makeLine(1, { description: 'Bed: GENERAL (19-12-2026)' }),
  makeLine(2, { description: 'Nursing (19-12-2026)', rate: 50_000, amount: 50_000 }),
  makeLine(3, { description: 'Bed: GENERAL (20-12-2026)', serviceDate: '2026-12-20' }),
  makeLine(4, {
    description: 'Nursing (20-12-2026)',
    serviceDate: '2026-12-20',
    rate: 50_000,
    amount: 50_000,
  }),
  makeLine(5, {
    group: 'IP_MANUAL',
    sourceModule: 'IP_MANUAL',
    serviceDate: '2026-12-21',
    description: 'Dressing',
    rate: 20_000,
    qty: 2,
    amount: 40_000,
  }),
];

export const makeChecklist = (o: Partial<BillingIpChecklist> = {}): BillingIpChecklist => ({
  ready: false,
  items: [
    { code: 'DISCHARGE_ADVISED', ok: true, detail: '' },
    { code: 'PHARMACY', ok: true, detail: '' },
    { code: 'DAILY_CHARGES', ok: true, detail: '' },
    { code: 'BILL_MADE', ok: false, detail: '' },
    { code: 'DISCOUNT_DECIDED', ok: true, detail: '' },
  ],
  ...o,
});

export const makeDraft = (o: Partial<BillingInvoiceSummary> = {}): BillingInvoiceSummary => ({
  id: DRAFT_ID,
  invoiceNo: null,
  kind: 'IP',
  status: 'DRAFT',
  patient: { id: PATIENT_ID, uhid: 'UHID/2026-27/000123-6', fullName: 'Ramesh Kumar' },
  customer: null,
  visitId: null,
  admissionId: ADMISSION_ID,
  corporate: null,
  payerType: null,
  totals: {
    gross: 340_000,
    discount: 0,
    taxable: 340_000,
    gst: 0,
    roundOff: 0,
    net: 340_000,
    paid: 0,
    refunded: 0,
    credited: 0,
    payerShare: 0,
    due: 340_000,
  },
  finalizedAt: null,
  cancelledAt: null,
  createdAt: '2026-12-21T06:00:00.000Z',
  ...o,
});
