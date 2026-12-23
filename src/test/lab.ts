// Fixtures for the lab screens (W15): order items with results, worklist and authorise rows, the catalog.
import type {
  LabAuthoriseRow,
  LabCatalogItem,
  LabOrderItem,
  LabOrderSummary,
  LabResult,
  LabWorklistRow,
} from '@/api/generated/model';
import { PATIENT_ID } from './patients';

const TECH = { id: '0190a0b0-0000-7000-8000-00000000e001', name: 'Ravi Lab' };
export const ORDER_ID = '0190a0b0-0000-7000-8000-00000000e100';
export const SAMPLE_ID = '0190a0b0-0000-7000-8000-00000000e200';
export const LAB_PATIENT = {
  id: PATIENT_ID,
  uhid: 'HMS-000123',
  fullName: 'Meena Rao',
  gender: 'F',
  ageYears: 42,
};

export const makeResult = (id: string, o: Partial<LabResult> = {}): LabResult => ({
  id,
  version: 1,
  value: 13.2,
  qualifier: null,
  text: null,
  display: '13.2',
  unit: 'g/dL',
  flag: 'N',
  critical: false,
  refLow: 12,
  refHigh: 15,
  refText: null,
  deltaPrev: null,
  deltaFail: false,
  dilution: null,
  analyzerId: null,
  comment: null,
  status: 'VERIFIED',
  enteredBy: TECH,
  enteredAt: '2026-12-23T04:00:00.000Z',
  verifiedBy: TECH,
  verifiedAt: '2026-12-23T04:05:00.000Z',
  authorisedBy: null,
  authorisedAt: null,
  amendReason: null,
  criticalCalled: false,
  hidden: false,
  ...o,
});

export const makeItem = (
  id: string,
  code: string,
  o: Partial<Omit<LabOrderItem, 'result'>> & { result?: LabResult | null } = {},
): LabOrderItem => ({
  id,
  lineId: `line-${id}`,
  test: {
    id: `test-${code}`,
    code,
    name: code === 'HB' ? 'Haemoglobin' : code === 'WBC' ? 'WBC count' : code === 'PLT' ? 'Platelets' : code,
    department: 'HAEM',
    unit: 'g/dL',
    resultType: 'NUMERIC',
    options: [],
    decimals: 1,
  },
  status: 'RECEIVED',
  sampleId: SAMPLE_ID,
  sampleNo: 'L261223-0001',
  recollectOfId: null,
  cancelReason: null,
  collectedAt: null,
  receivedAt: null,
  resultedAt: null,
  verifiedAt: null,
  authorisedAt: null,
  tat: { orderToReportMin: null, receiptToReportMin: null, targetMin: 240, breached: false },
  ...o,
  // the API sends null until a result is entered (the generated type cannot say so)
  result: (o.result ?? null) as LabOrderItem['result'],
});

export const makeWorklistRow = (item: LabOrderItem): LabWorklistRow => ({
  orderId: ORDER_ID,
  orderNo: 'LO/2026-27/000001',
  priority: 'ROUTINE',
  patient: LAB_PATIENT,
  sampleNo: item.sampleNo,
  item,
  previous: null,
  qcLocked: false,
});

export const makeAuthoriseRow = (
  items: LabOrderItem[],
  o: Partial<LabAuthoriseRow> = {},
): LabAuthoriseRow => ({
  orderId: ORDER_ID,
  orderNo: 'LO/2026-27/000001',
  priority: 'ROUTINE',
  patient: LAB_PATIENT,
  critical: false,
  abnormal: false,
  items,
  ...o,
});

export const makeCatalogItem = (
  code: string,
  name: string,
  o: Partial<LabCatalogItem> = {},
): LabCatalogItem => ({
  kind: 'TEST',
  id: `cat-${code}`,
  code,
  name,
  department: 'HAEM',
  rate: 25_000,
  tests: 1,
  ...o,
});

export const makeOrderSummary = (o: Partial<LabOrderSummary> = {}): LabOrderSummary => ({
  id: ORDER_ID,
  orderNo: 'LO/2026-27/000001',
  source: 'OPD',
  patient: LAB_PATIENT,
  bed: null,
  priority: 'ROUTINE',
  createdAt: '2026-12-23T03:00:00.000Z',
  tests: [{ code: 'CBC', status: 'ORDERED' }],
  pending: 1,
  ...o,
});
