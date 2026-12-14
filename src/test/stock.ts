import type { StockGrn, StockItem, StockSupplier } from '@/api/generated/model';

export const ITEM_ID = '0190a0b0-0000-7000-8000-0000000000a1';
export const ITEM2_ID = '0190a0b0-0000-7000-8000-0000000000a2';
export const SUPPLIER_ID = '0190a0b0-0000-7000-8000-0000000000a3';
export const GRN_ID = '0190a0b0-0000-7000-8000-0000000000a4';
export const BATCH_ID = '0190a0b0-0000-7000-8000-0000000000a5';
export const USER_ID = '0190a0b0-0000-7000-8000-000000000001';

export const makeItem = (o: Partial<StockItem> = {}): StockItem => ({
  id: ITEM_ID,
  code: 'PCM500',
  name: 'Paracetamol',
  genericName: 'Paracetamol',
  form: 'Tablet',
  strength: '500 mg',
  manufacturer: null,
  schedule: 'NONE',
  hsn: '3004',
  gstRateBp: 1200,
  packSize: 10,
  unit: 'tablet',
  barcode: '8901234567890',
  reorderLevel: 100,
  isActive: true,
  createdAt: '2026-12-13T04:00:00.000Z',
  updatedAt: '2026-12-13T04:00:00.000Z',
  ...o,
});

export const makeSupplier = (o: Partial<StockSupplier> = {}): StockSupplier => ({
  id: SUPPLIER_ID,
  name: 'Sharma Pharma Distributors',
  gstin: '09ABCDE1234F1Z5',
  drugLicenceNo: 'UP-20B-1234',
  contactName: null,
  phone: null,
  email: null,
  address: null,
  isActive: true,
  createdAt: '2026-12-13T04:00:00.000Z',
  ...o,
});

/** A draft GRN of one line: 100 tablets at ₹1.00 + 12 % GST = ₹112.00. */
export const makeGrn = (o: Partial<StockGrn> = {}): StockGrn => ({
  id: GRN_ID,
  grnNo: null,
  supplier: { id: SUPPLIER_ID, name: 'Sharma Pharma Distributors' },
  invoiceNo: 'SP-778',
  invoiceDate: '2026-12-10',
  status: 'DRAFT',
  taxable: 10_000,
  gst: 1_200,
  total: 11_200,
  note: null,
  createdById: USER_ID,
  finalizedAt: null,
  cancelReason: null,
  createdAt: '2026-12-13T04:00:00.000Z',
  lines: [
    {
      id: '0190a0b0-0000-7000-8000-0000000000b1',
      itemId: ITEM_ID,
      itemName: 'Paracetamol 500 mg',
      batchNo: 'B1',
      expiry: '2028-06-30',
      qty: 100,
      freeQty: 0,
      rate: 100,
      mrp: 200,
      gstRateBp: 1200,
      taxable: 10_000,
      gst: 1_200,
      amount: 11_200,
      batchId: null,
    },
  ],
  ...o,
});

export const page = <T>(items: T[]) => ({ items, total: items.length, page: 1, pageSize: 100 });
