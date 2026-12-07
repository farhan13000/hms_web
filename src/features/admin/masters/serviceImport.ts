import type { CreateServiceRequest } from '@/api/generated/model';
import { parsePercentToBp, parseRupees } from '@/lib/rupees';
import { codeSchema, hsnSacSchema, nameSchema } from './schemas';

type Option = { id: string; code: string; name: string };
/** An i18n key, with a value to show in it ({{value}}). */
export type RowError = { key: string; value?: string };
export type ImportRow = {
  /** Line in the file (the header is line 1). */
  line: number;
  code: string;
  name: string;
  body?: CreateServiceRequest;
  errors: RowError[];
};

export const REQUIRED_HEADERS = ['code', 'name', 'category', 'rate'] as const;
export const OPTIONAL_HEADERS = ['department', 'gst', 'hsn_sac'] as const;
export const MAX_IMPORT_ROWS = 1000;

export const missingHeaders = (headers: string[]): string[] =>
  REQUIRED_HEADERS.filter((h) => !headers.includes(h));

/** Finds an option by code or by name, ignoring case. */
const find = (options: Option[], text: string) => {
  const t = text.trim().toLowerCase();
  return options.find((o) => o.code.toLowerCase() === t || o.name.toLowerCase() === t);
};

/**
 * Checks every CSV row with the same rules as the service form and turns the good ones into API bodies.
 * Categories and departments are given by code or name and must be active.
 */
export function buildImportRows(
  records: Record<string, string>[],
  categories: Option[],
  departments: Option[],
): ImportRow[] {
  const seen = new Set<string>();
  return records.map((r, i) => {
    const errors: RowError[] = [];
    const code = codeSchema.safeParse(r.code ?? '');
    if (!code.success) errors.push({ key: 'masters.errors.codeFormat' });
    else if (seen.has(code.data)) errors.push({ key: 'import.errors.duplicateInFile' });
    else seen.add(code.data);

    const name = nameSchema.safeParse(r.name ?? '');
    if (!name.success) errors.push({ key: 'masters.errors.nameRequired' });

    const category = r.category ? find(categories, r.category) : undefined;
    if (!category) errors.push({ key: 'import.errors.unknownCategory', value: r.category ?? '' });

    let departmentId: string | null = null;
    if (r.department) {
      const dep = find(departments, r.department);
      if (dep) departmentId = dep.id;
      else errors.push({ key: 'import.errors.unknownDepartment', value: r.department });
    }

    const rate = parseRupees(r.rate ?? '');
    if (rate === null) errors.push({ key: 'masters.errors.rupees' });

    const gst = (r.gst ?? '').replace('%', '').trim();
    const gstRateBp = gst === '' ? 0 : parsePercentToBp(gst);
    if (gstRateBp === null) errors.push({ key: 'import.errors.gst' });

    const hsn = hsnSacSchema.safeParse(r.hsn_sac ?? '');
    if (!hsn.success) errors.push({ key: 'masters.errors.hsnSac' });

    const ok = errors.length === 0 && code.success && name.success && hsn.success;
    return {
      line: i + 2,
      code: code.success ? code.data : (r.code ?? ''),
      name: r.name ?? '',
      errors,
      body: ok
        ? {
            code: code.data,
            name: name.data,
            categoryId: category!.id,
            departmentId,
            rate: rate!,
            gstRateBp: gstRateBp!,
            hsnSac: hsn.data,
          }
        : undefined,
    };
  });
}
