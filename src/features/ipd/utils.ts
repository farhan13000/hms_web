import type { QueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { isNetworkError, problemOf } from '@/api/problem';
import type { StatusTone } from '@/components/hms/StatusBadge';

export type BedStatus = 'AVAILABLE' | 'RESERVED' | 'OCCUPIED' | 'CLEANING' | 'BLOCKED' | 'TEMP_ABSENT';
export const BED_STATUSES: BedStatus[] = ['AVAILABLE', 'RESERVED', 'OCCUPIED', 'CLEANING', 'BLOCKED', 'TEMP_ABSENT'];
export const BED_CATEGORIES = [
  'GENERAL',
  'SEMI_PRIVATE',
  'PRIVATE',
  'DELUXE',
  'SUITE',
  'ICU',
  'HDU',
  'NICU',
  'ISOLATION',
  'DAYCARE',
] as const;
export const WARD_TYPES = ['GENERAL', 'SEMI_PRIVATE', 'PRIVATE', 'ICU', 'NICU', 'HDU', 'ER', 'DAYCARE'] as const;
export const GENDER_RULES = ['MIXED', 'MALE', 'FEMALE', 'PAEDIATRIC'] as const;
export const EQUIPMENT = ['O2', 'SUCTION', 'MONITOR', 'VENT_POINT'] as const;
export const NEEDS = ['ISOLATION', 'O2', 'SUCTION', 'MONITOR', 'VENT_POINT', 'NEAR_ICU', 'PAEDS'] as const;
export const PRIORITIES = ['EMERGENCY', 'URGENT', 'ELECTIVE'] as const;

/**
 * Bed colours (spec: the same in the whole HMS) plus a pattern or border per status, so colour-blind users can
 * tell them apart: free green, occupied dark, discharge advised yellow, cleaning blue striped, reserved violet,
 * blocked red crossed, temporarily away dashed.
 */
export type BedLook = 'free' | 'occupied' | 'discharge' | 'cleaning' | 'reserved' | 'blocked' | 'away';
export const BED_LOOK_CLASS: Record<BedLook, string> = {
  free: 'bg-emerald-100 text-emerald-950 border-emerald-600',
  occupied: 'bg-slate-800 text-white border-slate-900',
  discharge: 'bg-amber-200 text-amber-950 border-amber-600 border-double border-4',
  cleaning:
    'text-sky-950 border-sky-600 bg-[repeating-linear-gradient(45deg,var(--color-sky-100)_0_6px,var(--color-sky-300)_6px_12px)]',
  reserved: 'bg-violet-200 text-violet-950 border-violet-600 border-dotted border-4',
  blocked:
    'text-red-950 border-red-700 bg-[repeating-linear-gradient(-45deg,var(--color-red-100)_0_5px,var(--color-red-300)_5px_7px)]',
  away: 'bg-slate-100 text-slate-800 border-slate-700 border-dashed border-4',
};
export function bedLook(bed: { status: BedStatus; occupant?: { status: string } | null }): BedLook {
  switch (bed.status) {
    case 'AVAILABLE':
      return 'free';
    case 'RESERVED':
      return 'reserved';
    case 'CLEANING':
      return 'cleaning';
    case 'BLOCKED':
      return 'blocked';
    case 'TEMP_ABSENT':
      return 'away';
    case 'OCCUPIED':
      return bed.occupant?.status === 'DISCHARGE_ADVISED' ? 'discharge' : 'occupied';
  }
}
export const BED_LOOKS: BedLook[] = ['free', 'occupied', 'discharge', 'reserved', 'cleaning', 'blocked', 'away'];

/** Whole minutes since a time ("since" in ISO), never negative. */
export const minutesSince = (since: string, now: number = Date.now()) =>
  Math.max(0, Math.floor((now - new Date(since).getTime()) / 60_000));

/** "45 min", "3 h 05 min", "2 d 4 h". */
export function elapsed(t: TFunction, minutes: number): string {
  if (minutes < 60) return t('ipd.time.min', { m: minutes });
  const h = Math.floor(minutes / 60);
  if (h < 48) return t('ipd.time.hMin', { h, m: String(minutes % 60).padStart(2, '0') });
  return t('ipd.time.dH', { d: Math.floor(h / 24), h: h % 24 });
}

/** After any IPD change every IPD list, board and detail is reloaded (they all show beds). */
export const invalidateIpd = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({
    predicate: (q) => typeof q.queryKey[0] === 'string' && q.queryKey[0].startsWith('/ipd/'),
  });

/** The text to show for a failed IPD call: our own words for the codes the screens know, else the API's. */
export function ipdErrorText(t: TFunction, error: unknown): string {
  const problem = problemOf(error);
  if (problem && t(`ipd.errors.${problem.code}`, { defaultValue: '' })) {
    return t(`ipd.errors.${problem.code}`, { detail: problem.detail });
  }
  if (isNetworkError(error)) return t('errors.network');
  return problem?.detail ?? t('errors.generic');
}

/** How often the board, housekeeping and transfer lists refresh (spec: live board; W10: poll 15 s). */
export const POLL_MS = 15_000;

/**
 * Does a patient fit the ward's gender rule? The same rule the API checks (422 GENDER_RULE), shown in advance
 * so the desk knows before pressing Admit. Paediatric = up to the age setting (default 14).
 */
export function fitsGenderRule(
  rule: string | undefined,
  patient: { gender: string; ageYears: number | null },
  paediatricMaxAge = 14,
): boolean {
  if (!rule || rule === 'MIXED') return true;
  if (rule === 'PAEDIATRIC') return patient.ageYears !== null && patient.ageYears <= paediatricMaxAge;
  return patient.gender === (rule === 'MALE' ? 'M' : 'F');
}

/** Badge tone per admission status. */
export const ADMISSION_TONE: Record<string, StatusTone> = {
  ADMITTED: 'info',
  DISCHARGE_ADVISED: 'warning',
  DISCHARGED: 'success',
  CANCELLED: 'neutral',
};
