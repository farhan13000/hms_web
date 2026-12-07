import { z } from 'zod';
import { parseRupees } from '@/lib/rupees';

// The same rules as hms-api (src/modules/masters). Messages are i18n keys.
export const codeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9_-]{1,19}$/, 'masters.errors.codeFormat');
export const nameSchema = z
  .string()
  .trim()
  .min(2, 'masters.errors.nameRequired')
  .max(120, 'masters.errors.nameTooLong');
/** Rupees typed as text; check here, convert with parseRupees() on save. */
export const rupeesSchema = z.string().refine((v) => parseRupees(v) !== null, 'masters.errors.rupees');
/** Optional text: empty becomes null. */
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, 'masters.errors.tooLong')
    .transform((v) => (v === '' ? null : v));

export const simpleMasterSchema = z.object({ code: codeSchema, name: nameSchema });

/** HSN/SAC: empty, or 4-8 digits. */
export const hsnSacSchema = z
  .string()
  .trim()
  .refine((v) => v === '' || /^\d{4,8}$/.test(v), 'masters.errors.hsnSac')
  .transform((v) => (v === '' ? null : v));

export const serviceSchema = z.object({
  code: codeSchema,
  name: nameSchema,
  categoryId: z.string().min(1, 'masters.errors.categoryRequired'),
  departmentId: z.string().nullable(),
  rate: rupeesSchema,
  gstRateBp: z.number().int().min(0).max(10000),
  hsnSac: hsnSacSchema,
});
