/** GST slabs offered in forms, in basis points (1800 = 18 %). Healthcare services are mostly exempt (0). */
export const GST_RATES_BP = [0, 500, 1200, 1800, 2800] as const;

/** 1800 → "18%", 0 → "0%", 250 → "2.5%". */
export const formatGst = (bp: number): string => `${bp / 100}%`;
