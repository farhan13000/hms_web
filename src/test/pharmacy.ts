import type { PharmacySale, PharmacySaleQuote } from '@/api/generated/model';
import { INVOICE_ID } from './billing';
import { BATCH_ID, ITEM_ID, USER_ID } from './stock';

export const SALE_ID = '0190a0b0-0000-7000-8000-0000000000c1';
export const SALE_LINE_ID = '0190a0b0-0000-7000-8000-0000000000c2';

/** What a quote of `qty` units of Paracetamol at ₹2.00 MRP (12 % GST inside) comes to. */
export const makeQuote = (qty = 1, o: Partial<PharmacySaleQuote> = {}): PharmacySaleQuote => {
  const amount = 200 * qty;
  const taxable = Math.round((amount * 10_000) / 11_200);
  const net = Math.round(amount / 100) * 100;
  return {
    lines: [
      {
        lineIndex: 0,
        itemId: ITEM_ID,
        itemName: 'Paracetamol',
        schedule: 'NONE',
        batchId: BATCH_ID,
        batchNo: 'B7',
        expiry: '2028-06-30',
        qty,
        rate: 200,
        mrp: 200,
        gstRateBp: 1200,
        taxable,
        gst: amount - taxable,
        amount,
      },
    ],
    totals: { gross: amount, taxable, gst: amount - taxable, roundOff: net - amount, net },
    needsRx: false,
    ...o,
  };
};

export const makeSale = (o: Partial<PharmacySale> = {}): PharmacySale => ({
  id: SALE_ID,
  invoiceId: INVOICE_ID,
  invoiceNo: 'PH/26-27/0000007',
  status: 'COMPLETED',
  patient: null,
  customer: { name: 'Sunita Devi', mobile: null },
  total: 400,
  soldById: USER_ID,
  createdAt: '2026-12-14T05:00:00.000Z',
  prescriber: null,
  cancelReason: null,
  cancelledAt: null,
  lines: [
    {
      id: SALE_LINE_ID,
      itemId: ITEM_ID,
      itemName: 'Paracetamol 500 mg',
      schedule: 'NONE',
      batchId: BATCH_ID,
      batchNo: 'B7',
      expiry: '2028-06-30',
      qty: 2,
      rate: 200,
      mrp: 200,
      gstRateBp: 1200,
      amount: 400,
      returnedQty: 0,
      dosage: '1-0-1 खाने के बाद',
      invoiceLineId: '0190a0b0-0000-7000-8000-0000000000c3',
    },
  ],
  returns: [],
  returnableUntil: '2026-12-21',
  ...o,
});
