import { describe, expect, it } from 'vitest';
import { makeItem } from '@/test/stock';
import { addDosage, quoteRequest, scanInto, toCartLine, validQty } from './cart';

describe('sale cart', () => {
  const line = { ...toCartLine(makeItem()), qty: '2' };

  it('a second scan of the same medicine adds one unit; a new medicine is appended', () => {
    expect(scanInto([line], line.itemId)).toEqual({ index: 0, qty: '3' });
    expect(scanInto([line], 'other')).toBeNull();
    expect(scanInto([{ ...line, qty: 'x' }], line.itemId)).toEqual({ index: 0, qty: '1' });
  });

  it('asks for a quote only when every line can be sold as typed', () => {
    expect(quoteRequest([], true)).toBeNull();
    expect(quoteRequest([line], false)).toEqual({ lines: [{ itemId: line.itemId, qty: 2 }] });
    expect(quoteRequest([{ ...line, rate: '1.50' }], true)).toEqual({
      lines: [{ itemId: line.itemId, qty: 2, rate: 150 }],
    });
    // without the discount permission a typed rate is ignored (the field is not shown)
    expect(quoteRequest([{ ...line, rate: '1.50' }], false)).toEqual({
      lines: [{ itemId: line.itemId, qty: 2 }],
    });
    expect(quoteRequest([{ ...line, qty: '0' }], true)).toBeNull();
    expect(quoteRequest([{ ...line, rate: 'abc' }], true)).toBeNull();
    expect(validQty('10000')).toBe(true);
    expect(validQty('10001')).toBe(false);
  });

  it('dosage words: a pattern replaces the pattern, a time is added once', () => {
    expect(addDosage('', '1-0-1')).toBe('1-0-1');
    expect(addDosage('1-0-1', 'खाने के बाद')).toBe('1-0-1 खाने के बाद');
    expect(addDosage('1-0-1 खाने के बाद', '0-0-1')).toBe('0-0-1 खाने के बाद');
    expect(addDosage('1-0-1 खाने के बाद', 'खाने के बाद')).toBe('1-0-1 खाने के बाद');
  });
});
