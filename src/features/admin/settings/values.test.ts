import { describe, expect, it } from 'vitest';
import { tokenSample } from './token';
import { atDefault } from './values';

const item = (value: unknown, def: unknown, isDefault = false) => ({
  key: 'k',
  value,
  default: def,
  isDefault,
  description: '',
});

describe('settings helpers', () => {
  it('a value saved back to its default counts as the default (object key order ignored)', () => {
    expect(atDefault(item(90, 90))).toBe(true);
    expect(atDefault(item({ MANAGEMENT: 10000, CASHIER: 0 }, { CASHIER: 0, MANAGEMENT: 10000 }))).toBe(true);
    expect(atDefault(item(60, 90))).toBe(false);
    expect(atDefault(item(60, 90, true))).toBe(true);
  });

  it('token sample pads the number', () => {
    expect(tokenSample('T', 3)).toBe('T007');
    expect(tokenSample('', 1)).toBe('7');
  });
});
