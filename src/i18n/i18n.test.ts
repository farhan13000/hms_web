import { describe, expect, it } from 'vitest';
import en from './en.json';
import hi from './hi.json';

const keys = (o: object, prefix = ''): string[] =>
  Object.entries(o).flatMap(([k, v]) =>
    v !== null && typeof v === 'object' ? keys(v as object, `${prefix}${k}.`) : [`${prefix}${k}`],
  );

describe('translations', () => {
  it('en.json and hi.json have exactly the same keys', () => {
    expect(keys(hi).sort()).toEqual(keys(en).sort());
  });

  it('no translation is empty', () => {
    const empty = [en, hi].flatMap((file) =>
      keys(file).filter((k) => {
        const value = k.split('.').reduce<unknown>((o, p) => (o as Record<string, unknown>)[p], file);
        return typeof value !== 'string' || value.trim() === '';
      }),
    );
    expect(empty).toEqual([]);
  });
});
