// The doctor's order form (W11): its shape, the request body and the inpatient frequency check. No React here.
import type { TFunction } from 'i18next';
import { z } from 'zod';
import type { EmrCreateOrder } from '@/api/generated/model';
import { isFrequency, ROUTES, TIMINGS } from '@/features/emr/consult';

export const CATEGORIES = ['MEDICATION', 'LAB', 'RADIOLOGY', 'PROCEDURE', 'DIET', 'NURSING'] as const;
export type Category = (typeof CATEGORIES)[number];
/** Ward frequencies: the OPD ones plus "every N hours" and a one-time STAT dose. */
export const IP_FREQUENCY_CHIPS = [
  '1-0-1',
  '1-1-1',
  '1-0-0',
  '0-0-1',
  'BD',
  'TDS',
  'QID',
  'Q6H',
  'Q8H',
  'STAT',
  'SOS',
] as const;
const EVERY = /^Q(1|2|3|4|6|8|12|24)H$/;

/** Can the API read this ward frequency? (1-0-1, BD, TDS, Q6H, STAT, SOS …) Only a screen check; the API decides. */
export const isIpFrequency = (v: string) =>
  isFrequency(v) || EVERY.test(v.trim().toUpperCase().replace(/\s+/g, ''));

export const orderSchema = z
  .object({
    category: z.enum(CATEGORIES),
    priority: z.enum(['ROUTINE', 'URGENT', 'STAT']),
    note: z.string().trim().max(1000),
    // medication
    stockItemId: z.string().nullable(),
    drugName: z.string().trim().max(200),
    genericName: z.string().trim().max(200),
    dose: z.string().trim(),
    doseUnit: z.string().trim().max(20),
    route: z.enum(ROUTES),
    frequency: z.string().trim().max(20),
    prn: z.boolean(),
    timing: z.enum(TIMINGS),
    durationDays: z.string().trim(),
    instructions: z.string().trim().max(500),
    // everything else
    title: z.string().trim().max(300),
    code: z.string().trim().max(40),
    vitals: z.boolean(),
    everyHours: z.string().trim(),
  })
  .superRefine((v, ctx) => {
    const need = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (v.category === 'MEDICATION') {
      if (!v.drugName) need('drugName', 'ward.orders.e.drug');
      if (!(Number(v.dose) > 0)) need('dose', 'ward.orders.e.dose');
      if (!v.doseUnit) need('doseUnit', 'ward.orders.e.unit');
      if (!isIpFrequency(v.frequency)) need('frequency', 'ward.orders.e.frequency');
      if (v.durationDays && !/^\d{1,3}$/.test(v.durationDays)) need('durationDays', 'ward.orders.e.days');
    } else {
      if (!v.title) need('title', 'ward.orders.e.title');
      if (v.category === 'NURSING' && v.vitals) {
        const h = Number(v.everyHours);
        if (!Number.isInteger(h) || h < 1 || h > 24) need('everyHours', 'ward.orders.e.everyHours');
      }
    }
  });
export type OrderValues = z.infer<typeof orderSchema>;

export const emptyOrder = (category: Category = 'MEDICATION'): OrderValues => ({
  category,
  priority: 'ROUTINE',
  note: '',
  stockItemId: null,
  drugName: '',
  genericName: '',
  dose: '',
  doseUnit: 'tab',
  route: 'ORAL',
  frequency: '',
  prn: false,
  timing: 'AFTER_FOOD',
  durationDays: '',
  instructions: '',
  title: '',
  code: '',
  vitals: false,
  everyHours: '',
});

/** The request body for the form's category; SOS always means "as needed". */
export function orderBody(v: OrderValues): EmrCreateOrder {
  const base = { priority: v.priority, note: v.note };
  if (v.category === 'MEDICATION') {
    const frequency = v.frequency.trim().toUpperCase().replace(/\s+/g, '');
    return {
      category: 'MEDICATION',
      ...base,
      medication: {
        stockItemId: v.stockItemId,
        drugName: v.drugName,
        genericName: v.genericName || v.drugName,
        dose: Number(v.dose),
        doseUnit: v.doseUnit,
        route: v.route,
        frequency,
        prn: v.prn || frequency === 'SOS',
        timing: v.timing,
        durationDays: v.durationDays ? Number(v.durationDays) : null,
        instructions: v.instructions,
      },
    };
  }
  if (v.category === 'NURSING') {
    return {
      category: 'NURSING',
      ...base,
      title: v.title,
      code: v.vitals ? 'VITALS' : v.code || null,
      everyHours: v.vitals ? Number(v.everyHours) : null,
    };
  }
  return { category: v.category, ...base, title: v.title, code: v.code || null };
}

/** "Paracetamol 650 mg · 1 tab ORAL 1-0-1 × 5 d" style line for an order. */
export function orderLine(
  t: TFunction,
  o: {
    title: string;
    everyHours: number | null;
    medication: {
      dose: number;
      doseUnit: string;
      route: string;
      frequency: string;
      durationDays: number | null;
      prn: boolean;
    } | null;
  },
): string {
  if (!o.medication)
    return o.everyHours ? `${o.title} · ${t('ward.orders.everyH', { h: o.everyHours })}` : o.title;
  const m = o.medication;
  const days = m.durationDays ? ` × ${t('ward.orders.days', { count: m.durationDays })}` : '';
  return `${m.dose} ${m.doseUnit} · ${m.route} · ${m.frequency}${m.prn ? ` (${t('ward.mar.prn')})` : ''}${days}`;
}
