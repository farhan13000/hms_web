/** Form schemas of the lab screens (kept apart from the components for fast refresh). Messages are i18n keys. */
import { z } from 'zod';

/** The call about a critical result: who was told, and that they read the value back (BR-08). */
export const criticalCallSchema = z.object({
  informedTo: z.string().trim().min(2, 'lab.errors.form.name').max(120),
  role: z.string().trim().min(2, 'lab.errors.form.role').max(60),
  phone: z
    .string()
    .trim()
    .max(20)
    .refine((v) => v === '' || /^[0-9+\- ]{6,20}$/.test(v), 'lab.errors.form.phone'),
  readBack: z.boolean().refine((v) => v, 'lab.critical.readBackRequired'),
  note: z.string().trim().max(500),
});
export type CriticalCallForm = z.infer<typeof criticalCallSchema>;

/** A reason of at least 3 characters (not collected, cancel, send back, amend). */
export const reasonSchema = z.string().trim().min(3, 'lab.errors.form.reason').max(500);

/** The QC material form (Levey-Jennings target mean and SD). */
export const qcMaterialSchema = z.object({
  analyzerId: z.string().min(1, 'lab.errors.form.required'),
  testId: z.string().min(1, 'lab.errors.form.required'),
  lot: z.string().trim().min(1, 'lab.errors.form.required').max(40),
  level: z.enum(['1', '2', '3']),
  expiry: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/, 'lab.errors.form.date'),
  mean: z
    .string()
    .trim()
    .refine((v) => v !== '' && Number.isFinite(Number(v)), 'lab.errors.form.number'),
  sd: z
    .string()
    .trim()
    .refine((v) => Number(v) > 0, 'lab.errors.form.positive'),
});
export type QcMaterialForm = z.infer<typeof qcMaterialSchema>;

/** An optional number typed as text: "" is allowed, anything else must be a number. */
const optNum = z
  .string()
  .trim()
  .refine((v) => v === '' || Number.isFinite(Number(v.replace(',', '.'))), 'lab.errors.form.number');
const wholeNum = (min: number, max: number) =>
  z
    .string()
    .trim()
    .refine((v) => /^\d+$/.test(v) && Number(v) >= min && Number(v) <= max, 'lab.errors.form.number');

/** The test master form (spec "test master"). Numbers are kept as text and read on save. */
export const testSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9_]{0,29}$/, 'lab.errors.form.code'),
  name: z.string().trim().min(2, 'lab.errors.form.name').max(120),
  department: z.string().min(1, 'lab.errors.form.required'),
  sampleType: z.string().min(1, 'lab.errors.form.required'),
  container: z.string().min(1, 'lab.errors.form.required'),
  unit: z.string().trim().max(20),
  resultType: z.enum(['NUMERIC', 'TEXT', 'OPTION', 'FORMULA']),
  options: z.string().trim().max(500),
  formula: z.string().trim().max(200),
  decimals: wholeNum(0, 4),
  amrLow: optNum,
  amrHigh: optNum,
  tatStatMin: wholeNum(5, 10_080),
  tatRoutineMin: wholeNum(5, 10_080),
  serviceId: z.string(),
  autoVerify: z.boolean(),
  nablScope: z.boolean(),
  isActive: z.boolean(),
});
export type TestForm = z.infer<typeof testSchema>;

/** A reference interval: sex, age band in years, normal and critical limits or a text interval. */
export const rangeSchema = z
  .object({
    sex: z.enum(['ANY', 'M', 'F']),
    ageFrom: optNum,
    ageTo: optNum,
    low: optNum,
    high: optNum,
    criticalLow: optNum,
    criticalHigh: optNum,
    text: z.string().trim().max(120),
  })
  .refine((v) => v.low !== '' || v.high !== '' || v.text !== '', {
    path: ['low'],
    message: 'lab.errors.form.rangeEmpty',
  });
export type RangeForm = z.infer<typeof rangeSchema>;

export const panelSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9_]{0,29}$/, 'lab.errors.form.code'),
  name: z.string().trim().min(2, 'lab.errors.form.name').max(120),
  type: z.enum(['PANEL', 'PROFILE']),
  serviceId: z.string(),
  testIds: z.array(z.string()).min(1, 'lab.errors.form.tests'),
  isActive: z.boolean(),
});
export type PanelForm = z.infer<typeof panelSchema>;

export const analyzerSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9_]{0,29}$/, 'lab.errors.form.code'),
  name: z.string().trim().min(2, 'lab.errors.form.name').max(120),
  department: z.string().min(1, 'lab.errors.form.required'),
  status: z.enum(['ONLINE', 'OFFLINE', 'SERVICE']),
  isActive: z.boolean(),
});
export type AnalyzerForm = z.infer<typeof analyzerSchema>;
