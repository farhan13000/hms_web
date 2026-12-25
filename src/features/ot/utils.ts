import type { QueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { isNetworkError, problemOf } from '@/api/problem';
import type { OtCase, OtCaseSummary, OtPacuInputAldrete } from '@/api/generated/model';
import type { StatusTone } from '@/components/hms/StatusBadge';

export const SIDES = ['L', 'R', 'BILATERAL', 'NA'] as const;
export const ANAESTHESIA_TYPES = ['GA', 'SA', 'EPIDURAL', 'BLOCK', 'LA', 'MAC'] as const;
export const PRIORITIES = ['EMERGENCY', 'URGENT', 'ELECTIVE'] as const;
export const STAGES = ['SIGN_IN', 'TIME_OUT', 'SIGN_OUT'] as const;
export type Stage = (typeof STAGES)[number];
/** The API path segment for a WHO stage. */
export const STAGE_PATH: Record<Stage, 'sign-in' | 'time-out' | 'sign-out'> = {
  SIGN_IN: 'sign-in',
  TIME_OUT: 'time-out',
  SIGN_OUT: 'sign-out',
};
export const TIME_EVENTS = ['IN_OT', 'INDUCTION', 'INCISION', 'CLOSURE', 'OUT'] as const;
export type TimeEvent = (typeof TIME_EVENTS)[number];
export const TIME_FIELD: Record<TimeEvent, 'inOt' | 'induction' | 'incision' | 'closure' | 'out'> = {
  IN_OT: 'inOt',
  INDUCTION: 'induction',
  INCISION: 'incision',
  CLOSURE: 'closure',
  OUT: 'out',
};
export const COUNT_KINDS = ['SWAB', 'NEEDLE', 'INSTRUMENT'] as const;
export const ALDRETE_PARTS = ['activity', 'respiration', 'circulation', 'consciousness', 'saturation'] as const;
export const PAC_FITNESS = ['FIT', 'FIT_WITH_RISK', 'UNFIT'] as const;
export const QUICK_DRUGS = [
  { drug: 'Propofol', dose: 100, unit: 'mg', route: 'IV' },
  { drug: 'Fentanyl', dose: 100, unit: 'mcg', route: 'IV' },
  { drug: 'Atracurium', dose: 25, unit: 'mg', route: 'IV' },
  { drug: 'Ondansetron', dose: 4, unit: 'mg', route: 'IV' },
  { drug: 'Ceftriaxone', dose: 1, unit: 'g', route: 'IV' },
  { drug: 'Bupivacaine 0.5% heavy', dose: 3, unit: 'ml', route: 'Intrathecal' },
] as const;

/** Badge tone per case status. */
export const CASE_TONE: Record<string, StatusTone> = {
  REQUESTED: 'neutral',
  SCHEDULED: 'info',
  PRE_OP_READY: 'success',
  IN_OT: 'warning',
  PACU: 'warning',
  DONE: 'success',
  POSTPONED: 'neutral',
  CANCELLED: 'neutral',
};

/** Calendar block colours per status, with a border style so colour is never the only signal. */
export const BLOCK_CLASS: Record<string, string> = {
  REQUESTED: 'bg-slate-100 border-slate-400 border-dashed',
  SCHEDULED: 'bg-sky-50 border-sky-500',
  PRE_OP_READY: 'bg-emerald-50 border-emerald-600',
  IN_OT: 'bg-amber-100 border-amber-600 border-l-8',
  PACU: 'bg-violet-50 border-violet-500',
  DONE: 'bg-slate-50 border-slate-300 text-muted-foreground',
  POSTPONED: 'bg-slate-50 border-slate-300 line-through',
  CANCELLED: 'bg-slate-50 border-slate-300 line-through',
};

/** Emergency first, then urgent, then elective; the same priority by request order is kept. */
export const PRIORITY_RANK: Record<string, number> = { EMERGENCY: 0, URGENT: 1, ELECTIVE: 2 };

/** The calendar day: 07:00 to 21:00 IST in 30-minute rows. */
export const DAY_START_MIN = 7 * 60;
export const DAY_END_MIN = 21 * 60;
export const SLOT_MIN = 30;

const istParts = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Minutes after midnight IST of an ISO time. */
export function istMinutes(iso: string): number {
  const p = istParts.formatToParts(new Date(iso));
  const h = Number(p.find((x) => x.type === 'hour')?.value ?? 0);
  const m = Number(p.find((x) => x.type === 'minute')?.value ?? 0);
  return h * 60 + m;
}

/** "YYYY-MM-DD" + "HH:MM" IST → an ISO time (IST is UTC+05:30 all year). */
export const istToIso = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00+05:30`).toISOString();

/**
 * Where a scheduled case sits in its theatre column: top and height in slots (30 min), clipped to the day.
 * Cases without a time (or outside the day) are not placed.
 */
export function placeCase(c: Pick<OtCaseSummary, 'schedStart' | 'schedEnd' | 'expectedMinutes'>) {
  if (!c.schedStart) return null;
  const start = istMinutes(c.schedStart);
  const end = c.schedEnd ? istMinutes(c.schedEnd) : start + c.expectedMinutes;
  const from = Math.max(start, DAY_START_MIN);
  const to = Math.min(end <= start ? start + c.expectedMinutes : end, DAY_END_MIN);
  if (to <= from) return null;
  return { top: (from - DAY_START_MIN) / SLOT_MIN, height: Math.max((to - from) / SLOT_MIN, 0.5) };
}

/** Aldrete score 0-10 (five parts, 0-2 each); null until all five are scored. */
export function aldreteTotal(a: Partial<OtPacuInputAldrete>): number | null {
  const parts = ALDRETE_PARTS.map((k) => a[k]);
  if (parts.some((x) => x === undefined)) return null;
  return parts.reduce<number>((s, x) => s + (x ?? 0), 0);
}

/** Ready to leave recovery: Aldrete at least 9 and pain at most 4 (settings ot.pacuMinAldrete / ot.pacuMaxPain). */
export const pacuReady = (aldrete: number | null, pain: number | null, minAldrete = 9, maxPain = 4) =>
  aldrete !== null && pain !== null && aldrete >= minAldrete && pain <= maxPain;

/** Every OT list, board and case reloads after an OT change. */
export const invalidateOt = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({
    predicate: (q) => typeof q.queryKey[0] === 'string' && q.queryKey[0].startsWith('/ot/'),
  });

/** Our own words for the error codes the OT screens know, else the API's detail. */
export function otErrorText(t: TFunction, error: unknown): string {
  const problem = problemOf(error);
  if (problem && t(`ot.errors.${problem.code}`, { defaultValue: '' })) {
    return t(`ot.errors.${problem.code}`, { detail: problem.detail });
  }
  if (isNetworkError(error)) return t('errors.network');
  return problem?.detail ?? t('errors.generic');
}

export const POLL_MS = 15_000;

export const num = (s: string): number | undefined => {
  if (s.trim() === '') return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
};

/** "HH:MM" IST of an ISO time, for the calendar and the times bar. */
export function hhmm(iso: string): string {
  const m = istMinutes(iso);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** A datetime-local value for now (browser clock). */
export function nowLocal(now = new Date()): string {
  const d = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
}

/** Why a time button is not open yet (the same gates as the API), or null when it can be pressed. */
export function timeBlock(c: OtCase, e: TimeEvent): string | null {
  const done = new Set(c.checklists.map((x) => x.stage));
  if (c.times[TIME_FIELD[e]]) return 'recorded';
  if (e !== 'IN_OT' && !c.times.inOt) return 'inOtFirst';
  if (e === 'IN_OT' && !['SCHEDULED', 'PRE_OP_READY'].includes(c.status)) return 'notReady';
  if (e === 'INDUCTION' && !done.has('SIGN_IN')) return 'signInFirst';
  if (e === 'INCISION' && !c.incisionAllowed) return 'timeOutFirst';
  if (e === 'CLOSURE' && !c.times.incision) return 'incisionFirst';
  if (e === 'OUT' && !done.has('SIGN_OUT')) return 'signOutFirst';
  return null;
}
