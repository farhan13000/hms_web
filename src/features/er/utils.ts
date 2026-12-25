import type { QueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { isNetworkError, problemOf } from '@/api/problem';
import type { ErVitals } from '@/api/generated/model';
import type { StatusTone } from '@/components/hms/StatusBadge';

export const ZONES = ['RESUS', 'ACUTE', 'FAST_TRACK', 'OBS'] as const;
export const ARRIVAL_MODES = ['WALK_IN', 'AMBULANCE_108', 'PRIVATE_AMB', 'POLICE', 'REFERRED'] as const;
export const PRE_ALERT_SOURCES = ['AMBULANCE_108', 'PRIVATE_AMB', 'POLICE', 'REFERRED'] as const;
export const GENDERS = ['M', 'F', 'OTHER'] as const;
export const DISPOSITIONS = [
  'ADMIT',
  'DISCHARGE',
  'REFER',
  'LAMA',
  'DAMA',
  'ABSCONDED',
  'LWBS',
  'DIED',
  'BROUGHT_DEAD',
] as const;
export type DispositionType = (typeof DISPOSITIONS)[number];
export const TREATMENT_KINDS = ['DRUG', 'FLUID', 'PROCEDURE', 'OTHER'] as const;
export const CODE_TYPES = ['BLUE', 'STROKE', 'STEMI', 'TRAUMA', 'MCI', 'PEDIATRIC'] as const;
export const CODE_EVENT_KINDS = ['TEAM_ARRIVED', 'CPR', 'RHYTHM', 'SHOCK', 'DRUG', 'AIRWAY', 'NOTE'] as const;
export const CODE_MILESTONES = ['DOOR', 'ECG', 'CT', 'CATH_LAB', 'NEEDLE', 'BALLOON', 'OT', 'ROSC'] as const;
export const CODE_OUTCOMES = ['ROSC', 'DIED', 'TRANSFERRED', 'STOOD_DOWN'] as const;
export const MLC_TYPES = ['RTA', 'ASSAULT', 'POISONING', 'BURNS', 'FALL', 'SEXUAL_ASSAULT', 'OTHER'] as const;
export const MLC_NATURES = ['SIMPLE', 'GRIEVOUS', 'OPINION_RESERVED'] as const;
export const POLICE_MODES = ['PHONE', 'WRITTEN', 'PHONE_AND_WRITTEN', 'IN_PERSON'] as const;
export const BED_CATEGORIES = [
  'GENERAL',
  'SEMI_PRIVATE',
  'PRIVATE',
  'DELUXE',
  'SUITE',
  'ICU',
  'HDU',
  'NICU',
] as const;

/** Quick picks for the chief complaint (spec W1 note 2); free text is always allowed. */
export const COMPLAINT_PICKS = [
  'chestPain',
  'breathless',
  'rta',
  'headInjury',
  'fall',
  'fever',
  'abdominalPain',
  'unconscious',
  'seizure',
  'poisoning',
  'burns',
  'bleeding',
] as const;

/**
 * ESI colours, the same on the board and the TV: 1 red, 2 orange, 3 yellow, 4 green, 5 blue. The number is always
 * printed too, so colour is never the only signal.
 */
export const ESI_CLASS: Record<number, string> = {
  1: 'bg-red-700 text-white',
  2: 'bg-orange-500 text-white',
  3: 'bg-yellow-300 text-yellow-950',
  4: 'bg-emerald-600 text-white',
  5: 'bg-sky-600 text-white',
};
export const esiClass = (esi: number | null) =>
  esi ? (ESI_CLASS[esi] ?? '') : 'bg-muted text-muted-foreground';

/** Glasgow coma scale: E (1-4) + V (1-5) + M (1-6) = 3-15; null until all three are filled. */
export function gcsTotal(v: Pick<ErVitals, 'gcsE' | 'gcsV' | 'gcsM'>): number | null {
  if (!v.gcsE || !v.gcsV || !v.gcsM) return null;
  return v.gcsE + v.gcsV + v.gcsM;
}

/** Any vital typed in? (Triage needs vitals, or a reason why there are none.) */
export const hasVitals = (v: ErVitals) =>
  Object.entries(v).some(([, x]) => (typeof x === 'number' ? Number.isFinite(x) : x === true));

/** The triage nurse picks a different ESI than the rules suggest: a reason is required (BR, same as the API). */
export const needsOverrideReason = (suggested: number | null, chosen: number | null) =>
  suggested !== null && chosen !== null && suggested !== chosen;

/** "0:18", "2:55" (hours:minutes) as the board shows time in the ER. */
export function clock(minutes: number): string {
  const m = Math.max(0, Math.floor(minutes));
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}

export const VISIT_TONE: Record<string, StatusTone> = {
  ARRIVED: 'warning',
  TRIAGED: 'info',
  IN_TREATMENT: 'info',
  BOARDING: 'warning',
  CLOSED: 'neutral',
};

/** The ER board, visits, MLC and codes all reload after an ER change. */
export const invalidateEr = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({
    predicate: (q) =>
      typeof q.queryKey[0] === 'string' &&
      (q.queryKey[0].startsWith('/er/') || q.queryKey[0].startsWith('/codes')),
  });

/** Our own words for the error codes the ER screens know, else the API's detail. */
export function erErrorText(t: TFunction, error: unknown): string {
  const problem = problemOf(error);
  if (problem && t(`er.errors.${problem.code}`, { defaultValue: '' })) {
    return t(`er.errors.${problem.code}`, { detail: problem.detail });
  }
  if (isNetworkError(error)) return t('errors.network');
  return problem?.detail ?? t('errors.generic');
}

/** The board refreshes every 15 s (a TV on the wall too). */
export const POLL_MS = 15_000;

/** A number field's value, or undefined when empty / not a number. */
export const num = (s: string): number | undefined => {
  if (s.trim() === '') return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
};

/** A datetime-local value ("2026-12-25T10:30") for now, in the browser's clock. */
export function nowLocal(now = new Date()): string {
  const d = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
}

export type DispositionValues = {
  summary: string;
  advice: string;
  referredTo: string;
  reason: string;
  transport: string;
  signedBy: string;
  relationship: string;
  witnessName: string;
  note: string;
  diedAt: string;
  cause: string;
  clinicalNote: string;
  provisionalDiagnosis: string;
  bedCategory: string;
};

/** Which fields each disposition asks for, and which of them are required (the same rules as the API). */
export function dispositionProblems(
  type: DispositionType,
  v: DispositionValues,
  extra: { doctorId: string; riskExplained: boolean },
) {
  const need: Partial<Record<keyof DispositionValues | 'doctor' | 'riskExplained', true>> = {};
  const short = (s: string, min = 2) => s.trim().length < min;
  if (type === 'ADMIT' && !extra.doctorId) need.doctor = true;
  if (type === 'DISCHARGE' && short(v.summary, 3)) need.summary = true;
  if (type === 'REFER') {
    if (short(v.referredTo)) need.referredTo = true;
    if (short(v.reason, 3)) need.reason = true;
  }
  if (type === 'LAMA' || type === 'DAMA') {
    if (!extra.riskExplained) need.riskExplained = true;
    if (short(v.signedBy)) need.signedBy = true;
    if (short(v.relationship)) need.relationship = true;
    if (short(v.witnessName)) need.witnessName = true;
  }
  if (type === 'ABSCONDED' && short(v.note, 3)) need.note = true;
  return need;
}

/** "4 min 05 s" from seconds; "—" when not reached. */
export function seconds(t: TFunction, s: number | null): string {
  if (s === null) return '—';
  const m = Math.floor(s / 60);
  return t('er.codes.minSec', { m, s: String(Math.round(s % 60)).padStart(2, '0') });
}
