import type { QueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { isNetworkError, problemOf } from '@/api/problem';
import type { StatusTone } from '@/components/hms/StatusBadge';

export const CRITICALITY = ['CRITICAL', 'HIGH', 'NORMAL'] as const;
export const ASSET_STATUSES = ['IN_SERVICE', 'DOWN', 'UNDER_REPAIR', 'ON_LOAN', 'CONDEMNED', 'DISPOSED'] as const;
export const TICKET_STATUSES = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CANCELLED'] as const;
export const TICKET_TYPES = ['BREAKDOWN', 'PPM', 'CALIBRATION'] as const;

/** Every assets screen reads under /assets: reload them all after a write. */
export const invalidateAssets = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith('/assets') });

/** A known error code in plain words (assets.errors.*), else the API's own detail. */
export function assetErrorText(t: TFunction, error: unknown): string {
  const problem = problemOf(error);
  if (problem && t(`assets.errors.${problem.code}`, { defaultValue: '' })) return t(`assets.errors.${problem.code}`, { detail: problem.detail });
  if (isNetworkError(error)) return t('errors.network');
  return problem?.detail ?? t('errors.generic');
}

const TONES: Record<string, StatusTone> = {
  IN_SERVICE: 'success',
  DOWN: 'danger',
  UNDER_REPAIR: 'warning',
  ON_LOAN: 'info',
  CONDEMNED: 'neutral',
  DISPOSED: 'neutral',
  OPEN: 'danger',
  IN_PROGRESS: 'warning',
  RESOLVED: 'success',
  CANCELLED: 'neutral',
  CRITICAL: 'danger',
  HIGH: 'warning',
  NORMAL: 'neutral',
  P1: 'danger',
  P2: 'warning',
  P3: 'neutral',
};
export const assetTone = (value: string): StatusTone => TONES[value] ?? 'neutral';

/** YYYY-MM-DD of a local date (the hospital's clock: IST on its PCs). */
export function isoDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** First and last day of a month (month is 0-11) as YYYY-MM-DD. */
export function monthRange(year: number, month: number): { from: string; to: string } {
  return { from: isoDay(new Date(year, month, 1)), to: isoDay(new Date(year, month + 1, 0)) };
}

/**
 * The calendar of a month as weeks of 7 cells, Monday first. Cells outside the month are null.
 * Each cell is the YYYY-MM-DD of that day.
 */
export function monthGrid(year: number, month: number): (string | null)[][] {
  const first = new Date(year, month, 1);
  const days = new Date(year, month + 1, 0).getDate();
  const lead = (first.getDay() + 6) % 7; // Monday = 0
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= days; d++) cells.push(isoDay(new Date(year, month, d)));
  while (cells.length % 7) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** Minutes as "2 h 05 min" / "45 min"; null as a dash. */
export function minutesText(min: number | null): string {
  if (min === null) return '—';
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min`;
}

/** Checklist lines typed one per line. */
export const checklistLines = (text: string): string[] =>
  text
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
