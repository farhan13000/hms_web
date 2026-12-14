import { describe, expect, it } from 'vitest';
import { daysUntil, expiryText, expiryTone, lineErrors, parseExpiry } from './utils';

describe('stock helpers', () => {
  it('reads expiry the way packs print it, as the last day of the month', () => {
    expect(parseExpiry('06/28')).toBe('2028-06-30');
    expect(parseExpiry('2/2028')).toBe('2028-02-29');
    expect(parseExpiry('02-27')).toBe('2027-02-28');
    expect(parseExpiry('12.30')).toBe('2030-12-31');
    expect(parseExpiry('2028-06-15')).toBe('2028-06-15');
    expect(parseExpiry('13/28')).toBeNull();
    expect(parseExpiry('2028-02-30')).toBeNull();
    expect(parseExpiry('June 28')).toBeNull();
    expect(expiryText('2028-06-30')).toBe('06/28');
  });

  it('days to expiry and their colour', () => {
    expect(daysUntil('2027-01-31', '2027-01-01')).toBe(30);
    expect(daysUntil('2026-12-31', '2027-01-01')).toBe(-1);
    expect(expiryTone(-1)).toBe('danger');
    expect(expiryTone(90)).toBe('warning');
    expect(expiryTone(91)).toBe('neutral');
  });

  it('puts line errors on their row and field', () => {
    const problem = {
      type: 'x',
      title: 'x',
      status: 422,
      code: 'SHORT_EXPIRY',
      detail: 'x',
      errors: [
        { path: 'body.lines.2.expiry', message: 'Expires before 2027-06-01' },
        { path: 'lines.0.batchNo', message: 'Differs' },
        { path: 'body.supplierId', message: 'Inactive' },
      ],
    };
    expect(lineErrors(problem)).toEqual({
      2: { expiry: 'Expires before 2027-06-01' },
      0: { batchNo: 'Differs' },
      [-1]: { supplierId: 'Inactive' },
    });
  });
});
