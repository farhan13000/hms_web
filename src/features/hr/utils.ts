import type { QueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import type { HrRosterPeopleItem, HrRosterRequirementsItemsItem, HrRosterViolation } from '@/api/generated/model';
import { isNetworkError, problemOf } from '@/api/problem';
import type { StatusTone } from '@/components/hms/StatusBadge';

export const CATEGORIES = ['DOCTOR', 'NURSE', 'PARAMEDICAL', 'ADMIN', 'SUPPORT', 'CONTRACT', 'CONSULTANT'] as const;
export const EMPLOYEE_STATUSES = ['OFFERED', 'PROBATION', 'CONFIRMED', 'NOTICE', 'SUSPENDED', 'ABSCONDED', 'EXITED'] as const;
export const CREDENTIAL_TYPES = ['COUNCIL_REG', 'DEGREE', 'BLS', 'ACLS', 'PALS', 'INDEMNITY', 'OTHER'] as const;
export const VERIFY_METHODS = ['PORTAL', 'LETTER', 'ORIGINAL'] as const;
export const EVENT_TYPES = ['CONFIRM', 'TRANSFER', 'PROMOTION', 'ROLES'] as const;
export const EXIT_TYPES = ['RESIGNATION', 'TERMINATION', 'RETIREMENT', 'ABSCONDING', 'DEATH', 'CONTRACT_END'] as const;
export const ACCRUALS = ['MONTHLY', 'YEARLY', 'NONE'] as const;
export const DOCUMENT_KINDS = ['ID_PROOF', 'ADDRESS_PROOF', 'DEGREE', 'EXPERIENCE', 'POLICE', 'MEDICAL', 'OFFER', 'OTHER'] as const;
/** The categories that may only work clinically with a current council registration (API rule). */
export const CLINICAL = ['DOCTOR', 'NURSE', 'CONSULTANT'] as const;

/** Every HR screen reads under /hr: reload them all after a write. */
export const invalidateHr = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith('/hr') });

/** A known error code in plain words (hr.errors.*), else the API's own detail. */
export function hrErrorText(t: TFunction, error: unknown): string {
  const problem = problemOf(error);
  if (problem && t(`hr.errors.${problem.code}`, { defaultValue: '' })) {
    return t(`hr.errors.${problem.code}`, { detail: problem.detail });
  }
  if (isNetworkError(error)) return t('errors.network');
  return problem?.detail ?? t('errors.generic');
}

const TONES: Record<string, StatusTone> = {
  // employees
  OFFERED: 'warning',
  PROBATION: 'info',
  CONFIRMED: 'success',
  NOTICE: 'warning',
  SUSPENDED: 'danger',
  ABSCONDED: 'danger',
  EXITED: 'neutral',
  // credentials
  PENDING: 'warning',
  ACTIVE: 'success',
  EXPIRING: 'warning',
  EXPIRED: 'danger',
  REVOKED: 'neutral',
  // privileges / requests / exits
  REQUESTED: 'warning',
  APPROVED: 'success',
  REJECTED: 'danger',
  CANCELLED: 'neutral',
  INITIATED: 'warning',
  COMPLETED: 'neutral',
  WITHDRAWN: 'neutral',
  // attendance
  PRESENT: 'success',
  HALF_DAY: 'warning',
  ABSENT: 'danger',
  LEAVE: 'info',
  OFF: 'neutral',
  MISSED_PUNCH: 'danger',
};
export const hrTone = (status: string): StatusTone => TONES[status] ?? 'neutral';

/** Expiry colour for a credential: red within 30 days (or lapsed), amber within 90 (spec W1). */
export function expiryTone(daysLeft: number | null | undefined): StatusTone {
  if (daysLeft == null) return 'neutral';
  if (daysLeft <= 30) return 'danger';
  if (daysLeft <= 90) return 'warning';
  return 'success';
}

// ---- dates ---------------------------------------------------------------------------------------------------------

