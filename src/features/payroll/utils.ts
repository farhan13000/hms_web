import type { QueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import type { PayRun, PayRunStatus } from '@/api/generated/model';
import { isNetworkError, problemOf } from '@/api/problem';
import type { StatusTone } from '@/components/hms/StatusBadge';

export const RUN_STATUSES = ['FROZEN', 'CALCULATED', 'REVIEWED', 'APPROVED', 'BANK_FILE', 'PAID', 'FILED', 'CANCELLED'] as const;
export const STATUTORY_TYPES = ['PF_ECR', 'ESI', 'PT', 'LWF', 'TDS_24Q', 'FORM16'] as const;
export const ADJUSTMENT_CODES = ['ARREARS', 'BONUS', 'CLAIM', 'RECOVERY', 'OTHER'] as const;
export const PAYOUT_MODELS = ['RETAINER', 'FFS', 'REVENUE_SHARE', 'MIXED'] as const;
export const PAYOUT_STATUSES = ['DRAFT', 'APPROVED', 'HOLD', 'PAID', 'CANCELLED'] as const;

/** Every payroll screen reads under /payroll: reload them all after a write. */
export const invalidatePayroll = (queryClient: QueryClient) =>
  queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith('/payroll') });

/** A known error code in plain words (payroll.errors.*), else the API's own detail. */
export function payrollErrorText(t: TFunction, error: unknown): string {
  const problem = problemOf(error);
  if (problem && t(`payroll.errors.${problem.code}`, { defaultValue: '' })) {
    return t(`payroll.errors.${problem.code}`, { detail: problem.detail });
  }
  if (isNetworkError(error)) return t('errors.network');
  return problem?.detail ?? t('errors.generic');
}

const TONES: Record<string, StatusTone> = {
  // runs
  FROZEN: 'info',
  CALCULATED: 'warning',
  REVIEWED: 'warning',
  APPROVED: 'success',
  BANK_FILE: 'info',
  PAID: 'success',
  FILED: 'neutral',
  CANCELLED: 'neutral',
  // salaries
  PROPOSED: 'warning',
  REJECTED: 'danger',
  // credits
  PENDING: 'warning',
  OK: 'success',
  FAILED: 'danger',
  HELD: 'danger',
  // loans, filings, payouts
  ACTIVE: 'info',
  CLOSED: 'neutral',
  GENERATED: 'warning',
  DRAFT: 'warning',
  HOLD: 'danger',
};
export const payrollTone = (status: string): StatusTone => TONES[status] ?? 'neutral';

// ---- months --------------------------------------------------------------------------------------------------------

/** "2027-01" → "January 2027" in the UI language. */
export function monthText(month: string, lang: string): string {
  const [y = 1970, m = 1] = month.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { month: 'long', year: 'numeric' });
}

/** The month before the one `today` (YYYY-MM-DD) falls in: the month a run is usually made for. */
export function lastMonth(today: string): string {
  const [y = 1970, m = 1] = today.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

/** Financial year of a month: 2027-01 → "2026-27". */
export function fyOfMonth(month: string): string {
  const [y = 1970, m = 1] = month.split('-').map(Number);
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

/** Quarter period for TDS 24Q: 2027-01 → "2026-27-Q4" (April-June is Q1). */
export function quarterOfMonth(month: string): string {
  const m = Number(month.slice(5, 7));
  const q = m >= 4 ? Math.floor((m - 4) / 3) + 1 : 4;
  return `${fyOfMonth(month)}-Q${q}`;
}

/** What a filing type asks for as its period, given the run month. */
export function periodFor(type: string, month: string): string {
  if (type === 'TDS_24Q') return quarterOfMonth(month);
  if (type === 'FORM16') return fyOfMonth(month);
  return month;
}

// ---- run wizard ----------------------------------------------------------------------------------------------------

/** The wizard's steps in order; each run status is "at" one of them. */
export const STEPS = ['freeze', 'inputs', 'calculate', 'review', 'approve', 'bank', 'paid', 'filed'] as const;
export type Step = (typeof STEPS)[number];

/** The step a run of this status is waiting on (the step to do next). */
export function currentStep(status: PayRunStatus): Step {
  switch (status) {
    case 'FROZEN':
      return 'inputs';
    case 'CALCULATED':
      return 'review';
    case 'REVIEWED':
      return 'approve';
    case 'APPROVED':
      return 'bank';
    case 'BANK_FILE':
      return 'paid';
    case 'PAID':
    case 'FILED':
      return 'filed';
    default:
      return 'freeze';
  }
}

/**
 * Maker-checker on the screen: who may not approve this run (the API decides; this only explains why the button is
 * off). Returns the reason key or null.
 */
export function approveBlock(run: Pick<PayRun, 'preparedBy' | 'reviewedBy'>, userId: string | undefined): 'prepared' | 'reviewed' | null {
  if (!userId) return null;
  if (run.preparedBy?.id === userId) return 'prepared';
  if (run.reviewedBy?.id === userId) return 'reviewed';
  return null;
}

/** "+12.5 %" / "-3 %" from basis points, null as a dash. */
export function changeText(bp: number | null): string {
  if (bp === null) return '—';
  const pct = bp / 100;
  const text = Number.isInteger(pct) ? String(Math.abs(pct)) : Math.abs(pct).toFixed(1);
  return `${bp > 0 ? '+' : bp < 0 ? '−' : ''}${text} %`;
}

/** Minutes as hours with up to 2 decimals ("7.5"). */
export const hoursText = (minutes: number): string => {
  const h = minutes / 60;
  return Number.isInteger(h) ? String(h) : h.toFixed(2).replace(/0$/, '');
};

/** Hours typed as "7.5" → whole minutes, or null when not a number ≥ 0. */
export function parseHours(text: string): number | null {
  const s = text.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 60);
}

/** Days with half-day steps as "1.5". */
export const daysText = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** Open a PDF (a Blob from the API) in a new tab; the tab can print it. */
export function openPdf(pdf: Blob): void {
  const url = URL.createObjectURL(pdf);
  window.open(url, '_blank', 'noopener');
  // the new tab has read the blob by then
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
