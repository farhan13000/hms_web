import { z } from 'zod';
import { parseRupees } from '@/lib/rupees';

// The same rules as hms-api (src/modules/stock/schemas.ts). Messages are i18n keys.

export const SCHEDULES = ['NONE', 'H', 'H1', 'X', 'NDPS'] as const;
/** The GST slabs medicines and consumables fall in, in basis points (1200 = 12 %). */
export const GST_SLABS = [0, 500, 1200, 1800, 2800] as const;

/** Optional text: '' stays '' here; the page sends it as left out (add) or null (edit). */
const optional = (max: number) => z.string().trim().max(max, 'masters.errors.tooLong');
const wholeNumber = (min: number, max: number) =>
  z
    .string()
    .trim()
    .refine((v) => /^\d{1,7}$/.test(v) && Number(v) >= min && Number(v) <= max, 'stock.errors.wholeNumber');

export const itemSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9_-]{1,29}$/, 'stock.errors.code'),
  name: z.string().trim().min(2, 'masters.errors.nameRequired').max(200, 'stock.errors.nameTooLong'),
  genericName: optional(200),
  form: optional(40),
  strength: optional(40),
  manufacturer: optional(120),
  schedule: z.enum(SCHEDULES),
  hsn: z
    .string()
    .trim()
    .refine((v) => v === '' || /^\d{4,8}$/.test(v), 'masters.errors.hsnSac'),
  gstRateBp: z.string(),
  packSize: wholeNumber(1, 10_000),
  unit: z.string().trim().min(1, 'stock.errors.unit').max(20, 'masters.errors.tooLong'),
  barcode: z
    .string()
    .trim()
    .refine((v) => v === '' || /^[A-Za-z0-9-]{4,40}$/.test(v), 'stock.errors.barcode'),
  reorderLevel: wholeNumber(0, 1_000_000),
});
export type ItemValues = z.input<typeof itemSchema>;

export const supplierSchema = z.object({
  name: z.string().trim().min(2, 'masters.errors.nameRequired').max(200, 'stock.errors.nameTooLong'),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => v === '' || /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/.test(v), 'stock.errors.gstin'),
  drugLicenceNo: optional(60),
  contactName: optional(120),
  phone: z
    .string()
    .trim()
    .refine((v) => v === '' || /^[6-9]\d{9}$/.test(v), 'stock.errors.mobile'),
  email: z
    .string()
    .trim()
    .refine((v) => v === '' || z.email().safeParse(v).success, 'stock.errors.email'),
  address: optional(500),
});
export type SupplierValues = z.input<typeof supplierSchema>;

/** Rupees typed as text (MRP, purchase rate): checked here, converted with parseRupees() on save. */
export const rupees = z.string().refine((v) => parseRupees(v) !== null, 'masters.errors.rupees');

/** '' → undefined (a new record leaves it out) or null (an edit clears it). */
export const blank = <T extends string>(v: T, edit: boolean): T | null | undefined =>
  v === '' ? (edit ? null : undefined) : v;