/** YYYY-MM-DD of a local date (the hospital's clock: IST on its PCs). */
export function isoDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** A YYYY-MM-DD read as a local date (no time-zone shift). */
export const parseDay = (s: string): Date => {
  const [y = 1970, m = 1, d = 1] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export const addDays = (s: string, n: number): string => {
  const d = parseDay(s);
  d.setDate(d.getDate() + n);
  return isoDay(d);
};

/** Every day from `from` to `to`, both included. */
export function rangeDays(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Monday of the week the day falls in. */
export function mondayOf(s: string): string {
  const d = parseDay(s);
  return addDays(s, -((d.getDay() + 6) % 7));
}

export type Period = 'week' | 'fortnight' | 'month';

/** The roster period that starts at (or holds) `anchor`: a week / two weeks from Monday, or a calendar month. */
export function periodRange(period: Period, anchor: string): { from: string; to: string } {
  if (period === 'month') {
    const d = parseDay(anchor);
    return { from: isoDay(new Date(d.getFullYear(), d.getMonth(), 1)), to: isoDay(new Date(d.getFullYear(), d.getMonth() + 1, 0)) };
  }
  const from = mondayOf(anchor);
  return { from, to: addDays(from, period === 'week' ? 6 : 13) };
}

/** The next (+1) or previous (-1) period's anchor. */
export function shiftPeriod(period: Period, anchor: string, step: 1 | -1): string {
  if (period === 'month') {
    const d = parseDay(anchor);
    return isoDay(new Date(d.getFullYear(), d.getMonth() + step, 1));
  }
  return addDays(mondayOf(anchor), step * (period === 'week' ? 7 : 14));
}

/** Short weekday of a YYYY-MM-DD in the UI language. */
export const weekday = (s: string, lang: string): string =>
  parseDay(s).toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { weekday: 'short' });

export const isWeekend = (s: string): boolean => [0, 6].includes(parseDay(s).getDay());

/** Minutes as "2 h 05 min" / "45 min"; 0 as a dash. */
export function minutesText(minutes: number): string {
  if (!minutes) return '—';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min`;
}

/** Half-day steps as "1.5". */
export const daysText = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** Unique strings typed one per line or comma separated (roles). */
export const splitList = (s: string): string[] => [
  ...new Set(
    s
      .split(/[\n,]/)
      .map((x) => x.trim().toUpperCase())
      .filter(Boolean),
  ),
];

// ---- roster grid ---------------------------------------------------------------------------------------------------

export const cellKey = (employeeId: string, date: string) => `${employeeId}|${date}`;

/** Unsaved changes: cell key → shift code. */
export type Draft = Record<string, string>;

/** The shift saved on the server for a cell (null = nothing yet). */
export function savedShift(people: HrRosterPeopleItem[], employeeId: string, date: string): string | null {
  return people.find((p) => p.id === employeeId)?.days.find((d) => d.date === date)?.shiftCode ?? null;
}

/** What the grid shows in a cell: the unsaved change, else what is saved. */
export const shownShift = (people: HrRosterPeopleItem[], draft: Draft, employeeId: string, date: string) =>
  draft[cellKey(employeeId, date)] ?? savedShift(people, employeeId, date);

/**
 * Paint cells with one shift. A cell painted back to what is saved drops out of the draft, so "unsaved" only counts
 * real changes.
 */
export function paint(people: HrRosterPeopleItem[], draft: Draft, cells: [string, string][], code: string): Draft {
  const next = { ...draft };
  for (const [employeeId, date] of cells) {
    const key = cellKey(employeeId, date);
    if (savedShift(people, employeeId, date) === code) delete next[key];
    else next[key] = code;
  }
  return next;
}

/** Copy the first 7 days of the period over every later week (a fixed weekly pattern), for every person. */
export function repeatFirstWeek(people: HrRosterPeopleItem[], draft: Draft, days: string[]): Draft {
  let next = draft;
  for (const p of people) {
    for (let i = 7; i < days.length; i++) {
      const source = shownShift(people, next, p.id, days[i % 7] ?? '');
      const target = days[i];
      if (source && target) next = paint(people, next, [[p.id, target]], source);
    }
  }
  return next;
}

/** Draft as the PUT /hr/roster entries. */
export const draftEntries = (draft: Draft) =>
  Object.entries(draft).map(([key, shiftCode]) => {
    const [employeeId = '', date = ''] = key.split('|');
    return { employeeId, date, shiftCode };
  });

/** True when an unsaved change touches a day that was already published (the API wants a reason). */
export function touchesPublished(people: HrRosterPeopleItem[], draft: Draft): boolean {
  return Object.keys(draft).some((key) => {
    const [employeeId = '', date = ''] = key.split('|');
    return !!people.find((p) => p.id === employeeId)?.days.find((d) => d.date === date)?.published;
  });
}

/** Rule warnings per cell; warnings without a person (coverage) are filed under the day. */
export function violationsByCell(violations: HrRosterViolation[]): {
  cells: Map<string, HrRosterViolation[]>;
  days: Map<string, HrRosterViolation[]>;
} {
  const cells = new Map<string, HrRosterViolation[]>();
  const days = new Map<string, HrRosterViolation[]>();
  for (const v of violations) {
    const map = v.employeeId ? cells : days;
    const key = v.employeeId ? cellKey(v.employeeId, v.date) : v.date;
    map.set(key, [...(map.get(key) ?? []), v]);
  }
  return { cells, days };
}

/** Staff on each working shift per day, from what the grid shows now. */
export function coverage(
  people: HrRosterPeopleItem[],
  draft: Draft,
  days: string[],
  workingCodes: string[],
): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const date of days) {
    const day: Record<string, number> = Object.fromEntries(workingCodes.map((c) => [c, 0]));
    for (const p of people) {
      const code = shownShift(people, draft, p.id, date);
      if (code && code in day) day[code] = (day[code] ?? 0) + 1;
    }
    out[date] = day;
  }
  return out;
}

/** Minimum staff per shift (all categories together; per-category minimums are checked by the API). */
export function minimumByShift(items: HrRosterRequirementsItemsItem[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const i of items) out[i.shiftCode] = (out[i.shiftCode] ?? 0) + i.minStaff;
  return out;
}

/** Colour of a shift chip in the grid (spec W4: M blue, E amber, N violet, OFF grey). */
export function shiftClass(code: string | null, isNight = false): string {
  if (!code) return 'bg-background text-muted-foreground';
  if (code === 'OFF') return 'bg-muted text-muted-foreground';
  if (code === 'M') return 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-100';
  if (code === 'E') return 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-100';
  if (code === 'N' || isNight) return 'bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-100';
  return 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100';
}
