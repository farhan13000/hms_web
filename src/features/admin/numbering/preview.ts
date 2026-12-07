/** The same format as hms-api lib/numbering.ts: "INV" + "2026-27" + 124 (padding 6) → "INV/2026-27/000124". */
export const formatNumber = (prefix: string, fy: string, value: number, padding: number): string =>
  `${prefix}/${fy}/${String(value).padStart(padding, '0')}`;
