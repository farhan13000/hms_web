import type {
  PayComponent,
  PayoutDetail,
  PayRun,
  PayRunInput,
  PaySalary,
  PaySlip,
  PaySlipSummary,
  PayTemplate,
} from '@/api/generated/model';

export const RUN_ID = '0190a0b0-0000-7000-8000-0000000f0001';
export const EMP_A = '0190a0b0-0000-7000-8000-00000000e001';
export const EMP_B = '0190a0b0-0000-7000-8000-00000000e002';
/** The payroll officer who freezes and calculates (makeUser's default id, so "me" in most tests). */
export const PREPARER = { id: '0190a0b0-0000-7000-8000-000000000001', name: 'Asha Verma' };
export const REVIEWER = { id: '0190a0b0-0000-7000-8000-000000000002', name: 'Ravi Shah' };
export const APPROVER_ID = '0190a0b0-0000-7000-8000-000000000003';

const zeroTotals = {
  headcount: 2,
  paid: 0,
  held: 0,
  gross: 0,
  deductions: 0,
  net: 0,
  employerCost: 0,
  pfEmployee: 0,
  pfEmployer: 0,
  esiEmployee: 0,
  esiEmployer: 0,
  pt: 0,
  tds: 0,
};

/** A monthly run for January 2027, frozen by Asha. */
export function makeRun(o: Partial<PayRun> = {}): PayRun {
  return {
    id: RUN_ID,
    runNo: 'PR/26-27/00001',
    type: 'MONTHLY',
    month: '2027-01',
    employee: null,
    status: 'FROZEN',
    createdBy: PREPARER,
    preparedBy: PREPARER,
    calculatedAt: null,
    reviewedBy: null,
    reviewedAt: null,
    approvedBy: null,
    approvedAt: null,
    bankFileAt: null,
    bankFile: null,
    paidOn: null,
    reopenCount: 0,
    cancelReason: null,
    totals: zeroTotals,
    skipped: [],
    missedPunches: 0,
    otPending: 0,
    credits: { pending: 0, ok: 0, failed: 0, held: 0 },
    createdAt: '2027-02-02T04:30:00.000Z',
    ...o,
  };
}

/** A run that has been calculated (totals filled), at `status`. */
export const calculatedRun = (status: PayRun['status'], o: Partial<PayRun> = {}): PayRun =>
  makeRun({
    status,
    calculatedAt: '2027-02-02T05:00:00.000Z',
    totals: { ...zeroTotals, paid: 2, gross: 9000000, deductions: 900000, net: 8100000, employerCost: 9800000 },
    ...o,
  });

export function makeInput(o: Partial<PayRunInput> = {}): PayRunInput {
  return {
    employee: { id: EMP_A, empNo: 'EMP/26-27/00001', name: 'Priya Joseph' },
    monthDays: 31,
    employedDays: 31,
    lopDays: 0,
    paidDays: 31,
    nights: 4,
    otMinutes: 300,
    otApprovedMinutes: 0,
    missedPunches: 0,
    bankVerified: true,
    skipReason: null,
    ...o,
  };
}

export function makeSlipSummary(o: Partial<PaySlipSummary> = {}): PaySlipSummary {
  return {
    id: 'slip-a',
    slipNo: 'PS/26-27/00001',
    employee: { id: EMP_A, empNo: 'EMP/26-27/00001', name: 'Priya Joseph' },
    gross: 5000000,
    deductions: 500000,
    net: 4500000,
    employerCost: 5400000,
    tds: 100000,
    hold: null,
    credit: 'PENDING',
    creditNote: null,
    lastNet: null,
    changeBp: null,
    ...o,
  };
}

export const SLIP_B = makeSlipSummary({
  id: 'slip-b',
  slipNo: 'PS/26-27/00002',
  employee: { id: EMP_B, empNo: 'EMP/26-27/00002', name: 'Anil Kumar' },
  gross: 4000000,
  deductions: 400000,
  net: 3600000,
});

export function makeSlip(o: Partial<PaySlip> = {}): PaySlip {
  return {
    ...makeSlipSummary({ credit: 'OK' }),
    run: { id: RUN_ID, runNo: 'PR/26-27/00001', month: '2027-01', type: 'MONTHLY', status: 'PAID' },
    lines: [
      { code: 'BASIC', name: 'Basic', kind: 'EARNING', amount: 2500000 },
      { code: 'HRA', name: 'House rent', kind: 'EARNING', amount: 2500000 },
      { code: 'PF', name: 'Provident fund', kind: 'DEDUCTION', amount: 180000 },
      { code: 'PF_ER', name: 'PF (employer)', kind: 'EMPLOYER', amount: 180000 },
    ],
    taxable: 5000000,
    pfWages: 2500000,
    esiWages: 0,
    pt: 20000,
    ncpDays: 0,
    tdsWorking: { regime: 'NEW', annualTax: 1200000, monthsLeft: 3, tds: 100000 },
    pdf: { url: 'https://files.test/ps.pdf', name: 'ps.pdf' },
    ...o,
  };
}

export const COMPONENTS: PayComponent[] = [
  {
    id: 'pc-basic',
    code: 'BASIC',
    name: 'Basic',
    kind: 'EARNING',
    formula: 'CTC*0.5',
    prorate: true,
    isWage: true,
    esiWage: true,
    taxable: true,
    taxTag: 'NONE',
    sortOrder: 1,
    isActive: true,
  },
];

export const TEMPLATES: PayTemplate[] = [{ id: 'pt-std', code: 'STANDARD', name: 'Standard', components: ['BASIC'], isActive: true }];

export function makeSalary(o: Partial<PaySalary> = {}): PaySalary {
  return {
    id: 'sal-1',
    employee: { id: EMP_A, empNo: 'EMP/26-27/00001', name: 'Priya Joseph' },
    effectiveFrom: '2027-01',
    template: { id: 'pt-std', code: 'STANDARD', name: 'Standard' },
    ctcAnnual: 60000000,
    amounts: {},
    pfApplicable: true,
    pfBasis: 'CEILING',
    esiApplicable: false,
    ptApplicable: true,
    status: 'PROPOSED',
    note: null,
    proposedBy: REVIEWER,
    decidedBy: null,
    decidedAt: null,
    decisionNote: null,
    current: false,
    arrears: [],
    createdAt: '2027-01-20T04:30:00.000Z',
    ...o,
  };
}

export function makePayout(o: Partial<PayoutDetail> = {}): PayoutDetail {
  return {
    id: 'po-1',
    payoutNo: 'DP/26-27/00001',
    month: '2027-01',
    doctor: { id: 'doc-1', name: 'Dr. Meera Rao' },
    contract: { id: 'ct-1', model: 'FFS', basis: 'BILLED', employeeId: null },
    gross: 1000000,
    tds: 100000,
    net: 900000,
    status: 'DRAFT',
    preparedBy: REVIEWER,
    approvedBy: null,
    approvedAt: null,
    holdReason: null,
    paidOn: null,
    utr: null,
    cancelReason: null,
    lineCount: 2,
    createdAt: '2027-02-01T04:30:00.000Z',
    lines: [
      { id: 'pl-1', kind: 'SERVICE', billLineId: 'bl-1', invoiceNo: 'INV/26-27/00010', serviceId: 's-1', description: 'OPD consultation', base: 1200000, amount: 1200000 },
      { id: 'pl-2', kind: 'SERVICE', billLineId: 'bl-2', invoiceNo: 'INV/26-27/00011', serviceId: 's-1', description: 'Refund: OPD consultation', base: -200000, amount: -200000 },
    ],
    ...o,
  };
}
