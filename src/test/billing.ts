import type { BillingInvoice, BillingPayment, BillingShift } from '@/api/generated/model';
import { PATIENT_ID } from './patients';

export const INVOICE_ID = '0190a0b0-0000-7000-8000-0000000000f1';
export const LINE_ID = '0190a0b0-0000-7000-8000-0000000000f2';
export const SHIFT_ID = '0190a0b0-0000-7000-8000-0000000000f3';
export const CASHIER_ID = '0190a0b0-0000-7000-8000-0000000000f4';

/** A final bill of ₹500 (one consultation line), nothing paid yet. */
export const makeInvoice = (o: Partial<BillingInvoice> = {}): BillingInvoice => ({
  id: INVOICE_ID,
  invoiceNo: 'OP/26-27/0000001',
  kind: 'OP',
  status: 'FINAL',
  customer: null,
  patient: { id: PATIENT_ID, uhid: 'UHID/2026-27/000123-6', fullName: 'Ramesh Kumar' },
  visitId: null,
  admissionId: null,
  corporate: null,
  payerType: null,
  totals: {
    gross: 50_000,
    discount: 0,
    taxable: 50_000,
    gst: 0,
    roundOff: 0,
    net: 50_000,
    paid: 0,
    refunded: 0,
    credited: 0,
    payerShare: 0,
    due: 50_000,
  },
  finalizedAt: '2026-12-13T05:00:00.000Z',
  cancelledAt: null,
  createdAt: '2026-12-13T04:58:00.000Z',
  discount: null,
  pendingDiscount: null as unknown as BillingInvoice['pendingDiscount'],
  finalizedById: CASHIER_ID,
  cancelReason: null,
  creditNote: null,
  returnNotes: [],
  lines: [
    {
      id: LINE_ID,
      chargeId: null,
      serviceId: '0190a0b0-0000-7000-8000-0000000000f5',
      description: 'Consultation',
      hsnSac: null,
      qty: 1,
      rate: 50_000,
      taxInclusive: false,
      gross: 50_000,
      lineDiscount: 0,
      discount: 0,
      taxable: 50_000,
      gstRateBp: 0,
      gst: 0,
      amount: 50_000,
      packageIncluded: false,
      listAmount: null,
    },
  ],
  payments: [],
  refunds: [],
  ...o,
});

let receipt = 0;
export const makePayment = (o: Partial<BillingPayment> = {}): BillingPayment => ({
  id: `0190a0b0-0000-7000-8000-0000000001${String(++receipt).padStart(2, '0')}`,
  receiptNo: `RC/26-27/${String(receipt).padStart(7, '0')}`,
  kind: 'PAYMENT',
  invoiceId: INVOICE_ID,
  invoiceNo: 'OP/26-27/0000001',
  accountId: null,
  patientId: PATIENT_ID,
  mode: 'CASH',
  amount: 50_000,
  reference: null,
  shiftId: SHIFT_ID,
  status: 'CONFIRMED',
  receivedById: CASHIER_ID,
  receivedAt: '2026-12-13T05:01:00.000Z',
  refundable: 50_000,
  ...o,
});

export const makeShift = (o: Partial<BillingShift> = {}): BillingShift => ({
  id: SHIFT_ID,
  userId: CASHIER_ID,
  status: 'OPEN',
  openedAt: '2026-12-13T03:30:00.000Z',
  openingCash: 100_000,
  closedAt: null,
  expected: { CASH: 150_000, UPI: 20_000, CARD: 0, CHEQUE: 0 },
  counted: null as unknown as BillingShift['counted'],
  difference: null,
  differenceReason: null,
  approvedById: null,
  approvedAt: null,
  paymentCount: 2,
  ...o,
});
