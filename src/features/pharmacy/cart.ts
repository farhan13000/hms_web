import type { QuotePharmacySaleRequest, StockItem } from '@/api/generated/model';
import { parseRupees } from '@/lib/rupees';

/** One medicine in the cart, as the form holds it (typed values stay text until sent). */
export type CartLine = {
  itemId: string;
  itemName: string;
  schedule: StockItem['schedule'];
  unit: string;
  qty: string;
  /** Selling price per unit in rupees; '' = MRP. Only with pharmacy.discount. */
  rate: string;
  /** How to take it, printed under the medicine on the bill. */
  dosage: string;
};

export const MAX_QTY = 10_000;
export const validQty = (qty: string): boolean =>
  /^\d{1,5}$/.test(qty.trim()) && +qty >= 1 && +qty <= MAX_QTY;

export const toCartLine = (item: StockItem): CartLine => ({
  itemId: item.id,
  itemName: [item.name, item.strength].filter(Boolean).join(' '),
  schedule: item.schedule,
  unit: item.unit,
  qty: '1',
  rate: '',
  dosage: '',
});

/**
 * Where a scanned item goes: the line of the same medicine gets one more unit (scanning each pack counts them), a
 * new medicine is added at the end. Returns the line index and its new qty, or null to append.
 */
export function scanInto(lines: readonly CartLine[], itemId: string): { index: number; qty: string } | null {
  const index = lines.findIndex((l) => l.itemId === itemId);
  if (index < 0) return null;
  const current = validQty(lines[index]!.qty) ? Number(lines[index]!.qty) : 0;
  return { index, qty: String(Math.min(current + 1, MAX_QTY)) };
}

/**
 * The quote request for the cart, or null while a line is not ready (bad qty or price): the API is asked only for
 * what could really be sold. Dosage is left out, so typing it does not ask again.
 */
export function quoteRequest(
  lines: readonly CartLine[],
  canDiscount: boolean,
): QuotePharmacySaleRequest | null {
  if (lines.length === 0) return null;
  const out: QuotePharmacySaleRequest['lines'] = [];
  for (const l of lines) {
    if (!validQty(l.qty)) return null;
    const rate = canDiscount && l.rate.trim() ? parseRupees(l.rate) : null;
    if (canDiscount && l.rate.trim() && rate === null) return null;
    out.push({ itemId: l.itemId, qty: Number(l.qty), ...(rate !== null ? { rate } : {}) });
  }
  return { lines: out };
}

/** A Schedule H or H1 medicine in the cart needs the prescriber's details (spec W3 note 2). */
export const needsPrescription = (lines: readonly Pick<CartLine, 'schedule'>[]): boolean =>
  lines.some((l) => l.schedule === 'H' || l.schedule === 'H1');

/** Quick dosage words, as printed on the bill (spec W2: the label is in Hindi). */
export const DOSAGE_PATTERNS = ['1-0-1', '1-0-0', '0-0-1', '1-1-1', '0-1-0'] as const;
export const DOSAGE_TIMES = ['खाने के बाद', 'खाने से पहले', 'सोते समय', 'ज़रूरत पर'] as const;

/** Adds a quick word to the dosage text: a pattern replaces the pattern already there, a time is appended once. */
export function addDosage(current: string, word: string): string {
  const isPattern = (DOSAGE_PATTERNS as readonly string[]).includes(word);
  const parts = current.trim().split(/\s+/).filter(Boolean);
  if (isPattern) {
    const rest = parts.filter((p) => !/^\d-\d-\d$/.test(p));
    return [word, ...rest].join(' ');
  }
  return current.includes(word) ? current.trim() : [current.trim(), word].filter(Boolean).join(' ');
}
