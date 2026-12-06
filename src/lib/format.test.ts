import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime, formatPaise, formatTime } from './format';

describe('formatPaise', () => {
  it.each([
    [0, '₹0.00'],
    [5, '₹0.05'],
    [100, '₹1.00'],
    [123450, '₹1,234.50'],
    [12345650, '₹1,23,456.50'],
    [1234567890, '₹1,23,45,678.90'],
    [-50000, '-₹500.00'],
  ])('%i paise → %s (Indian grouping)', (paise, text) => {
    expect(formatPaise(paise)).toBe(text);
  });

  it('accepts bigint beyond the safe integer range', () => {
    expect(formatPaise(123456789012345678901n)).toBe('₹12,34,56,78,90,12,34,56,789.01');
  });

  it('refuses fractional paise (money is never a float)', () => {
    expect(() => formatPaise(10.5)).toThrow(/integer/);
  });
});

describe('dates in IST', () => {
  // 2026-12-06 20:15 UTC = 07-12-2026 01:45 AM in India
  const at = '2026-12-06T20:15:00.000Z';

  it('formats DD-MM-YYYY in IST whatever the computer zone', () => {
    expect(formatDate(at)).toBe('07-12-2026');
  });

  it('formats a 12-hour time in IST', () => {
    expect(formatTime(at)).toBe('01:45 AM');
    expect(formatTime('2026-12-06T10:00:00.000Z')).toBe('03:30 PM');
  });

  it('combines both', () => {
    expect(formatDateTime(at)).toBe('07-12-2026 01:45 AM');
  });
});
