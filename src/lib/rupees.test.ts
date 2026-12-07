import { describe, expect, it } from 'vitest';
import { formatGst } from './gst';
import { bpToPercentText, paiseToInput, parsePercentToBp, parseRupees } from './rupees';

describe('parseRupees', () => {
  it.each([
    ['500', 50000],
    ['1,250.50', 125050],
    ['₹ 1250.5', 125050],
    ['0.29', 29],
    ['0', 0],
    ['12.', 1200],
    ['  75 ', 7500],
  ])('%s → %i paise', (text, paise) => {
    expect(parseRupees(text)).toBe(paise);
  });

  it.each(['', '-5', '1.234', 'abc', '1e3', '.5', '12345678901234'])('rejects "%s"', (text) => {
    expect(parseRupees(text)).toBeNull();
  });
});

describe('paiseToInput', () => {
  it('round-trips with parseRupees', () => {
    for (const p of [0, 1, 29, 50000, 125050, 19999900]) expect(parseRupees(paiseToInput(p))).toBe(p);
    expect(paiseToInput(50000)).toBe('500');
    expect(paiseToInput(125050)).toBe('1250.50');
  });
});

describe('percent ↔ basis points', () => {
  it('parses and formats', () => {
    expect(parsePercentToBp('10')).toBe(1000);
    expect(parsePercentToBp('12.5')).toBe(1250);
    expect(parsePercentToBp('100')).toBe(10000);
    expect(parsePercentToBp('100.01')).toBeNull();
    expect(parsePercentToBp('-1')).toBeNull();
    expect(bpToPercentText(1250)).toBe('12.5');
    expect(bpToPercentText(1000)).toBe('10');
    expect(bpToPercentText(1205)).toBe('12.05');
    expect(formatGst(1800)).toBe('18%');
  });
});
