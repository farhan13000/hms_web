import type { MaterialsIndent, PurchaseOrder, PurchaseRequisition, Rfq, VendorInvoice } from '@/api/generated/model';

export const ME = '0190a0b0-0000-7000-8000-000000000001';
export const OTHER = '0190a0b0-0000-7000-8000-0000000000aa';
export const PO_ID = '0190a0b0-0000-7000-8000-00000000a001';
export const RFQ_ID = '0190a0b0-0000-7000-8000-00000000b001';
export const INV_ID = '0190a0b0-0000-7000-8000-00000000c001';
export const VENDOR = { id: '0190a0b0-0000-7000-8000-00000000d001', name: 'Shree Surgicals' };
export const VENDOR2 = { id: '0190a0b0-0000-7000-8000-00000000d002', name: 'Medline India' };
const ITEM = { id: '0190a0b0-0000-7000-8000-00000000e001', code: 'SUR-0001', name: 'Surgical gloves 7.5', unit: 'PAIR' };

export const makePr = (o: Partial<PurchaseRequisition> = {}): PurchaseRequisition => ({
  id: '0190a0b0-0000-7000-8000-00000000f001',
  prNo: 'PR-2026-0001',
  source: 'MANUAL',
  urgency: 'ROUTINE',
  storeId: null,
  departmentId: null,
  justification: 'Monthly OT consumption',
  status: 'SUBMITTED',
  estValue: 4_500_00,
  required: { level: 1, label: 'Store manager' },
  requestedBy: { id: OTHER, name: 'Ravi Kumar' },
  decidedBy: null,
  decidedAt: null,
  decisionReason: null,
  createdAt: '2026-12-24T05:00:00.000Z',
  lines: [
    { id: 'l1', item: { ...ITEM, category: 'SURGICAL' }, qty: 100, estRate: 45_00, estValue: 4_500_00, route: 'SINGLE_QUOTE', contractId: null, orderedQty: 0, note: null },
  ],
  ...o,
});

export const makePo = (o: Partial<PurchaseOrder> = {}): PurchaseOrder => ({
  id: PO_ID,
  poNo: 'PO-2026-0001',
  version: 1,
  vendor: VENDOR,
  type: 'STANDARD',
  status: 'DRAFT',
  store: { id: 's1', name: 'Central store' },
  prId: null,
  rfqId: null,
  paymentTermsDays: 30,
  deliveryBy: null,
  taxable: 4_500_00,
  gst: 540_00,
  total: 5_040_00,
  required: { level: 1, label: 'Store manager' },
  note: null,
  createdBy: { id: OTHER, name: 'Ravi Kumar' },
  approvedBy: null,
  approvedAt: null,
  sentAt: null,
  acknowledgedAt: null,
  closedAt: null,
  cancelReason: null,
  createdAt: '2026-12-24T06:00:00.000Z',
  lines: [
    {
      id: 'pl1',
      lineNo: 1,
      item: { ...ITEM, tracking: 'BATCH_EXPIRY' },
      qty: 100,
      rate: 45_00,
      gstRateBp: 1200,
      taxable: 4_500_00,
      gst: 540_00,
      amount: 5_040_00,
      receivedQty: 0,
      invoicedQty: 0,
      balance: 100,
      prLineId: null,
      contractId: null,
    },
  ],
  revisions: [],
  grns: [],
  ...o,
});

export const makeRfq = (o: Partial<Rfq> = {}): Rfq => ({
  id: RFQ_ID,
  rfqNo: 'RFQ-2026-0001',
  title: 'Gloves for OT',
  closesAt: '2099-01-01T05:30:00.000Z',
  status: 'OPEN',
  sealed: true,
  vendors: [VENDOR, VENDOR2],
  lines: [{ id: 'rl1', item: ITEM, qty: 100, spec: null, prLineId: null }],
  quotesReceived: 0,
  quotes: null,
  openedAt: null,
  awardedVendor: null,
  deviationReason: null,
  createdAt: '2026-12-24T06:00:00.000Z',
  ...o,
});

export const makeInvoice = (o: Partial<VendorInvoice> = {}): VendorInvoice => ({
  id: INV_ID,
  vendor: VENDOR,
  invoiceNo: 'SS/889',
  invoiceDate: '2026-12-24',
  irn: null,
  po: { id: PO_ID, poNo: 'PO-2026-0001' },
  status: 'EXCEPTION',
  matchResult: 'RATE_DIFF',
  taxable: 4_800_00,
  gst: 576_00,
  total: 5_376_00,
  dueDate: '2027-01-23',
  isMsme: true,
  overrideReason: null,
  approvedBy: null,
  approvedAt: null,
  paidOn: null,
  utr: null,
  erpVoucher: null,
  cancelReason: null,
  createdAt: '2026-12-24T09:00:00.000Z',
  lines: [
    { id: 'il1', poLineId: 'pl1', item: ITEM, qty: 100, rate: 48_00, gstRateBp: 1200, amount: 5_376_00, poRate: 45_00, poGstRateBp: 1200, result: 'RATE_DIFF', detail: 'Billed ₹48.00, PO ₹45.00' },
  ],
  ...o,
});

export const INDENT_ID = '0190a0b0-0000-7000-8000-00000000a101';

export const makeIndent = (o: Partial<MaterialsIndent> = {}): MaterialsIndent => ({
  id: INDENT_ID,
  indentNo: 'IND-2026-0001',
  toStore: { id: 'ot', name: 'OT store' },
  fromStore: { id: 's1', name: 'Central store' },
  urgency: 'ROUTINE',
  status: 'RAISED',
  note: null,
  raisedBy: { id: OTHER, name: 'Sister Mary' },
  approvedBy: null,
  approvedAt: null,
  rejectReason: null,
  createdAt: '2026-12-24T04:00:00.000Z',
  lines: [{ id: 'il1', item: { ...ITEM }, qty: 50, approvedQty: null, issuedQty: 0, receivedQty: 0, backorder: 0 }],
  issues: [],
  ...o,
});
