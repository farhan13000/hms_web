import type { StatusTone } from '@/components/hms/StatusBadge';
import type { Problem } from '@/api/generated/model';

/**
 * Expiry as printed on a pack: "06/28" or "06/2028" (month / year). Medicines expire at the end of that month, so
 * it becomes the last day: "2028-06-30". Also takes a full date "2028-06-30". null when it is not a date.
 */
export function parseExpiry(text: string): string | null {
  const s = text.trim();
  const full = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (full) {
    const [, y, m, d] = full.map(Number) as [number, number, number, number];
    return m >= 1 && m <= 12 && d >= 1 && d <= lastDay(y, m) ? s : null;
  }
  const short = /^(\d{1,2})\s*[/.-]\s*(\d{2}|\d{4})$/.exec(s);
  if (!short) return null;
  const m = Number(short[1]);
  const y = short[2]!.length === 2 ? 2000 + Number(short[2]) : Number(short[2]);
  if (m < 1 || m > 12) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(lastDay(y, m)).padStart(2, '0')}`;
}

// day 0 of the next month is the last day of this one (UTC, so no time-zone shift)
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** "2028-06-30" → "06/28", the way packs print it. */
export const expiryText = (iso: string): string => `${iso.slice(5, 7)}/${iso.slice(2, 4)}`;

/** Expired red, within 90 days amber (spec W2: yellow = expires within 90 days), else plain. */
export function expiryTone(daysLeft: number): StatusTone {
  if (daysLeft < 0) return 'danger';
  if (daysLeft <= 90) return 'warning';
  return 'neutral';
}

/** Whole days from today (IST date "YYYY-MM-DD") to an expiry date; negative once expired. */
export function daysUntil(expiry: string, today: string): number {
  return Math.round((Date.parse(`${expiry}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

/**
 * errors[] of an API problem about lines ("body.lines.2.expiry" or "lines.2.expiry") → { 2: { expiry: msg } }, so a
 * grid can show each message in its cell. Paths about anything else go under the key -1.
 */
export function lineErrors(problem: Problem | undefined): Record<number, Record<string, string>> {
  const out: Record<number, Record<string, string>> = {};
  for (const e of problem?.errors ?? []) {
    const m = /^(?:body\.)?lines\.(\d+)\.(\w+)/.exec(e.path);
    const row = m ? Number(m[1]) : -1;
    const field = m ? m[2]! : e.path.replace(/^body\./, '');
    (out[row] ??= {})[field] ??= e.message;
  }
  return out;
}
