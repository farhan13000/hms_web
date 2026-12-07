import { describe, expect, it } from 'vitest';
import { csvRecords, parseCsv } from './csv';

describe('parseCsv', () => {
  it('reads quoted fields, escaped quotes, CRLF and a BOM; skips blank lines', () => {
    const text = '\uFEFFcode,name,rate\r\nLAB-CBC,"CBC, complete",300\r\n\r\nX-1,"The ""best"" test",12.50\n';
    expect(parseCsv(text)).toEqual([
      ['code', 'name', 'rate'],
      ['LAB-CBC', 'CBC, complete', '300'],
      ['X-1', 'The "best" test', '12.50'],
    ]);
  });

  it('keeps a last line without a line end and a quoted line break', () => {
    expect(parseCsv('a,b\n"x\ny",z')).toEqual([
      ['a', 'b'],
      ['x\ny', 'z'],
    ]);
  });
});

describe('csvRecords', () => {
  it('maps rows to lower-cased headers and fills missing cells with ""', () => {
    expect(csvRecords('Code, Name ,GST\nA1,One\n')).toEqual({
      headers: ['code', 'name', 'gst'],
      records: [{ code: 'A1', name: 'One', gst: '' }],
    });
  });
});
