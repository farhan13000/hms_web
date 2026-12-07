import { describe, expect, it } from 'vitest';
import { buildImportRows, missingHeaders } from './serviceImport';

const categories = [{ id: 'c1', code: 'LAB', name: 'Laboratory tests' }];
const departments = [{ id: 'd1', code: 'PATH', name: 'Pathology' }];

describe('service CSV rows', () => {
  it('turns a good row into an API body (rupees → paise, GST % → basis points, codes upper-cased)', () => {
    const [row] = buildImportRows(
      [
        {
          code: 'lab-cbc',
          name: 'CBC',
          category: 'laboratory tests',
          department: 'path',
          rate: '1,250.50',
          gst: '18%',
          hsn_sac: '999316',
        },
      ],
      categories,
      departments,
    );
    expect(row).toMatchObject({ line: 2, errors: [] });
    expect(row?.body).toEqual({
      code: 'LAB-CBC',
      name: 'CBC',
      categoryId: 'c1',
      departmentId: 'd1',
      rate: 125050,
      gstRateBp: 1800,
      hsnSac: '999316',
    });
  });

  it('lists every problem of a bad row and flags codes repeated in the file', () => {
    const rows = buildImportRows(
      [
        { code: 'A1', name: 'Ok', category: 'LAB', rate: '10' },
        {
          code: 'a1',
          name: 'X',
          category: 'NOPE',
          department: 'ICU',
          rate: '1.234',
          gst: 'abc',
          hsn_sac: '12',
        },
      ],
      categories,
      departments,
    );
    expect(rows[0]?.body?.gstRateBp).toBe(0);
    expect(rows[1]?.body).toBeUndefined();
    expect(rows[1]?.errors.map((e) => e.key)).toEqual([
      'import.errors.duplicateInFile',
      'masters.errors.nameRequired',
      'import.errors.unknownCategory',
      'import.errors.unknownDepartment',
      'masters.errors.rupees',
      'import.errors.gst',
      'masters.errors.hsnSac',
    ]);
  });

  it('reports missing required columns', () => {
    expect(missingHeaders(['code', 'name', 'gst'])).toEqual(['category', 'rate']);
  });
});
