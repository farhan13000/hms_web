import type { PharmacyIndent, PharmacyIpOrder, PharmacyIpReturn } from '@/api/generated/model';
import { ADMISSION_ID, WARD_ID } from './ipd';
import { PATIENT_ID } from './patients';

export const ORDER_ID = '0190a0b0-0000-7000-8000-00000000d001';
export const INDENT_ID = '0190a0b0-0000-7000-8000-00000000d101';
export const PICK_ID = '0190a0b0-0000-7000-8000-00000000d201';
export const PICK2_ID = '0190a0b0-0000-7000-8000-00000000d202';
export const RETURN_ID = '0190a0b0-0000-7000-8000-00000000d301';
const ITEM_ID = '0190a0b0-0000-7000-8000-00000000d401';
const now = () => new Date().toISOString();
const person = { id: '0190a0b0-0000-7000-8000-000000000009', name: 'Pooja Pharmacist' };
const doctor = { id: '0190a0b0-0000-7000-8000-000000000010', name: 'Dr. Meera Rao' };
const patient = { id: PATIENT_ID, uhid: 'UHID/2026-27/000123-6', name: 'Ramesh Kumar' };

export const ceftriaxone = {
  id: ITEM_ID,
  code: 'CEF1G',
  name: 'Ceftriaxone 1g inj',
  unit: 'vial',
  schedule: 'H' as const,
  barcode: '8900000000011',
};

/** The API sends `review: null` before verification; the generated type does not say so (a nullable $ref). */
const NO_REVIEW = null as unknown as PharmacyIpOrder['review'];

export const ipOrder = (
  o: Omit<Partial<PharmacyIpOrder>, 'order'> & { order?: Partial<PharmacyIpOrder['order']> } = {},
): PharmacyIpOrder => {
  const { order, ...rest } = o;
  return {
    order: {
      id: ORDER_ID,
      orderNo: 'ORD/2026-27/000001',
      title: 'Ceftriaxone',
      drugName: 'Ceftriaxone 1g',
      genericName: 'Ceftriaxone',
      dose: 1,
      doseUnit: 'g',
      route: 'IV',
      frequency: 'BD',
      prn: false,
      highRisk: false,
      priority: 'STAT',
      status: 'ACTIVE',
      durationDays: 5,
      instructions: '',
      warnings: [],
      orderedBy: doctor,
      orderedAt: now(),
      ...order,
    },
    admission: {
      id: ADMISSION_ID,
      ipNo: 'IP/2026-27/000001',
      ward: { id: WARD_ID, code: 'MW', name: 'Medical Ward' },
      bedCode: 'MW-01',
    },
    patient,
    item: ceftriaxone,
    review: NO_REVIEW,
    issuedUnits: 0,
    waitingMinutes: 34,
    escalate: true,
    overTarget: true,
    afterCutoff: false,
    ...rest,
  };
};

export const verified = (o: Parameters<typeof ipOrder>[0] = {}) =>
  ipOrder({
    review: {
      orderId: ORDER_ID,
      status: 'VERIFIED',
      item: ceftriaxone,
      unitsPerDose: 1,
      note: '',
      queryText: null,
      answerText: null,
      answeredBy: null,
      answeredAt: null,
      reviewedBy: person,
      reviewedAt: now(),
    },
    ...o,
  });

export const makeIndent = (o: Partial<PharmacyIndent> = {}): PharmacyIndent => ({
  id: INDENT_ID,
  indentNo: 'IND/2026-27/000007',
  type: 'PATIENT',
  status: 'PICKED',
  priority: 'STAT',
  fromStore: { id: 's-main', code: 'MAIN', name: 'Main store' },
  toStore: null,
  ward: { id: WARD_ID, code: 'MW', name: 'Medical Ward' },
  admission: { id: ADMISSION_ID, ipNo: 'IP/2026-27/000001' },
  patient,
  cartFillDate: null,
  note: '',
  raisedBy: person,
  raisedAt: now(),
  pickedBy: person,
  pickedAt: now(),
  checkedBy: null,
  checkedAt: null,
  dispatchedBy: null,
  dispatchedAt: null,
  witness: null,
  receivedBy: null,
  receivedAt: null,
  cancelReason: null,
  discrepancy: false,
  lines: [
    {
      id: 'line-1',
      item: ceftriaxone,
      orderId: ORDER_ID,
      qty: 3,
      picks: [
        {
          id: PICK_ID,
          batchId: 'b-1',
          batchNo: 'CF2401',
          expiry: '2027-12-31',
          qty: 2,
          receivedQty: null,
          resolution: null,
          resolveReason: null,
          returnedQty: 0,
        },
        {
          id: PICK2_ID,
          batchId: 'b-2',
          batchNo: 'CF2402',
          expiry: '2028-03-31',
          qty: 1,
          receivedQty: null,
          resolution: null,
          resolveReason: null,
          returnedQty: 0,
        },
      ],
    },
  ],
  ...o,
});

export const makeReturn = (o: Partial<PharmacyIpReturn> = {}): PharmacyIpReturn => ({
  id: RETURN_ID,
  returnNo: 'RET/2026-27/000002',
  kind: 'WARD',
  status: 'REQUESTED',
  admission: { id: ADMISSION_ID, ipNo: 'IP/2026-27/000001' },
  patient,
  reason: 'Changed to oral',
  requestedBy: { id: 'n-1', name: 'Nurse Anita' },
  requestedAt: now(),
  decidedBy: null,
  decidedAt: null,
  rejectReason: null,
  credit: 0,
  lines: [
    {
      id: 'rl-1',
      pickId: PICK_ID,
      item: ceftriaxone,
      batchId: 'b-1',
      batchNo: 'CF2401',
      qty: 2,
      acceptedQty: null,
      condition: null,
    },
  ],
  ...o,
});
