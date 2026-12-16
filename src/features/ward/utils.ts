// Helpers for the ward screens (W11): the bedside scan checks, MAR cell looks, NEWS2 colours, risk totals and API
// error text. No React here, so they are easy to test.
import type { QueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import type { NursingMar, NursingMarDose, NursingMarOrdersItem } from '@/api/generated/model';
import { isNetworkError, problemOf } from '@/api/problem';
import type { StatusTone } from '@/components/hms/StatusBadge';
import i18n from '@/i18n';

/** The ward list refreshes this often (doses fall due, vitals become overdue). */
export const WARD_POLL_MS = 30_000;

const norm = (s: string | null | undefined) => (s ?? '').trim().toUpperCase();

/**
 * Right patient: the wristband carries the IP number (or the UHID). Checked on the screen first, so a wrong
 * wristband stops the nurse at once; the API checks again when the dose is recorded.
 */
export function wristbandMatches(code: string, admission: { ipNo: string; uhid: string }): boolean {
  const c = norm(code);
  return c !== '' && (c === norm(admission.ipNo) || c === norm(admission.uhid));
}

export type ScanHit =
  | { kind: 'dose'; order: NursingMarOrdersItem; dose: NursingMarDose }
  | { kind: 'prn'; order: NursingMarOrdersItem }
  | { kind: 'notDue'; order: NursingMarOrdersItem }
  | { kind: 'none' };

/** Doses a nurse may give now: due now or overdue first (oldest first), then the next upcoming one. */
function nextDose(order: NursingMarOrdersItem): NursingMarDose | undefined {
  const due = order.doses
    .filter((d) => d.status === 'DUE' && !d.prn)
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  return (
    due.find((d) => d.timing === 'OVERDUE' || d.timing === 'DUE_NOW') ??
    due.find((d) => d.timing === 'UPCOMING')
  );
}

/**
 * The scanned medicine on this patient's MAR: its barcode or item code picks the active order, then the dose to
 * give (overdue / due now first). An as-needed (SOS) order gives "prn". Nothing on the chart = "none"; the screen
 * can still send the scan for a dose the nurse picked (the API accepts the same generic from another brand).
 */
export function findScannedDose(mar: NursingMar, code: string): ScanHit {
  const c = norm(code);
  if (!c) return { kind: 'none' };
  const orders = mar.orders.filter(
    (o) => o.status === 'ACTIVE' && (norm(o.barcode) === c || norm(o.itemCode) === c),
  );
  for (const order of orders) {
    const dose = nextDose(order);
    if (dose) return { kind: 'dose', order, dose };
  }
  const prn = orders.find((o) => o.prn);
  if (prn) return { kind: 'prn', order: prn };
  const first = orders[0];
  return first ? { kind: 'notDue', order: first } : { kind: 'none' };
}

/** Outside the time window the API asks for a reason; the screen asks up front so the nurse types it once. */
export const isLate = (scheduledAt: string, windowMinutes: number, now = Date.now()) =>
  Math.abs(now - new Date(scheduledAt).getTime()) > windowMinutes * 60_000;

/** How a MAR cell looks (spec W6): green given, yellow held / refused, red missed, yellow border due, grey future. */
export type CellLook = 'given' | 'held' | 'missed' | 'due' | 'overdue' | 'future' | 'cancelled';
export function cellLook(d: NursingMarDose): CellLook {
  switch (d.status) {
    case 'GIVEN':
      return 'given';
    case 'HELD':
    case 'REFUSED':
      return 'held';
    case 'CANCELLED':
      return 'cancelled';
    case 'DUE':
      if (d.timing === 'MISSED') return 'missed';
      if (d.timing === 'OVERDUE') return 'overdue';
      if (d.timing === 'DUE_NOW') return 'due';
      return 'future';
  }
}
export const CELL_CLASS: Record<CellLook, string> = {
  given: 'bg-emerald-600 text-white border-emerald-700',
  held: 'bg-amber-300 text-amber-950 border-amber-500',
  missed: 'bg-red-600 text-white border-red-700',
  overdue: 'bg-red-50 text-red-900 border-red-600 border-2 border-dashed',
  due: 'bg-amber-50 text-amber-950 border-amber-500 border-4',
  future: 'bg-muted text-muted-foreground border-border',
  cancelled: 'bg-background text-muted-foreground border-border line-through',
};
/** Doses the nurse can act on (give / hold / refuse). */
export const isActionable = (d: NursingMarDose) => d.status === 'DUE' && !d.prn;

/** NEWS2 colours: 0-4 low, a 3 in one parameter low-medium, 5-6 medium, 7+ high. */
export const NEWS2_TONE: Record<string, StatusTone> = {
  LOW: 'success',
  LOW_MEDIUM: 'warning',
  MEDIUM: 'warning',
  HIGH: 'danger',
};

// ---- risk scores (live totals while the nurse ticks the items; the API stores the real score) ----------------------
export type MorseItems = {
  historyOfFalling: boolean;
  secondaryDiagnosis: boolean;
  ambulatoryAid: 'NONE' | 'CRUTCHES_CANE_WALKER' | 'FURNITURE';
  ivOrHeparinLock: boolean;
  gait: 'NORMAL' | 'WEAK' | 'IMPAIRED';
  mentalStatus: 'ORIENTED' | 'FORGETS_LIMITATIONS';
};
/** Morse Fall Scale: 0-24 low, 25-44 moderate, 45+ high. */
export function morseScore(m: MorseItems): { score: number; level: 'LOW' | 'MODERATE' | 'HIGH' } {
  const score =
    (m.historyOfFalling ? 25 : 0) +
    (m.secondaryDiagnosis ? 15 : 0) +
    { NONE: 0, CRUTCHES_CANE_WALKER: 15, FURNITURE: 30 }[m.ambulatoryAid] +
    (m.ivOrHeparinLock ? 20 : 0) +
    { NORMAL: 0, WEAK: 10, IMPAIRED: 20 }[m.gait] +
    (m.mentalStatus === 'FORGETS_LIMITATIONS' ? 15 : 0);
  return { score, level: score >= 45 ? 'HIGH' : score >= 25 ? 'MODERATE' : 'LOW' };
}
export const BRADEN_ITEMS = [
  ['sensoryPerception', 4],
  ['moisture', 4],
  ['activity', 4],
  ['mobility', 4],
  ['nutrition', 4],
  ['frictionShear', 3],
] as const;
export type BradenItems = Record<(typeof BRADEN_ITEMS)[number][0], number>;
/** Braden Scale (6-23; lower = higher risk): ≤ 9 severe, 10-12 high, 13-14 moderate, 15-18 mild, 19+ none. */
export function bradenScore(b: BradenItems): {
  score: number;
  level: 'SEVERE' | 'HIGH' | 'MODERATE' | 'MILD' | 'NONE';
} {
  const score = BRADEN_ITEMS.reduce((sum, [k]) => sum + b[k], 0);
  const level =
    score <= 9 ? 'SEVERE' : score <= 12 ? 'HIGH' : score <= 14 ? 'MODERATE' : score <= 18 ? 'MILD' : 'NONE';
  return { score, level };
}

/** After a ward change, every nursing view and the ward list reload. */
export const invalidateNursing = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({
    predicate: (q) => typeof q.queryKey[0] === 'string' && q.queryKey[0].startsWith('/nursing/'),
  });
/** After an order / note / summary change, the inpatient EMR views and the MAR reload. */
export const invalidateInpatient = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({
    predicate: (q) =>
      typeof q.queryKey[0] === 'string' &&
      (q.queryKey[0].startsWith('/emr/admissions/') || q.queryKey[0].startsWith('/nursing/')),
  });

/** The text for a failed ward call: our words for the codes the screens know (ward.errors.<CODE>), else the API's. */
export function wardErrorText(t: TFunction, error: unknown): string {
  if (isNetworkError(error)) return t('errors.network');
  const problem = problemOf(error);
  if (!problem) return t('errors.generic');
  const key = `ward.errors.${problem.code}`;
  return i18n.exists(key) ? t(key) : problem.detail;
}
export const problemCode = (error: unknown): string | undefined => problemOf(error)?.code;
