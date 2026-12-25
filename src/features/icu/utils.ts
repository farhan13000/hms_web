import type { QueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { isNetworkError, problemOf } from '@/api/problem';
import type { IcuAlarm, IcuFlowsheet, IcuParam } from '@/api/generated/model';

export const POLL_MS = 15_000;
export const CODE_STATUSES = ['FULL', 'DNR', 'LIMITED'] as const;
export const PHASES = ['ADMITTED', 'ON_SUPPORT', 'WEANING', 'STEP_DOWN_READY'] as const;
export const DEVICE_KINDS = ['VENTILATOR', 'CVC', 'FOLEY', 'ART_LINE'] as const;
export const BUNDLES = ['VAP', 'CLABSI', 'CAUTI'] as const;
export type BundleName = (typeof BUNDLES)[number];
export const OUTCOMES = ['STEP_DOWN', 'TRANSFER', 'DIED', 'LAMA'] as const;
export const GROUPS = ['VITALS', 'VENT', 'NEURO', 'OTHER'] as const;
export const SOFA_PARTS = ['respiration', 'coagulation', 'liver', 'cardiovascular', 'cns', 'renal'] as const;
/** Window choices of the flowsheet, in hours. */
export const WINDOWS = [24, 72, 168] as const;
/** The trend charts: one measure per chart (never two y-scales on one chart). */
export const TREND_PARAMS = ['HR', 'MAP', 'SPO2', 'RR', 'TEMP', 'FIO2'] as const;

const HOUR = 3_600_000;
const IST_OFFSET = 330 * 60_000;
/** Start of the IST hour an instant falls in, as the API's ISO key (IST hours start at :30 UTC). */
export function hourKey(at: Date | string | number): string {
  const ms = new Date(at).getTime();
  return new Date(ms - ((ms + IST_OFFSET) % HOUR)).toISOString();
}
/** "HH:00" IST label of an hour key. */
export function hourLabel(key: string): string {
  const d = new Date(new Date(key).getTime() + IST_OFFSET);
  return `${String(d.getUTCHours()).padStart(2, '0')}:00`;
}

/** A typed cell value: a number for number parameters (GCS verbal may be "T"), trimmed text otherwise. */
export function parseValue(p: Pick<IcuParam, 'code' | 'kind'>, raw: string): number | string | undefined {
  const s = raw.trim();
  if (!s) return undefined;
  if (p.code === 'GCS_V' && s.toUpperCase() === 'T') return 'T';
  if (p.kind === 'text') return s;
  const n = Number(s);
  return Number.isFinite(n) ? n : s; // a wrong number goes to the API, which names the row
}

/** Out of the parameter's range: shown flagged before it is sent. */
export function outOfRange(p: Pick<IcuParam, 'min' | 'max'>, v: number | string | undefined): boolean {
  if (typeof v !== 'number') return false;
  return (p.min !== undefined && v < p.min) || (p.max !== undefined && v > p.max);
}

/** API 422 errors for `body.values.N.value` mapped back to the parameter codes that were sent. */
export function rowErrors(sent: readonly { param: string }[], error: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of problemOf(error)?.errors ?? []) {
    const m = /^body\.values\.(\d+)/.exec(e.path);
    const row = m ? sent[Number(m[1])] : undefined;
    if (row) out[row.param] ??= e.message;
  }
  return out;
}

/** Bundle answers are complete when every item is answered and N/A is used only where allowed. */
export function bundleProblems(
  defs: readonly { key: string; allowNa?: boolean }[],
  items: Record<string, boolean | 'NA' | undefined>,
): string[] {
  return defs.filter((d) => items[d.key] === undefined || (items[d.key] === 'NA' && !d.allowNa)).map((d) => d.key);
}
export const bundleCompliant = (items: Record<string, boolean | 'NA' | undefined>) =>
  Object.values(items).every((v) => v === true || v === 'NA');

/** Alarms CRISIS first, then oldest first. */
export const sortAlarms = (alarms: readonly IcuAlarm[]) =>
  [...alarms].sort(
    (a, b) =>
      (a.priority === b.priority ? 0 : a.priority === 'CRISIS' ? -1 : 1) || a.raisedAt.localeCompare(b.raisedAt),
  );

export const invalidateIcu = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith('/icu') });

export function icuErrorText(t: TFunction, error: unknown): string {
  const problem = problemOf(error);
  if (problem && t(`icu.errors.${problem.code}`, { defaultValue: '' })) {
    return t(`icu.errors.${problem.code}`, { detail: problem.detail });
  }
  if (isNetworkError(error)) return t('errors.network');
  return problem?.detail ?? t('errors.generic');
}

export const num = (s: string): number | undefined => {
  if (s.trim() === '') return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
};

/** Value with its unit, e.g. "88 %". */
export const withUnit = (v: number | string, unit: string) => (unit ? `${v} ${unit}` : String(v));

/** mcg/kg/min from ml/h, mcg/ml and kg (3 decimals), the same sum the API makes; null without a weight. */
export function doseOf(rateMlH: number, concentration: number, weightKg: number | null): number | null {
  if (!weightKg || weightKg <= 0) return null;
  return Math.round(((rateMlH * concentration) / weightKg / 60) * 1000) / 1000;
}

/** Points of one parameter, oldest first, without artefacts. */
export function seriesOf(sheet: IcuFlowsheet, param: string) {
  return sheet.entries
    .filter((e) => e.param === param && !e.artefact && typeof e.value === 'number')
    .map((e) => ({ at: e.at, value: e.value as number }))
    .sort((a, b) => a.at.localeCompare(b.at));
}
